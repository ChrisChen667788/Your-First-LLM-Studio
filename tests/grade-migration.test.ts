import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import type { PersonalJsonRule } from "@/lib/agent/types";
import { buildUpgradePairs, defaultUpgradePolicy, prepareUpgradeReview, type UpgradeReportInput } from "@/features/benchmark/upgrade-report";
import { gradeImpacts, gradeSummary, hasGradeMigration } from "@/features/benchmark/grade-migration";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const amount: PersonalJsonRule = { version: 1, fields: [
  { key: "n", type: "number", amount: { expected: 42, tolerance: .01 } },
] };

function fixture(tasks = 1, rounds = 1) {
  const input = upgradeReportFixture(tasks, false, rounds);
  const { log } = input;
  input.frozen = {
    identities: [structuredClone(log.results[0].modelIdentity!), structuredClone(log.results[1].modelIdentity!)],
    maxTokens: 128,
  };
  input.cases.forEach((item, i) => { item.jsonRule = structuredClone(log.personalCaseSnapshot![i].jsonRule); });
  for (const [side, result] of log.results.entries()) {
    for (const sample of result.samples) {
      Object.assign(sample, { outputText: side ? '{"n":42.00000000000000001}' : '{"n":42}' },
        evaluatePersonalJson('{"n":42}', input.cases[0].jsonRule!, sample.itemId!));
      sample.evaluation!.evaluatorVersion = "1.1";
    }
  }
  return input;
}
function results(input: UpgradeReportInput) {
  return gradeImpacts(input, buildUpgradePairs(input));
}
function archived(text: string, prior: string, rule?: PersonalJsonRule) {
  const data = fixture(), sample = data.log.results[1].samples[0];
  if (rule) data.cases[0].jsonRule = data.log.personalCaseSnapshot![0].jsonRule = rule;
  Object.assign(sample, evaluatePersonalJson(prior, data.cases[0].jsonRule!, sample.itemId!), { outputText: text });
  sample.evaluation!.evaluatorVersion = "1.1";
  return results(data)[0];
}

test("9.75 · bind original task, model, answer and round without changing stored or reported grades", () => {
  const data = fixture(2, 2);
  data.log.results[0].samples.reverse();
  data.log.results[1].samples[0].evaluation!.evaluatorVersion = "1.2";
  assert.ok(hasGradeMigration(data));
  const copy = structuredClone(data);
  const report = () => prepareUpgradeReview(data).report(defaultUpgradePolicy(), []);
  const before = report();
  const rows = results(data);
  assert.equal(rows.length, 4);
  assert.equal(rows[3].round, 1);
  assert.equal(rows[3].grades[1].issue, "conflict");
  assert.equal(rows[0].round, 2);
  assert.equal(rows[0].task, 1);
  assert.deepEqual(report(), before);
  assert.deepEqual(data, copy);
  for (const group of data.log.results)
    for (const sample of group.samples) sample.evaluation!.evaluatorVersion = "1.2";
  assert.equal(hasGradeMigration(data), false);
});

test("9.75 · absent manifest, mismatched snapshots, duplicates and invalid outputs cannot produce flips", () => {
  for (const change of [
    (d: UpgradeReportInput) => { delete d.frozen; },
    (d: UpgradeReportInput) => { d.cases[0].prompt = "changed"; },
    (d: UpgradeReportInput) => { d.cases[0].jsonRule = amount; },
    (d: UpgradeReportInput) => { d.log.personalCaseSnapshot!.push(d.log.personalCaseSnapshot![0]); },
  ]) {
    const data = fixture();
    change(data);
    assert.equal(results(data)[0].grades[1].issue, "plan");
  }
  for (const change of [
    (d: UpgradeReportInput) => { d.log.results.push(d.log.results[1]); },
    (d: UpgradeReportInput) => { d.log.results[1].modelIdentity!.variantKey = "swapped"; },
    (d: UpgradeReportInput) => { d.log.results[1].samples[0].runtimeEvidence!.actualModel = "swapped"; },
    (d: UpgradeReportInput) => { d.frozen!.maxTokens++; },
  ]) {
    const data = fixture();
    change(data);
    assert.equal(results(data)[0].grades[1].issue, "identity");
  }
  for (const patch of [{ finishReason: "length" }, { outputTruncated: true }, { dispatched: false },
    { outputText: "  " }, { dispatchUnknown: true }, { skipped: true }, { runtimeEvidence: { inputTruncated: true } }]) {
    const data = fixture();
    Object.assign(data.log.results[1].samples[0], patch);
    assert.equal(results(data)[0].grades[1].issue, "answer");
  }
  const data = fixture();
  data.log.results[1].samples.push(data.log.results[1].samples[0]);
  assert.equal(results(data)[0].grades[1].issue, "answer");
});

test("9.76 · a regrade requires the exact scorer, task, grade, score and field evidence", () => {
  for (const patch of [{ evaluatorId: "other" }, { evaluatorVersion: "1.3" }, { configId: "elsewhere" }]) {
    const data = fixture();
    Object.assign(data.log.results[1].samples[0].evaluation!, patch);
    assert.equal(results(data)[0].grades[1].issue, "version");
  }
  for (const change of [
    (d: UpgradeReportInput) => { d.log.results[1].samples[0].passed = false; },
    (d: UpgradeReportInput) => { d.log.results[1].samples[0].score = 0; },
    (d: UpgradeReportInput) => { delete d.log.results[1].samples[0].evaluation!.checks; },
    (d: UpgradeReportInput) => { d.log.results[1].samples[0].evaluation!.checks![2].expected = "17"; },
  ]) {
    const data = fixture();
    change(data);
    assert.equal(results(data)[0].grades[1].issue, "conflict");
  }
});

test("9.76 · historical projection preserves non-numeric syntax and exact amounts at both boundaries", () => {
  for (const text of ['{"n":42,"n":42}', '{"n":"42.00000000000000001"}', '{"n":1e309}', '{"n":+42}', '{"n":4.20e1}']) {
    const row = archived(text, text);
    assert.equal(row.grades[1].issue, undefined, text);
    assert.equal(row.flipped, false);
  }
  const manual = archived('{"n":9007199254740992}', '{"n":9007199254740992}');
  assert.equal(manual.grades[1].issue, "manual");
  for (const [text, old] of [["42.01000000000000001", "42.01"], ["41.98999999999999999", "41.99"]]) {
    const row = archived('{"n":' + text + '}', '{"n":' + old + '}', amount);
    assert.equal(row.flipped, true);
    const grade = row.grades[1];
    if (grade.issue) assert.fail(grade.issue);
    assert.deepEqual(grade.changes[0], { amount: true, path: "/n", before: old, after: text, expected: "42 ± 0.01" });
    assert.equal(archived('{"n":' + old + '}', '{"n":' + old + '}', amount).flipped, false);
  }
});

test("9.77 · changes hidden by another failing field are kept distinct and use JSON pointer escaping", () => {
  const row = archived('{"a/b":{"~":[1e-400]},"b":false}', '{"a/b":{"~":[0]},"b":false}', {
    version: 1, fields: [
      { key: "a/b", type: "object", equals: { "~": [0] } },
      { key: "b", type: "boolean", equals: true },
    ],
  });
  assert.equal(row.fieldsOnly, true);
  assert.equal(row.flipped, false);
  const grade = row.grades[1];
  if (grade.issue) assert.fail(grade.issue);
  assert.equal(grade.changes[0].path, "/a~1b/~0/0");
});

test("9.77–79 · priority, independent side denominators, paired shifts and aggregate-only export", () => {
  const data = fixture(4);
  data.cases[0].critical = false;
  data.cases[2].critical = false;
  const [a, b] = data.log.results;
  a.samples[1].evaluation!.evaluatorVersion = "1.2";
  a.samples[2].outputTruncated = true;
  a.samples[3].outputText = b.samples[3].outputText;
  const rows = results(data), summary = gradeSummary(rows);
  assert.deepEqual(rows.map(r => r.task), [2, 4, 1, 3]);
  assert.equal(summary.pending, 1);
  assert.equal(summary.shifts, 2);
  assert.equal(summary.criticalFlips, 2);
  assert.equal(summary.flips, 4);
  assert.equal(summary.baseline.verified, 3);
  assert.equal(summary.baseline.current, 1);
  assert.equal(summary.baseline.gaps.answer, 1);
  assert.equal(summary.candidate.originalPassed, 4);
  assert.equal(summary.candidate.replayPassed, 0);
  assert.doesNotMatch(JSON.stringify(summary), /42|case-|item-|key-|题目|source-|发票|new|old/);
});

test("9.76 · nested non-finite values preserve the historical Infinity preview", () => {
  const data = fixture();
  const sample = data.log.results[1].samples[0];
  const rule: PersonalJsonRule = { version: 1, fields: [{ key: "n", type: "array", equals: [0] }] };
  data.cases[0].jsonRule = data.log.personalCaseSnapshot![0].jsonRule = rule;
  sample.outputText = '{"n":[1e999]}';
  Object.assign(sample, evaluatePersonalJson(sample.outputText, rule, sample.itemId!));
  sample.evaluation!.evaluatorVersion = "1.1";
  sample.evaluation!.checks![2].actual = "Infinity";
  assert.equal(results(data)[0].grades[1].issue, undefined);
});

test("9.75 · rendered and submitted token drift, provider swaps and duplicate variants block attribution", () => {
  for (const change of [
    (d: UpgradeReportInput) => { d.cases[0].renderedInput = [30, 4096]; },
    (d: UpgradeReportInput) => { d.log.results[1].samples[0].runtimeEvidence!.submittedInputTokens = 512; },
    (d: UpgradeReportInput) => { d.log.results[1].modelIdentity!.provider = "other"; },
    (d: UpgradeReportInput) => {
      d.candidateVariantKey = d.log.results[1].modelIdentity!.variantKey = d.frozen!.identities[1].variantKey = d.baselineVariantKey;
    },
  ]) {
    const data = fixture();
    change(data);
    const [row] = results(data);
    assert.equal(row.grades[1].issue, "identity");
    assert.equal(row.pending, true);
    assert.equal(row.shift, false);
  }
});

test("9.77 · controls are required for relative changes even when individual grades can be reproduced", () => {
  for (const change of [
    (d: UpgradeReportInput) => { d.changeKind = "lora"; },
    (d: UpgradeReportInput) => { d.changeKind = "quantization"; },
    (d: UpgradeReportInput) => {
      d.log.results[1].modelIdentity!.requestedContextWindow = d.frozen!.identities[1].requestedContextWindow = 1024;
      d.log.results[1].samples[0].runtimeEvidence!.effectiveContextWindow = 1024;
    },
  ]) {
    const data = fixture();
    change(data);
    const [row] = results(data);
    assert.ok(row.flipped && row.pending && row.incomparable);
    assert.equal(row.shift, false);
    const stats = gradeSummary([row]);
    assert.equal(stats.incomparable, 1);
    assert.equal(stats.candidate.verified, 1);
  }
});
