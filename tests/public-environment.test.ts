import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scoreChoice } from "@/lib/agent/benchmark-choice";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { environmentRows, parseEnvironment } from "@/features/benchmark/public-environment";
import { frozenEnvironment } from "@/features/benchmark/public-environment-server";
import { inspectPublicRecipe, readPublicRecipe } from "@/features/benchmark/public-recipe";
import { publicShards } from "@/features/benchmark/public-catalog";
import { exportUpgradePackage } from "@/features/benchmark/upgrade-portable";
import { POST } from "@/app/api/benchmarks/upgrade/portable/route";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const fingerprint = "a".repeat(64);
function detail(): UpgradeDetail {
  const { log, cases, baselineId, candidateId } = upgradeReportFixture(2);
  const tasks = log.personalCaseSnapshot!;
  log.runId = "run";
  delete tasks[0].jsonRule;
  const rule = (tasks[0].choiceRule = {
    version: "choice-v1" as const,
    shardId: "mmmlu-ja",
    locale: "ja",
    itemKey: "mmmlu.marketing.158",
    answer: "B" as const,
  });
  for (const group of log.results) {
    const [sample, other] = group.samples;
    group.modelIdentity!.provider = "OpenAI-compatible · ollama.my-host.invalid";
    Object.assign(sample, { dispatched: true, outputText: "A" }, scoreChoice("A", rule, tasks[0].itemId));
    sample.runtimeEvidence!.templateSha256 = "public-template";
    sample.runtimeEvidence!.actualAdapterDigest = null;
    sample.runtimeEvidence!.actualAdapterId = null;
    other.dispatched = true;
    other.runtimeEvidence!.templateSha256 = "private-template";
  }
  const plan = rebuildUpgradePlan({
    input: {
      pack: { label: "Private project", cases: tasks.map((task, i) => ({ ...cases[i], ...task })) },
      seed: "private seed",
      baselineId,
      candidateId,
      mode: "quick",
      holdoutPercent: 0,
      subset: "all",
      rounds: 1,
      budget: { kind: "minutes", minutes: 10, secondsPerCall: 5 },
    },
  });
  plan.manifestDigest = fingerprint;
  return {
    pilot: null,
    progress: null,
    evaluation: log,
    session: {
      id: "comparison",
      createdAt: "today",
      plan,
      policy: defaultUpgradePolicy(),
      votes: [],
      revisions: [],
      identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
      origins: ["http://ollama.my-host.invalid", "http://127.0.0.1:4000"],
      endpointKinds: ["network", "loopback"],
      settings: { maxTokens: 128, contextWindow: 4096, changeKind: "model", thinkingMode: "standard" },
      jobs: { evaluation: { status: "completed", runId: "run", pid: 1, startedAt: "now" } },
    },
  };
}

test("environment contains verified public measurements only; labels and server text cannot cross the boundary", () => {
  const sample = detail();
  const env = frozenEnvironment(sample, fingerprint);
  assert.equal(env.sides[0].backend, "OpenAI-compatible");
  assert.equal(env.sides[0].evidence, "observed");
  assert.ok(env.sides[0].actualTemplate);
  assert.equal(env.sides[0].actualAdapter, "none");
  assert.equal(env.sides[0].adapter, null);
  assert.doesNotMatch(
    JSON.stringify(env),
    /题目|发票|private|my-host|127\.0|public-template|prompt|outputText|requestedModel|seed/i,
  );
  assert.throws(() => parseEnvironment({ ...env, source: "/Users/operator" }, fingerprint));
  assert.throws(() => parseEnvironment(env, "b".repeat(64)));
  const altered = structuredClone(env);
  altered.sides[0].actualContext = 8192;
  altered.secondsPerCall = 30;
  const results = environmentRows(env, altered, true);
  assert.deepEqual(
    results.filter((r) => r.state === "different").map((r) => r.key),
    ["secondsPerCall", "0.actualContext"],
  );
  assert.equal(results.find((r) => r.key === "1.cache")?.state, "unknown");
  assert.equal(results.find((r) => r.key === "0.files")?.state, "unknown");
  assert.equal(results.find((r) => r.key === "0.actualTemplate")?.state, "same");
});

test("incomplete, stale, clipped or ambiguous samples never prove a measured runtime", () => {
  for (const reason of [
    "swapped",
    "duplicate",
    "missing",
    "clipped",
    "not-sent",
    "cached",
    "old-run",
    "changed-task",
    "legacy",
  ]) {
    const d = detail(),
      log = d.evaluation!,
      group = log.results[0],
      sample = group.samples[0];
    if (reason === "swapped") sample.runtimeEvidence!.actualModel = "different";
    if (reason === "duplicate") group.samples.push(structuredClone(sample));
    if (reason === "missing") group.samples.shift();
    if (reason === "clipped") sample.runtimeEvidence!.inputTruncated = true;
    if (reason === "not-sent") sample.dispatched = false;
    if (reason === "cached") sample.resumedFromCheckpoint = true;
    if (reason === "old-run") log.runId = "wrong";
    if (reason === "changed-task") log.personalCaseSnapshot![0].prompt = "changed";
    if (reason === "legacy") delete d.session.plan.manifestDigest;
    const side = frozenEnvironment(d, fingerprint).sides[0];
    assert.equal(side.evidence, "no-answers", reason);
    assert.equal(side.actualContext, null, reason);
  }
});
test("a mismatched revision may be inspected but never restored, even if a same-name shard is installed", () => {
  const ja = publicShards.find((s) => s.id === "mmmlu-ja")!;
  const recipe = {
    format: "first-llm-studio/public-selection/1",
    protocol: "choice-v1",
    fingerprint,
    files: [{ id: ja.id, sha256: "b".repeat(64) }],
    items: [[0, "mmmlu.marketing.158"]],
  };
  assert.equal(inspectPublicRecipe(recipe).files[0], ja);
  assert.throws(() => readPublicRecipe(recipe));
  assert.throws(() => inspectPublicRecipe({ ...recipe, credentials: "do-not-accept" }));
  assert.throws(() => inspectPublicRecipe({ ...recipe, items: [[1, "mmmlu.marketing.158"]] }));
});
test("view-only archive verification does not write an archive or request inference", async (t) => {
  const data = mkdtempSync(join(tmpdir(), "inspect-report-"));
  const prior = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = data;
  t.after(() => {
    if (prior === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = prior;
    rmSync(data, { recursive: true, force: true });
  });
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw Error("no inference");
  });
  const archive = exportUpgradePackage(detail(), "summary");
  const submit = (action: string) =>
    POST(
      new Request("http://localhost/api/benchmarks/upgrade/portable?action=" + action, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(archive),
      }),
    );
  const view = await submit("inspect");
  assert.equal(view.status, 200);
  assert.equal((await view.json()).sha256, archive.sha256);
  assert.deepEqual(readdirSync(data), []);
  assert.equal((await submit("import")).status, 200);
  assert.equal((await submit("import")).status, 200);
  assert.equal(
    readdirSync(join(data, "portable-upgrade-archives")).filter((f) => f.endsWith(".json")).length,
    1,
  );
  assert.equal(network.mock.callCount(), 0);
});

test("environment labels cover five languages and incompatible budgets are never compared as raw numbers", async () => {
  const { interfaceText } = await import("@/components/layout/workspace-routes");
  const original = frozenEnvironment(detail(), fingerprint);
  const local = {...original,budgetUnit:"calls" as const};
  for (const lang of ["zh-CN","zh-TW","ja","ko","en"] as const) {
    const rows = environmentRows(original, local, lang === "en", interfaceText(lang));
    assert.equal(rows.find(r => r.key === "budgetUnit")?.state,"different");
    assert.equal(rows.find(r => r.key === "budget")?.state,"unknown");
    assert.equal(rows.find(r => r.key === "secondsPerCall")?.state,"unknown");
    assert.ok(rows.every(r => r.name.trim() && !r.name.includes("undefined")));
    if (lang !== "en") assert.ok(rows.every(r => !/[a-z]/i.test(r.name)));
  }
});
