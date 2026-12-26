import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

import { upgradeReportFixture, scoreFrozenFixture } from "./fixtures/upgrade-report";
import type { UpgradeSession } from "@/features/benchmark/upgrade-session";
import { upgradeAccounting, requestAccounting, callState } from "@/features/benchmark/upgrade-accounting";
import { estimateUpgradePerformance } from "@/features/benchmark/upgrade-performance";
import type { UpgradeQualityReceipt } from "@/features/evaluation/upgrade-quality-ci";

const dir = mkdtempSync(path.join(tmpdir(), "verify-upgrade-"));
const previous = { LOCAL_AGENT_DATA_DIR: process.env.LOCAL_AGENT_DATA_DIR,
  FIRST_LLM_WEB_HOST: process.env.FIRST_LLM_WEB_HOST, FIRST_LLM_OPERATOR_TOKEN: process.env.FIRST_LLM_OPERATOR_TOKEN };
let route: typeof import("@/app/api/evaluation/quality-ci/route");
let report: typeof import("@/features/benchmark/upgrade-report");
let sessions: typeof import("@/features/benchmark/upgrade-session");
let planner: typeof import("@/features/benchmark/upgrade-planner");
let logs: typeof import("@/lib/agent/log-store");

before(async () => {
  // Some log and receipt paths are resolved at import time.
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  process.env.FIRST_LLM_WEB_HOST = "127.0.0.1";
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  route = await import("@/app/api/evaluation/quality-ci/route");
  report = await import("@/features/benchmark/upgrade-report");
  sessions = await import("@/features/benchmark/upgrade-session");
  planner = await import("@/features/benchmark/upgrade-planner");
  logs = await import("@/lib/agent/log-store");
});
after(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(dir, { recursive: true, force: true });
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return route.POST(new Request("http://127.0.0.1/api/evaluation/quality-ci", {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
}

const save = (session: UpgradeSession) =>
  writeFileSync(path.join(dir, "benchmark-upgrades-v1.json"), JSON.stringify([session]));

function fixture(count = 10, rounds = 3, scope: "pack" | "confirmation" = "confirmation", chat = false,
  prepare?: (input: ReturnType<typeof upgradeReportFixture>) => void) {
  const input = upgradeReportFixture(count, chat, rounds);
  const { log, cases, baselineId, candidateId } = input;
  const id = randomUUID();
  log.runId = "upgrade-" + id + "-evaluation";
  log.id = "log-" + randomUUID();
  for (const item of log.results[0].samples) item.passed = false;
  prepare?.(input);
  scoreFrozenFixture(input);
  const selected = cases.map((item, index) => ({
    ...log.personalCaseSnapshot![index], ...item, critical: false, partition: "holdout" as const,
  }));
  const totalCalls = count * rounds * 2;
  const createdAt = new Date().toISOString();
  const session: UpgradeSession = {
    id, createdAt, settings: { changeKind: "model", thinkingMode: "standard", contextWindow: 4096, maxTokens: 128 },
    plan: {
      version: 1, baselineId, candidateId, selected, population: selected, rounds, seed: "test",
      mode: "stratified", totalCalls, sourceCount: count,
      input: {
        baselineId, candidateId, rounds, seed: "test", mode: "stratified",
        budget: { kind: "calls", calls: totalCalls }, subset: "all", holdoutPercent: 100,
        pack: { label: "private-pack-name", cases: selected },
      },
    },
    jobs: { evaluation: { status: "completed", runId: log.runId, startedAt: createdAt, pid: process.pid } },
    identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
    votes: [], revisions: [],
    policy: { ...report.defaultUpgradePolicy(), decisionScope: scope, latencyWeight: 0, qualityWeight: 100 },
  };
  session.plan.manifestDigest = createHash("sha256")
    .update(planner.dispatchManifest(session.plan, session.settings, session.policy, session.identities.map(x => x.variantKey)))
    .digest("hex");
  save(session);
  logs.appendBenchmarkLog(log);
  return { session, log, body: { action: "verify-upgrade", upgradeId: id } };
}

test("10 sources repeated 3 times reproduce the UI hold and denominators without leaking answers", async () => {
  const { body, session, log } = fixture();
  const expected = report.buildUpgradeReport(sessions.reportInput(session, log), session.policy, session.votes).scenarios[0];
  assert.equal(expected.verdict, "insufficient");
  const response = await post(body);
  assert.equal(response.status, 422);
  const { ok, receipt } = await response.json() as { ok: boolean; receipt: UpgradeQualityReceipt };
  assert.equal(ok, false);
  assert.equal(receipt.status, "hold");
  assert.equal(receipt.upgradeId, body.upgradeId);
  assert.deepEqual(receipt.scenarios, [{
    scenario: "发票", scope: "confirmation", status: "hold", verdict: "insufficient",
    score: 1, sources: 10, pairs: 30, scoredPairs: 30, plannedCalls: 60, successfulCalls: 60,
    strictPasses: { baseline: 0, candidate: 30, plannedPerSide: 30 },
    interval: expected.interval, decidingIds: expected.decidingIds,
  }]);
  assert.ok(expected.interval && expected.interval[0] < session.policy.minGain);
  assert.doesNotMatch(JSON.stringify(receipt), /题目|回答|private-pack-name|sourceGroupId|outputText|prompt/);
  assert.equal(existsSync(path.join(dir, "evaluation-quality-ci-gates.json")), false);
});

test("pack-only gains remain on hold while adequate independent confirmation can pass", async () => {
  for (const scope of ["pack", "confirmation"] as const) {
    const { body, session, log } = fixture(30, 1, scope);
    const expected = report.buildUpgradeReport(sessions.reportInput(session, log), session.policy, []).scenarios[0];
    const response = await post(body);
    const { ok, receipt } = await response.json();
    assert.equal(response.status, scope === "pack" ? 422 : 200);
    assert.equal(ok, scope === "confirmation");
    assert.equal(receipt.scenarios[0].verdict, "replace");
    assert.equal(receipt.manifestVerified, true);
    assert.equal(receipt.scenarios[0].scope, scope);
    assert.equal(receipt.scenarios[0].status, scope === "pack" ? "hold" : "pass");
    assert.deepEqual(receipt.scenarios[0].decidingIds, expected.decidingIds);
    assert.ok(expected.decidingIds.length);
    assert.doesNotMatch(JSON.stringify(receipt), /题目|回答|private-pack-name|sourceGroupId|outputText|prompt/);
  }
});

test("history without a frozen manifest can be read but cannot pass confirmation", async () => {
  const { body, session } = fixture(30, 1);
  delete session.plan.manifestDigest;
  save(session);
  const response = await post(body);
  assert.equal(response.status, 422);
  const { receipt } = await response.json();
  assert.equal(receipt.scenarios[0].verdict, "replace");
  assert.equal(receipt.scenarios[0].status, "hold");
  assert.equal(receipt.manifestVerified, false);
  assert.equal(receipt.status, "hold");
});

test("frozen answers use saved votes and never use later exploratory policies", async () => {
  const { body, session, log } = fixture(3, 1, "pack", true);
  const input = sessions.reportInput(session, log);
  session.votes = report.buildUpgradePairs(input).map(p => ({
    pairId: p.id, choice: "candidate", reason: "private-vote-reason",
  }));
  const policy = { ...session.policy, minSources: 100 };
  session.revisions.push({ id: randomUUID(), createdAt: session.createdAt, policy, votes: [],
    report: report.buildUpgradeReport(input, policy, []) });
  save(session);
  const { receipt } = await (await post(body)).json();
  assert.equal(receipt.scenarios[0].verdict, "replace");
  assert.equal(receipt.status, "hold");
  assert.doesNotMatch(JSON.stringify(receipt), /private-vote-reason/);
});

test("bad requests never trigger a rehearsal and client results cannot override frozen records", async () => {
  const { body, session } = fixture();
  for (const invalid of [
    "{", "", [], {}, null, { action: "unknown" }, { action: "verify-upgrade" },
    { action: "rehearse", extra: true }, { action: "bind-artifacts", extra: true },
    { ...body, upgradeId: "../test" }, { ...body, policy: {} }, { ...body, votes: [] },
    { ...body, samples: [] }, { ...body, baselineId: "x" }, { ...body, status: "pass" },
    { baselineId: "x", candidateId: "y" }, { upgradeId: session.id },
  ]) {
    assert.equal((await post(invalid)).status, 400);
  }
  assert.equal((await post(body, { "sec-fetch-site": "cross-site" })).status, 401);
  assert.equal((await post({ ...body, upgradeId: randomUUID() })).status, 404);
  session.policy.minGain = 0;
  save(session);
  assert.equal((await post(body)).status, 409);
  for (const status of ["running", "failed", "stopped"] as const) {
    const current = fixture();
    current.session.jobs.evaluation!.status = status;
    save(current.session);
    assert.equal((await post(current.body)).status, 409);
  }
  assert.equal(existsSync(path.join(dir, "evaluation-quality-ci-gates.json")), false);
});

test("an explicit local rehearsal preserves the separate legacy fixture flow", async () => {
  const response = await post({ action: "rehearse" });
  assert.equal(response.status, 200);
  const { receipt } = await response.json();
  assert.equal(receipt.scope, "local-frozen-fixture");
});


test("legacy provided-evidence digests remain stable with reordered manifest keys", async () => {
  const { qualityCiDecisionDigest } = await import("@/features/evaluation/quality-ci-gate");
  const digest = "a".repeat(64);
  const input = {
    baselineId: "base", candidateId: "candidate", minimumDelta: 0.2,
    manifest: {
      judgeVersion: "j1", datasetDigest: digest, scorerVersion: "s1",
      modelDigest: digest, adapterDigest: digest, promptDigest: digest,
    },
    runs: [1, 2, 3].map(seed => ({ seed, baseline: Array(10).fill(0), candidate: Array(10).fill(1) })),
    judgeCalibration: { minimumAgreement: 0.8, predicted: Array(20).fill(1), reference: Array(20).fill(1) },
  };
  const body = { ...input, expectedDecisionDigest: qualityCiDecisionDigest(input) };
  const response = await post(body);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).receipt.scope, "provided-evidence");
  assert.equal((await post({ ...body, action: "verify-upgrade", upgradeId: randomUUID() })).status, 400);
});

test("120ms success and 9s timeout keep identical counts in report, summary and quality CI", async () => {
  const { exportUpgradePackage, inspectPackage } = await import("@/features/benchmark/upgrade-portable");
  const { body, session, log } = fixture(2, 1, "pack", false, x => {
    const [ok, timeout] = x.log.results[1].samples;
    ok.latencyMs = 120;
    Object.assign(timeout, { ok: false, warning: "timed out /private/machine", latencyMs: 9000 });
  });
  const input = sessions.reportInput(session, log);
  const page = report.buildUpgradeReport(input, session.policy, []);
  const totals = upgradeAccounting(report.buildUpgradePairs(input), page);
  const a = totals[0].candidate;
  assert.equal(a.attempted, 2);
  assert.equal(a.completed, 1);
  assert.equal(a.failed, 1);
  assert.equal(a.timeouts, 1);
  assert.equal(a.successfulRequestMs, 120);
  assert.equal(a.failedRequestMs, 9000);
  assert.equal(a.attemptedRequestMs, 9120);
  assert.deepEqual([a.strictPassed, a.scored, a.rulePlanned], [1, 1, 2]);
  assert.equal(page.scenarios[0].strictPasses?.candidate, a.strictPassed);
  const performance = estimateUpgradePerformance(log.results[1], 2);
  assert.equal(performance.attemptedRequestMs, a.attemptedRequestMs);
  const detail = { session, pilot: null, evaluation: log, progress: null };
  const summary = inspectPackage(exportUpgradePackage(detail, "summary"));
  if (summary.kind !== "summary") assert.fail();
  assert.deepEqual(summary.data.scenarios.map(row => row.accounting), totals);
  const exported = inspectPackage(exportUpgradePackage(detail, "receipt"));
  if (exported.kind !== "receipt") assert.fail();
  const failure = exported.data.rows.find(row => row.execution === "timeout")!;
  assert.deepEqual([failure.side, failure.elapsedMs, failure.grade], ["candidate", 9000, "unverified"]);
  const response = await post(body);
  assert.equal(response.status, 422);
  const { receipt } = await response.json();
  assert.deepEqual(receipt.accounting, totals);
  assert.doesNotMatch(JSON.stringify([receipt, summary, exported]), /题目|回答|private-pack-name|sourceGroupId|outputText|prompt|private\/machine/);
});

test("per-side dispatch, missing rows, restored answers and votes keep separate denominators", () => {
  const input = upgradeReportFixture(5);
  const [current, challenger] = input.log.results;
  Object.assign(challenger.samples[0], { resumedFromCheckpoint: true, latencyMs: 7000 });
  Object.assign(challenger.samples[1], { ok: false, skipped: true, latencyMs: 0 });
  Object.assign(challenger.samples[2], { ok: false, latencyMs: 0 });
  Object.assign(challenger.samples[3], { ok: false, dispatched: false, latencyMs: 0 });
  current.samples.shift();
  const counts = upgradeAccounting(report.buildUpgradePairs(input), report.buildUpgradeReport(input, report.defaultUpgradePolicy(), []))[0];
  const a = counts.candidate;
  assert.deepEqual([a.planned, a.completed, a.reused, a.unknown, a.skipped], [5, 1, 1, 1, 2]);
  assert.deepEqual([a.strictPassed, a.rulePlanned, a.attempted, a.successfulRequestMs], [2, 5, 1, 500]);
  assert.equal(a.attemptedRequestMs, null);
  assert.equal(counts.baseline.missing, 1);
  assert.equal(counts.baseline.attemptedRequestMs, null);
  const subjective = upgradeReportFixture(1, true);
  const pairs = report.buildUpgradePairs(subjective);
  const voted = report.buildUpgradeReport(subjective, report.defaultUpgradePolicy(), [{ pairId: pairs[0].id, choice: "candidate", reason: "" }]);
  const voteCounts = upgradeAccounting(pairs, voted)[0].candidate;
  assert.deepEqual([voteCounts.scored, voteCounts.rulePlanned, voteCounts.strictPassed], [0, 0, 0]);
});

test("dispatch evidence distinguishes a real zero-duration failure from a missing clock or a prewarm placeholder", () => {
  const base = upgradeReportFixture(1).log.results[0].samples[0];
  const explicit = { ...base, ok: false, dispatched: true, latencyMs: 0, warning: "OOM" };
  assert.equal(callState(explicit), "oom");
  assert.equal(callState({ ...explicit, dispatched: false }), "skipped");
  assert.equal(callState({ ...explicit, dispatched: undefined }), "unknown");
  const counts = requestAccounting([explicit, { ...explicit, latencyMs: Number.NaN, warning: "cancelled" }]);
  assert.deepEqual([counts.attempted, counts.failed, counts.oom, counts.cancelled], [2, 2, 1, 1]);
  assert.equal(counts.failedRequestMs, null);
  assert.equal(counts.attemptedRequestMs, null);
});

test("December 13 counts and a synthetic retry reconcile across the report, three exports, reimport, and CI", async () => {
  const { readFileSync } = await import("node:fs");
  const { priorRequests } = await import("@/features/benchmark/upgrade-accounting");
  const { exportUpgradePackage, inspectPackage } = await import("@/features/benchmark/upgrade-portable");
  const { importPortable, reopenPortable } = await import("@/features/benchmark/upgrade-portable-store");
  const { baseline, candidate } = (await import("./fixtures/upgrade-attempts.json")).default;
  const historical = inspectPackage(JSON.parse(readFileSync("docs/assets/decision-2026-12-13/failed-summary.json", "utf8")));
  if (historical.kind !== "summary") assert.fail();
  for (const recovered of [false, true]) {
    const { body, session, log } = fixture(4, 1, "pack", false, input => {
      for (const [side, rows] of [baseline, candidate].entries()) {
        for (const [index, original] of rows.entries()) {
          const sample = input.log.results[side].samples[index];
          Object.assign(sample, original, { dispatched: true });
          if (recovered) {
            sample.priorAttempts = priorRequests(sample);
            if (sample.ok) sample.resumedFromCheckpoint = true;
            else Object.assign(sample, { latencyMs: 170, ok: true, passed: true });
          }
          sample.outputText = sample.ok ? JSON.stringify({ n: sample.passed ? 42 : 41 }) : undefined;
        }
      }
    });
    const detail = { session, pilot: null, evaluation: log, progress: null };
    const input = sessions.reportInput(session, log);
    const page = report.buildUpgradeReport(input, session.policy, []);
    const totals = upgradeAccounting(report.buildUpgradePairs(input), page);
    const c = totals[0].candidate;
    if (!recovered) assert.deepEqual(totals[0], historical.data.scenarios[0].accounting);
    assert.deepEqual([c.strictPassed, c.scored, c.rulePlanned, c.attempted, c.failed, c.failedRequestMs, c.attemptedRequestMs],
      recovered ? [4, 4, 4, 5, 1, 113, 900] : [3, 3, 4, 4, 1, 113, 730]);
    assert.equal(estimateUpgradePerformance(log.results[1], 4).attemptedRequestMs, c.attemptedRequestMs);
    for (const kind of ["summary", "private", "receipt"] as const) {
      const imported = importPortable(JSON.parse(JSON.stringify(exportUpgradePackage(detail, kind))));
      const reopened = reopenPortable(imported.sha256);
      assert.deepEqual(imported, reopened);
      if (reopened.kind === "summary") assert.deepEqual(reopened.data.scenarios.map(r => r.accounting), totals);
      if (reopened.kind === "receipt") assert.deepEqual(reopened.accounting, totals[0]);
      if (reopened.kind === "private") assert.deepEqual(reopened.accounting, totals);
    }
    const { receipt } = await (await post(body)).json();
    assert.deepEqual(receipt.accounting, totals);
  }
});

test("a missing clock remains unknown after retry and private JSON replay", async () => {
  const { exportUpgradePackage, inspectPackage } = await import("@/features/benchmark/upgrade-portable");
  const { portableView } = await import("@/features/benchmark/upgrade-portable-store");
  const { body, session, log } = fixture(2, 1, "pack", false, input => {
    const [a, b] = input.log.results[1].samples;
    a.latencyMs = Number.NaN;
    b.priorAttempts = [{ state: "timeout", elapsedMs: null }];
  });
  const detail = { session, pilot: null, evaluation: log, progress: null };
  for (const kind of ["summary", "private", "receipt"] as const) {
    const view = portableView(inspectPackage(JSON.parse(JSON.stringify(exportUpgradePackage(detail, kind)))));
    const c = (view.kind === "summary" ? view.data.scenarios[0].accounting :
      view.kind === "private" ? view.accounting[0] : view.accounting)!.candidate;
    assert.deepEqual([c.planned, c.attempted, c.timeouts, c.successfulRequestMs, c.failedRequestMs, c.attemptedRequestMs],
      [2, 3, 1, null, null, null]);
  }
  const { receipt } = await (await post(body)).json();
  assert.equal(receipt.accounting[0].candidate.attemptedRequestMs, null);
});
