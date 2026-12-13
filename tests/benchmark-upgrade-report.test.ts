import assert from "node:assert/strict";
import test from "node:test";
import { upgradeReportFixture as fixture } from "./fixtures/upgrade-report";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  defaultUpgradePolicy,
  parseUpgradePolicy,
  parseUpgradeVote,
  type UpgradeReportInput,
} from "@/features/benchmark/upgrade-report";

const policy = defaultUpgradePolicy();
const report = (x: UpgradeReportInput) => buildUpgradeReport(x, policy, []).scenarios[0];
test("critical regression, no change, metadata uncertainty and shared failure produce distinct decisions", () => {
  const input = fixture();
  assert.equal(report(input).verdict, "replace");
  input.log.results[1].samples[0].passed = false;
  assert.equal(report(input).verdict, "retain");
  assert.deepEqual(report(input).decidingIds, [buildUpgradePairs(input)[0].id]);
  input.log.results[0].samples[0].passed = false;
  assert.equal(report(input).verdict, "both-fail");
  assert.equal(report(input).bothFailed, 1);
  delete input.log.results[0].samples[0].runtimeEvidence;
  assert.equal(report(input).verdict, "insufficient");
  const flat = fixture();
  flat.log.results[0].samples.forEach((s) => (s.latencyMs = 500));
  assert.equal(report(flat).verdict, "retain");
});
test("aligns by stable item and repeat, preserves asymmetric gaps, and groups repeated sources", () => {
  const x = fixture(4, true, 2);
  x.log.results.reverse();
  x.log.results[0].samples.reverse();
  x.log.results[1].samples.splice(1, 1);
  x.log.results[0].samples.shift();
  x.cases.reverse();
  const pairs = buildUpgradePairs(x);
  assert.equal(pairs[0].caseId, "case-3");
  assert.equal(pairs[0].baseline?.outputText, "回答old30");
  assert.equal(pairs.find((p) => p.caseId === "case-0" && p.round === 2)?.baseline, undefined);
  assert.equal(pairs[1].candidate, undefined);
  assert.equal(report(x).missing, 2);
  const vote = parseUpgradeVote({ pairId: pairs[0].id, choice: "candidate", reason: " 更短 " }, x);
  assert.equal(vote.reason, "更短");
  assert.throws(() => parseUpgradeVote({ ...vote, pairId: pairs[1].id }, x));
  assert.equal(report(x).reviewed, 0);
  const reviewed = buildUpgradeReport(x, policy, [vote]).scenarios[0];
  assert.equal(reviewed.reviewed, 1);
  assert.equal(reviewed.improved, 1);
  assert.equal(reviewed.verdict, "insufficient");
  const repeated = fixture(6, true, 2);
  repeated.cases.forEach((c, i) => {
    c.sourceGroupId = "one";
    repeated.log.personalCaseSnapshot![i].sourceGroupId = "one";
  });
  const votes = buildUpgradePairs(repeated).map((p) => ({
    pairId: p.id,
    choice: "candidate" as const,
    reason: "",
  }));
  const r = buildUpgradeReport(repeated, policy, votes).scenarios[0];
  assert.deepEqual(
    [r.sources, r.scoredPairs, r.reviewed, r.interval, r.verdict],
    [1, 12, 12, null, "insufficient"],
  );
});
test("scene judgments, weight revisions and a source-group interval use the same original outputs", () => {
  const x = fixture(24, true);
  for (let i = 0; i < 24; i++) {
    x.cases[i].critical = false;
    if (i >= 21) x.log.personalCaseSnapshot![i].scenario = x.cases[i].scenario = "工作群";
  }
  const votes = buildUpgradePairs(x).map((p) => ({
    pairId: p.id,
    choice: p.scenario === "工作群" ? ("baseline" as const) : ("candidate" as const),
    reason: "语气",
  }));
  const before = buildUpgradeReport(x, policy, votes);
  assert.equal(before.scenarios[0].verdict, "replace");
  assert.deepEqual(before.scenarios[0].interval, [1, 1]);
  assert.equal(before.scenarios[1].verdict, "retain");
  assert.equal(before.scenarios[1].interval, null);
  const after = buildUpgradeReport(
    x,
    { ...policy, byScenario: { 工作群: { ...policy, qualityWeight: 10, latencyWeight: 90 } } },
    votes,
  );
  assert.equal(after.scenarios[1].verdict, "replace");
  assert.equal(after.scenarios[1].rows[0].qualityDelta, -1);
  const skipped = buildUpgradeReport(x, policy, [{ ...votes[0], choice: "skip" }]).scenarios[0];
  assert.equal(skipped.reviewed, 0);
  const neither = buildUpgradeReport(x, policy, [{ ...votes[0], choice: "both-bad" }]).scenarios[0];
  assert.equal(neither.bothFailed, 1);
});
test("confirmed OOM with a deployment limit, missing memory, clipped windows, quantization and LoRA evidence", () => {
  const x = fixture();
  const c = x.log.results[1].samples[0],
    b = x.log.results[0].samples[0];
  const mem = { ...policy, maxMemoryGiB: 4 };
  delete c.runtimeEvidence!.mlxPeakBytes;
  assert.equal(buildUpgradeReport(x, mem, []).scenarios[0].verdict, "insufficient");
  c.ok = false;
  c.warning = "CUDA out of memory";
  assert.equal(buildUpgradeReport(x, mem, []).scenarios[0].verdict, "retain");
  b.ok = false;
  b.warning = "insufficient device memory";
  assert.equal(buildUpgradeReport(x, mem, []).scenarios[0].verdict, "both-fail");
  for (const kind of ["quantization", "lora"] as const)
    assert.equal(report({ ...fixture(), changeKind: kind }).verdict, "insufficient");
  const z = fixture();
  z.log.results[1].samples[0].runtimeEvidence!.inputTokens = 4070;
  assert.equal(report(z).verdict, "insufficient");
  const budget = fixture();
  budget.log.results[1].samples[0].outputBudgetTokens = 127;
  assert.equal(report(budget).verdict, "insufficient");
  const omitted = fixture();
  omitted.requiredStrata = [{ scenario: "发票", stratum: "更正件" }];
  assert.equal(report(omitted).verdict, "insufficient");
  const quick = fixture();
  quick.cases.forEach((c) => (c.holdout = false));
  assert.equal(report(quick).verdict, "insufficient");
  assert.throws(() => parseUpgradePolicy({ ...policy, qualityWeight: 0, latencyWeight: 0 }));
  assert.throws(() => parseUpgradePolicy({ ...policy, minSources: 0.5 }));
});
test("quick runs cannot recommend a replacement, and each deciding source changes the threshold when removed", () => {
  assert.equal(report({ ...fixture(), mode: "quick" }).verdict, "insufficient");
  const x = fixture(3);
  for (const c of x.cases) c.critical = false;
  for (const s of x.log.results[0].samples) s.latencyMs = 500;
  x.log.results[0].samples[1].passed = false;
  const d = buildUpgradeReport(x, { ...policy, qualityWeight: 100, latencyWeight: 0 }, []).scenarios[0];
  assert.equal(d.verdict, "replace");
  assert.equal(d.decidingIds.length, 1);
  assert.equal(d.rows.find((r) => r.pairId === d.decidingIds[0])!.caseId, "case-1");
  assert.match(d.reason, /去掉/);
});

test("shared archived rule failures remain visible without comparable settings, and a development-only chat requests a vote", () => {
  const x = fixture(1);
  for (const group of x.log.results) {
    const sample = group.samples[0];
    sample.passed = false;
    sample.evaluation!.checks = [
      { kind: "parse", status: "fail", expected: "JSON object", actual: "Markdown fence" },
    ];
    delete sample.runtimeEvidence!.effectiveContextWindow;
  }
  const s = report(x);
  assert.equal(s.verdict, "insufficient");
  assert.equal(s.scoredPairs, 0);
  assert.equal(s.bothFailed, 0);
  assert.equal(s.rawBothRuleFailures, 1);
  assert.equal(s.rows[0].outcome, "unknown");
  assert.equal(s.rows[0].commonRuleFailures[0].baselineActual, "Markdown fence");
  x.log.results[1].samples[0].evaluation!.configId = "other-rule";
  assert.equal(report(x).rawBothRuleFailures, 0);
  const chat = fixture(1, true);
  chat.cases[0].holdout = false;
  chat.cases[0].critical = false;
  assert.ok(report(chat).gaps.some((g) => g.includes("缺本人偏好票")));
  assert.equal(report(chat).verdict, "insufficient");
});
