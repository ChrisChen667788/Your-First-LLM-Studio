import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import type { PersonalJsonRule } from "@/lib/agent/types";
import { inspectLoraQuality, loraAttributionGap } from "@/features/benchmark/lora-quality";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const policy = defaultUpgradePolicy();
const amountRule: PersonalJsonRule = {
  version: 1, exactKeys: true, fields: [{ key: "amount", type: "number", amount: { expected: 59, tolerance: 0.01 } }],
};
const correct = '{"amount":59.01}';
const incorrect = '{"amount":58.98}';
const invalid = '```json\n{"amount":59}\n```';

function answers(left = invalid, right = incorrect, rule = amountRule, rounds = 1) {
  const input = upgradeReportFixture(3, false, rounds);
  input.changeKind = "lora";
  input.loraTemplates = { baseline: "f".repeat(64), candidate: "f".repeat(64) };
  for (const c of input.log.personalCaseSnapshot!) c.jsonRule = rule;
  for (const [i, group] of input.log.results.entries()) {
    const answer = i === 0 ? left : right;
    const revision = "a".repeat(64);
    const adapter = i === 0 ? {} : { adapterId: "checkpoint-10", adapterDigest: "b".repeat(64) };
    Object.assign(group.modelIdentity!, { quantization: "6-bit", artifactRevision: revision, repository: "base", ...adapter });
    for (const sample of group.samples) {
      Object.assign(sample.runtimeEvidence!, {
        actualAdapterId: adapter.adapterId ?? null, actualAdapterDigest: adapter.adapterDigest ?? null,
        actualQuantization: "6Bit", actualArtifactRevision: revision, runtimeFingerprint: "engine-r1",
      });
      Object.assign(sample, { outputText: answer }, evaluatePersonalJson(answer, rule, sample.itemId!));
    }
  }
  return input;
}

const inspect = (input: ReturnType<typeof answers>) => inspectLoraQuality(input, buildUpgradePairs(input));
const report = (input: ReturnType<typeof answers>) => buildUpgradeReport(input, policy, []).scenarios[0];

test("three valid JSON receipts with wrong amounts give zero strict passes and no LoRA recommendation", () => {
  const input = answers();
  const result = inspect(input);
  assert.deepEqual(result.problems, []);
  assert.equal(result.template, "一致");
  assert.deepEqual(result.baselineCounts, { format: 0, value: 0, strict: 0, unknownValue: 3, unknownStrict: 0 });
  assert.deepEqual(result.candidateCounts, { format: 3, value: 0, strict: 0, unknownValue: 0, unknownStrict: 0 });
  assert.equal(result.wrongValue, 3);
  assert.match(result.rows[0].candidate.note, /amount.*59 ± 0.01.*58.98/);
  assert.equal(report(input).verdict, "both-fail");
  assert.equal(report(input).strictPasses?.candidate, 0);
});

test("the original decimal tolerance applies and verified improvement over the base can win", () => {
  const input = answers(incorrect, correct);
  assert.equal(inspect(input).candidateCounts.value, 3);
  assert.equal(report(input).verdict, "replace");
  const previous = structuredClone(input);
  delete previous.loraTemplates;
  assert.equal(inspect(previous).template, "未知");
  assert.equal(report(previous).verdict, "replace");
});

test("a JSON schema without a value rule and an extra-field-only fix cannot establish business gains", () => {
  const onlySchema = answers(invalid, correct, { version: 1, fields: [{ key: "amount", type: "number" }] });
  assert.equal(inspect(onlySchema).candidateCounts.unknownValue, 3);
  assert.equal(report(onlySchema).verdict, "insufficient");
  assert.match(report(onlySchema).gaps.join(), /只检查格式/);
  const onlyKeys = answers('{"amount":59,"extra":true}', correct);
  const { baselineCounts } = inspect(onlyKeys);
  assert.equal(baselineCounts.format, 0);
  assert.equal(baselineCounts.value, 3);
  assert.equal(report(onlyKeys).verdict, "insufficient");
  assert.match(report(onlyKeys).gaps.join(), /仅修复了格式/);
});

test("a plausible adapter name never compensates for a missing or changed digest, template, quantization or engine", () => {
  for (const change of ["digest", "baseline", "engine", "template", "quantization", "input", "repository"]) {
    const input = answers(incorrect, correct);
    const [a, b] = input.log.results;
    const right = b.samples[1].runtimeEvidence!;
    if (change === "digest") right.actualAdapterDigest = "c".repeat(64);
    if (change === "baseline") delete a.samples[1].runtimeEvidence!.actualAdapterId;
    if (change === "engine") right.runtimeFingerprint = "engine-r2";
    if (change === "input") right.inputTokens!++;
    if (change === "template") input.loraTemplates!.candidate = "d".repeat(64);
    if (change === "repository") b.modelIdentity!.repository = "different";
    if (change === "quantization") {
      b.modelIdentity!.quantization = "4bit";
      for (const sample of b.samples) sample.runtimeEvidence!.actualQuantization = "4-bit";
    }
    assert.ok(inspect(input).problems.length > 0, change);
    assert.equal(report(input).verdict, "insufficient", change);
  }
});

test("missing, stale or truncated evidence is unknown and cannot inflate business accuracy", () => {
  const input = answers(incorrect, correct);
  const samples = input.log.results[1].samples;
  samples[0].outputTruncated = true;
  samples[1].outputText = incorrect;
  samples.pop();
  const result = inspect(input);
  assert.equal(result.rows.length, 3);
  assert.equal(result.candidateCounts.unknownValue, 3);
  assert.equal(result.candidateCounts.unknownStrict, 3);
  assert.equal(result.candidateCounts.strict, 0);
  // The original scorer saw the full text before archival. Replay cannot confirm
  // either recorded pass, and the missing answer stays in both denominators.
  const scene = report(input);
  assert.deepEqual(scene.strictPasses, { baseline: 0, candidate: 2, plannedPerSide: 3 });
  assert.equal(scene.verdict, "insufficient");
});

test("repeated identical quality does not become new sources and historical policies keep their behavior", () => {
  const input = answers(correct, correct, amountRule, 3);
  const result = inspect(input);
  assert.equal(result.rows.length, 9);
  assert.equal(result.sources, 3);
  for (const sample of input.log.results[1].samples) sample.latencyMs = input.log.results[0].samples[0].latencyMs;
  assert.equal(report(input).verdict, "retain");
  const legacy = answers(invalid, correct, { version: 1, fields: [{ key: "amount", type: "number" }] });
  assert.equal(loraAttributionGap(legacy, buildUpgradePairs(legacy), { ...policy, decisionScope: undefined }), null);
  legacy.changeKind = "model";
  assert.equal(loraAttributionGap(legacy, buildUpgradePairs(legacy), policy), null);
});

test("speed alone needs an explicit quality tolerance, and measured benefit still matters", () => {
  const input = answers(correct, correct);
  const { maxQualityLoss: omitted, ...unset } = policy;
  assert.equal(omitted, 0);
  const scene = buildUpgradeReport(input, unset, []).scenarios[0];
  assert.equal(scene.verdict, "insufficient");
  assert.match(scene.gaps.join(), /质量退让/);
  assert.equal(report(input).verdict, "replace");
  for (const sample of input.log.results[1].samples) sample.latencyMs = 2500;
  assert.equal(report(input).verdict, "retain");
});

test("LoRA replay separates parse from field types and rejects even valid JSON at a token cutoff", () => {
  const input = answers(incorrect, '{"amount":"59.01"}');
  const row = inspect(input).rows[0].candidate;
  assert.deepEqual([row.parse, row.types, row.value, row.strict], [true, false, null, false]);
  const capped = answers(incorrect, correct);
  capped.log.results[1].samples[0].finishReason = "length";
  assert.equal(inspect(capped).candidateCounts.unknownStrict, 1);
  assert.notEqual(report(capped).verdict, "replace");
});
