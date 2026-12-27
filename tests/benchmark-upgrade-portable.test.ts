import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { rebuildUpgradePlan, parseUpgradePack } from "@/features/benchmark/upgrade-planner";
import { exportUpgradePackage, inspectPackage } from "@/features/benchmark/upgrade-portable";
import {
  importPortable,
  listPortableArchives,
  portableArchiveCatalog,
  portableView,
  reopenPortable,
} from "@/features/benchmark/upgrade-portable-store";

function fixture() {
  const input = upgradeReportFixture(3),
    policy = defaultUpgradePolicy();
  const name = "张三机密",
    material = "/Users/PrivateName/机密",
    token = "secret-test-password-39";
  const cases = input.cases.map((c, i) => ({
    ...c,
    ...input.log.personalCaseSnapshot![i],
    scenario: name,
    source: material,
    prompt: "从" + material + "提取 " + token,
  }));
  const plan = rebuildUpgradePlan({
    input: {
      pack: { label: name, cases },
      baselineId: "old",
      candidateId: "new",
      rounds: 1,
      seed: "my-secret-seed",
      mode: "stratified",
      holdoutPercent: 100,
      subset: "all",
      budget: { kind: "calls", calls: 6 },
    },
  });
  const log = input.log;
  log.personalCaseSnapshot = cases;
  for (const r of log.results) {
    r.modelIdentity!.provider = "https://private.local/?key=" + token;
    for (const sample of r.samples) {
      sample.outputText = r.targetId === "old" ? '{"n":33}' : '{"n":42}';
      sample.passed = r.targetId === "new";
    }
  }
  const detail: UpgradeDetail = {
    pilot: null,
    evaluation: log,
    progress: null,
    session: {
      id: "session",
      createdAt: "now",
      settings: { contextWindow: 4096, maxTokens: 128, thinkingMode: "standard", changeKind: "model" },
      identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
      plan,
      policy,
      votes: [],
      revisions: [],
      jobs: {},
    },
  };
  return { detail, token, name, material };
}
function rehash(data: Record<string, unknown>) {
  function ordered(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(ordered);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, x]) => [k, ordered(x)]),
      );
    return v;
  }
  const { sha256: _, ...rest } = data;
  return {
    ...rest,
    sha256: createHash("sha256")
      .update(JSON.stringify(ordered(rest)))
      .digest("hex"),
  };
}
test("a downloaded worksheet preserves the old split for review, but exposes no fresh holdout in an empty library", () => {
  const { detail } = fixture();
  const original = detail.session.plan;
  original.input.pack.scope = {projectId:"私人甲",lineageId:"采购"};
  original.selected[0].regressionId = "former-failure";
  original.selected[0].localOnly = true;
  detail.evaluation!.personalCaseSnapshot!.find(c => c.caseId === original.selected[0].caseId)!.localOnly = true;
  original.selected[0].partition = "development";
  const view = portableView(inspectPackage(exportUpgradePackage(detail,"private")));
  if (view.kind !== "private") assert.fail();
  assert.deepEqual(view.taskPack.scope,original.input.pack.scope);
  assert.equal(parseUpgradePack(view.taskPack).cases[0].localOnly,true);
  assert.equal(view.taskPack.cases.filter(row=>row.previousRun.holdout).length,2);
  assert.equal(view.taskPack.cases.filter(row=>row.previousRun.regressionId).length,1);
  const input = {...original.input,pack:view.taskPack};
  const next = rebuildUpgradePlan({ input }, []);
  assert.equal(next.selected.filter(row=>row.regressionId).length,1);
  assert.equal(next.selected.filter(row=>row.partition==="holdout").length,0);
  assert.equal(next.input.reviewedSources?.length,3);
  assert.equal(JSON.stringify(exportUpgradePackage(detail,"receipt")).includes("私人甲"),false);
});
test("aggregates and per-item returns exclude arbitrary personal strings and verify both configurations", () => {
  const { detail, name, material, token } = fixture();
  for (const kind of ["summary", "receipt"] as const) {
    const file = exportUpgradePackage(detail, kind);
    const wire = JSON.stringify(file);
    for (const forbidden of [
      name,
      material,
      token,
      "private.local",
      "my-secret-seed",
      "题目",
      detail.evaluation!.results[0].samples[0].outputText!,
    ])
      assert.equal(wire.includes(forbidden), false, forbidden);
    const restored = inspectPackage(JSON.parse(wire));
    assert.equal(restored.kind, kind);
    assert.throws(() => inspectPackage({ ...file, sha256: "0".repeat(64) }), /校验/);
    if (restored.kind === "receipt") {
      assert.equal(restored.data.rows.length, 6);
      assert.ok(restored.data.rows.every((row) => row.ruleVersion === 1 && row.context === 4096));
      const body = structuredClone(restored.data);
      body.rows[1] = body.rows[0];
      assert.throws(() => inspectPackage(rehash({ ...file, data: body })), /重复/);
      assert.throws(() => inspectPackage(rehash({ ...file, data: { ...restored.data, fullPrompt: token } })));
    }
  }
});
test("private recovery in an empty directory reruns rules on original text and preserves a missing or truncated answer", () => {
  const orig = process.env.LOCAL_AGENT_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(), "lab-portable-"));
  try {
    process.env.LOCAL_AGENT_DATA_DIR = dir;
    const { detail } = fixture();
    const file = exportUpgradePackage(detail, "private");
    const view = importPortable(JSON.parse(JSON.stringify(file)));
    assert.equal(view.kind, "private");
    if (view.kind !== "private") assert.fail();
    assert.equal(view.inferenceCalls, 0);
    assert.equal(view.rescored, 6);
    assert.equal(view.report.scenarios[0].verdict, "replace");
    assert.equal(view.report.scenarios[0].verdict, view.original[0].verdict);
    assert.ok(view.report.scenarios[0].decidingIds.length);
    assert.equal(parseUpgradePack(view.taskPack).cases.length, 3);
    assert.deepEqual(view, reopenPortable(view.sha256));
    importPortable(file);
    assert.deepEqual(listPortableArchives(), [view.sha256]);
    assert.deepEqual(readdirSync(dir), ["portable-upgrade-archives"]);
    detail.evaluation!.results[0].samples[0].outputTruncated = true;
    detail.evaluation!.results[1].samples.pop();
    const partial = importPortable(exportUpgradePackage(detail, "private"));
    assert.equal(partial.kind, "private");
    if (partial.kind !== "private") assert.fail();
    assert.equal(partial.unavailable, 1);
    assert.equal(partial.rescored, 4);
    assert.equal(partial.report.scenarios[0].missing, 1);
  } finally {
    if (orig === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = orig;
    rmSync(dir, { recursive: true, force: true });
  }
});
test("downloadable six-source device pack uses the same planner and rules", () => {
  const pack = parseUpgradePack(
    JSON.parse(readFileSync("public/benchmark-packs/chinese-device-comparison.json", "utf8")),
  );
  assert.equal(new Set(pack.cases.map((c) => c.sourceGroupId)).size, 6);
  assert.ok(pack.cases.every((c) => c.jsonRule));
});
test("legacy archives receive names once and opening them always verifies the full report", () => {
  const prev = process.env.LOCAL_AGENT_DATA_DIR,
    dir = mkdtempSync(join(tmpdir(), "lab-catalog-"));
  try {
    process.env.LOCAL_AGENT_DATA_DIR = dir;
    const root = join(dir, "portable-upgrade-archives");
    mkdirSync(root);
    const { detail, name } = fixture();
    const legacy = exportUpgradePackage(detail, "private"),
      file = join(root, legacy.sha256 + ".json");
    writeFileSync(file, JSON.stringify(legacy));
    const receipt = importPortable(exportUpgradePackage(detail, "receipt"));
    const catalog = portableArchiveCatalog();
    assert.deepEqual(new Set(catalog.archives), new Set([legacy.sha256, receipt.sha256]));
    assert.equal(catalog.labels[legacy.sha256], "私有复跑包 · " + name);
    assert.equal(catalog.labels[receipt.sha256], "脱敏逐项记录 · 6 条");
    writeFileSync(file, "{}");
    assert.deepEqual(portableArchiveCatalog(), catalog);
    assert.throws(() => reopenPortable(legacy.sha256));
  } finally {
    if (prev === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("summary readers preserve legacy documents and reject mismatched waits and counts", () => {
  const { detail } = fixture();
  const summary = exportUpgradePackage(detail, "summary");
  const parsed = inspectPackage(summary);
  if (parsed.kind !== "summary") assert.fail();
  const data = parsed.data;
  const a = data.scenarios[0].accounting!.candidate;
  a.attemptedRequestMs! += 1;
  assert.throws(() => inspectPackage(rehash({ ...summary, data })));
  a.attemptedRequestMs! -= 1;
  a.strictPassed = a.planned + 1;
  assert.throws(() => inspectPackage(rehash({ ...summary, data })));
  delete data.scenarios[0].accounting;
  const legacy = inspectPackage(rehash({ ...summary, data }));
  if (legacy.kind !== "summary") assert.fail();
  assert.equal(legacy.data.scenarios[0].accounting, undefined);
});

test("private replay retains optional dispatch and reuse markers without printing original answers in the summary", () => {
  const { detail } = fixture();
  const samples = detail.evaluation!.results[0].samples;
  samples[0].resumedFromCheckpoint = true;
  samples[1].dispatched = false;
  samples[1].ok = false;
  samples[1].latencyMs = 0;
  const checked = inspectPackage(exportUpgradePackage(detail, "private"));
  if (checked.kind !== "private") assert.fail();
  const archived = checked.data.input.log.results[0].samples;
  assert.equal(archived[0].resumedFromCheckpoint, true);
  assert.equal(archived[1].dispatched, false);
  const receipt = inspectPackage(exportUpgradePackage(detail, "receipt"));
  if (receipt.kind !== "receipt") assert.fail();
  assert.equal(receipt.data.rows.find(row => row.execution === "reused")?.elapsedMs, null);
  assert.equal(receipt.data.rows.find(row => row.execution === "skipped")?.elapsedMs, null);
});


test("legacy summaries without a total clock show an unknown wait instead of estimating one", () => {
  const { detail } = fixture();
  const summary = exportUpgradePackage(detail, "summary");
  const parsed = inspectPackage(summary);
  if (parsed.kind !== "summary") assert.fail();
  const data = structuredClone(parsed.data);
  Reflect.deleteProperty(data.scenarios[0].accounting!.candidate, "attemptedRequestMs");
  const restored = inspectPackage(rehash({ ...summary, data }));
  if (restored.kind !== "summary") assert.fail();
  assert.equal(restored.data.scenarios[0].accounting!.candidate.attemptedRequestMs, null);
  assert.equal(restored.data.scenarios[0].accounting!.candidate.planned, 3);
});

test("an apparently successful prefix never counts as a verified pass on export or replay", () => {
  for (const reason of ["max_tokens", "length", "max_output_tokens", "clipped", "input"]) {
    const {detail} = fixture();
    const sample = detail.evaluation!.results[0].samples[0];
    sample.passed = true;
    if (reason === "input") sample.runtimeEvidence!.inputTruncated = true;
    else if (reason === "clipped") sample.outputTruncated = true;
    else sample.finishReason = reason;
    const receipt = inspectPackage(exportUpgradePackage(detail, "receipt"));
    if (receipt.kind !== "receipt") assert.fail();
    const clipped = receipt.data.rows.filter(x => x.state === "truncated");
    assert.equal(clipped.length, 1);
    assert.equal(clipped[0].grade, reason === "clipped" ? "pass" : "unverified");
    assert.equal(clipped[0].execution, "completed");
  }
});
