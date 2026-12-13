import assert from "node:assert/strict";
import test from "node:test";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import {
  buildUpgradeReport,
  defaultUpgradePolicy,
  parseUpgradePolicy,
  type UpgradePolicy,
  type UpgradeReportInput,
} from "@/features/benchmark/upgrade-report";

function sample(count: number) {
  const x = upgradeReportFixture(count);
  for (const row of x.cases) row.critical = false;
  return x;
}
function decision(x: UpgradeReportInput, changes: Partial<UpgradePolicy> = {}) {
  return buildUpgradeReport(x, { ...defaultUpgradePolicy(), ...changes }, []).scenarios[0];
}
function allOrders<T>(rows: T[]): T[][] {
  if (!rows.length) return [[]];
  return rows.flatMap((row, i) => allOrders(rows.filter((_, j) => i !== j)).map((rest) => [row, ...rest]));
}
const quality = { qualityWeight: 100, latencyWeight: 0 };
test("the exact 0.2 boundary, explanation and deciding source are invariant to all 24 case orders", () => {
  const x = sample(4);
  x.log.results[0].samples[0].passed = false;
  x.log.results[1].samples[3].passed = false;
  const reference = decision(x);
  assert.equal(reference.score, 0.2);
  assert.equal(reference.verdict, "replace");
  assert.equal(reference.influence, "pivotal");
  const orders = allOrders(x.cases);
  assert.equal(orders.length, 24);
  for (const cases of orders) assert.deepEqual(decision({ ...x, cases }), reference);
  assert.equal(decision(x, { minGain: 0.200001 }).verdict, "retain");
});
test("adding one win at 20 sources never silently switches from fixed-pack to confirmation", () => {
  for (const n of [19, 20]) {
    const x = sample(n);
    for (const s of x.log.results[0].samples.slice(0, 6)) s.passed = false;
    if (n === 20) x.log.results[0].samples[19].passed = false;
    const pack = decision(x, quality);
    assert.equal(pack.verdict, "replace");
    assert.equal(pack.influence, "representative");
    assert.ok(pack.decidingIds.length <= 3);
    const confirm = decision(x, { ...quality, decisionScope: "confirmation" });
    assert.equal(confirm.verdict, "insufficient");
    assert.ok(confirm.interval && confirm.interval[0] < 0.2 && confirm.interval[1] > 0.2);
    assert.equal(confirm.decidingIds.length, 0);
  }
  const independent = sample(100);
  independent.log.results[0].samples.forEach((s) => (s.passed = false));
  const scope = { ...quality, decisionScope: "confirmation" as const };
  assert.equal(decision(independent, scope).verdict, "replace");
  const small = sample(3);
  small.log.results[0].samples.forEach((s) => (s.passed = false));
  assert.equal(decision(small, scope).verdict, "insufficient");
  assert.throws(() => decision(independent, { ...scope, requireHoldout: false }));
  assert.throws(() => decision(independent, { ...scope, latencyWeight: 10 }));
});
test("a representative source does not become pivotal simply by removing required coverage", () => {
  const x = sample(3);
  x.log.results[0].samples[1].passed = false;
  const report = decision(x, quality);
  assert.equal(report.coverageDependencies, 3);
  assert.equal(report.influence, "representative");
  assert.doesNotMatch(report.reason, /都会翻转/);
});
test("repairing a critical historical failure cannot hide three fresh losses or both failing the absolute floor", () => {
  const x = sample(4);
  Object.assign(x.cases[0], { regressionId: "old", holdout: false, critical: true });
  x.log.results[0].samples[0].passed = false;
  x.log.results[1].samples.slice(1).forEach((s) => (s.passed = false));
  const r = decision(x, quality);
  assert.equal(r.regressionPassed, 1);
  assert.equal(r.regressionUnverified, 0);
  assert.deepEqual(r.quality, { baseline: 1, candidate: 0, delta: -1 });
  assert.equal(r.verdict, "insufficient");
  assert.equal(decision(x, { ...quality, minimumQuality: 1 }).verdict, "both-fail");
  assert.equal(decision(x, { qualityWeight: 0, latencyWeight: 100 }).verdict, "insufficient");
});
test("old answers with model drift, missing pairs or scorer drift are counted as unverified exactly once", () => {
  for (const kind of ["model", "missing", "rule"]) {
    const x = sample(4);
    Object.assign(x.cases[0], { regressionId: "old", holdout: false, critical: true });
    const results = x.log.results[1].samples;
    if (kind === "model") results[0].runtimeEvidence!.actualModel = "other";
    if (kind === "missing") results.shift();
    if (kind === "rule") results[0].evaluation!.configId = "other";
    const r = decision(x);
    assert.equal(r.verdict, "insufficient");
    assert.equal(r.regressionPassed, 0);
    assert.equal(r.regressionFailed, 0);
    assert.equal(r.regressionUnverified, 1);
    assert.equal(r.regressionPairs, 1);
    assert.equal(r.plannedCalls, 8);
    assert.equal(r.successfulCalls, kind === "missing" ? 7 : 8);
    assert.equal(r.decidingIds.length, 1);
  }
});
test("quantization requires distinct verified artifacts, pinned base and materially different formats", () => {
  const x = sample(3);
  x.changeKind = "quantization";
  function set(i: number, format: string, digest: string, repository = "org/base@" + "a".repeat(40)) {
    const group = x.log.results[i];
    Object.assign(group.modelIdentity!, { quantization: format, repository, artifactRevision: digest });
    for (const s of group.samples)
      Object.assign(s.runtimeEvidence!, { actualQuantization: format, actualArtifactRevision: digest });
  }
  const a = "1".repeat(64),
    b = "2".repeat(64);
  set(0, "Q4_K_M", a);
  for (const alias of ["q4_k_m", "Q4-K-M", " Q4_K_M "]) {
    set(1, alias, b);
    assert.equal(decision(x).verdict, "insufficient");
  }
  set(1, "Q5_K_M", a);
  assert.equal(decision(x).verdict, "insufficient");
  set(1, "Q5_K_M", b);
  assert.equal(decision(x).verdict, "replace");
  set(0, "Q4_K_M", a, "org/base");
  set(1, "Q5_K_M", b, "org/base");
  const observed = decision(x);
  assert.equal(observed.scoredPairs, 3);
  assert.equal(observed.verdict, "insufficient");
});
test("sealed old policies retain exactly their archived shape and invalid new settings are rejected", () => {
  const old: UpgradePolicy = defaultUpgradePolicy();
  delete old.decisionScope;
  delete old.minimumQuality;
  delete old.maxQualityLoss;
  assert.deepEqual(parseUpgradePolicy(old), old);
  const x = sample(4);
  Object.assign(x.cases[0], { regressionId: "old", holdout: false, critical: true });
  x.log.results[1].samples[0].runtimeEvidence!.actualModel = "wrong-model";
  const legacy = buildUpgradeReport(x, old, []).scenarios[0];
  assert.equal(legacy.verdict, "insufficient");
  assert.equal(legacy.regressionUnverified, 1);
  assert.equal(legacy.decidingIds.length, 0);
  assert.equal(decision(x).decidingIds.length, 1);
  for (const change of [{ decisionScope: "other" }, { minimumQuality: -1 }, { maxQualityLoss: 2 }])
    assert.throws(() => parseUpgradePolicy({ ...old, ...change }));
});
test("a timed out candidate cannot hide the baseline's successful call or shrink the planned denominator", () => {
  const x = sample(1);
  x.log.results[0].samples[0].latencyMs = 120;
  Object.assign(x.log.results[1].samples[0], { ok: false, warning: "timeout", latencyMs: 9000 });
  const r = decision(x, { minSources: 1 });
  assert.deepEqual([r.plannedCalls, r.calls, r.successfulCalls, r.scoredPairs], [2, 2, 1, 0]);
  assert.deepEqual(r.strictPasses, { baseline: 1, candidate: 0, plannedPerSide: 1 });
  assert.equal(r.verdict, "insufficient");
});
