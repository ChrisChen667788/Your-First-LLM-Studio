import assert from "node:assert/strict";
import test from "node:test";

import {
  buildBenchmarkDecisionIntelligence,
  classifyMath500Sample,
  exactMcnemarPValue,
} from "@/features/benchmark/decision-intelligence-service";
import { buildMath500RunAnalysis } from "@/features/benchmark/math500-run-analysis";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { makeLog, makeSample, rows } from "./fixtures/math500-comparison";

test("decision intelligence audits one full run without inventing a candidate", () => {
  const evidence = buildBenchmarkDecisionIntelligence({
    logs: [makeLog("baseline", "2026-08-10T00:00:00.000Z", 160)],
    rows,
    dataset: { revision: "fixture", sha256: "a".repeat(64), rowCount: 500 },
  });
  assert.equal(evidence.localStatus, "pass");
  assert.equal(evidence.audit?.accountedSamples, 500);
  assert.equal(evidence.audit?.extractionCoveragePct, 100);
  assert.equal(evidence.audit?.errorTaxonomy.find((entry) => entry.key === "correct")?.count, 160);
  assert.equal(evidence.audit?.errorTaxonomy.find((entry) => entry.key === "semantic-mismatch")?.count, 340);
  assert.equal(evidence.comparison?.promotionDecision, "evidence-needed");
  assert.equal(evidence.eligibleRuns.length, 1);
  assert.equal(evidence.power?.targets.length, 3);
});

test("paired candidate comparison applies McNemar and non-inferiority gates", () => {
  const evidence = buildBenchmarkDecisionIntelligence({
    logs: [
      makeLog("baseline", "2026-08-10T00:00:00.000Z", 160),
      makeLog("candidate", "2026-08-11T00:00:00.000Z", 170),
    ],
    rows,
    dataset: { revision: "fixture", sha256: "a".repeat(64), rowCount: 500 },
  });
  assert.equal(evidence.comparison?.sharedSamples, 500);
  assert.equal(evidence.comparison?.discordant.candidateWins, 10);
  assert.equal(evidence.comparison?.discordant.baselineWins, 0);
  assert.equal(evidence.comparison?.deltaPct, 2);
  assert.equal(evidence.comparison?.mcnemarExactPValue, 0.001953);
  assert.equal(evidence.comparison?.promotionDecision, "pass");
});

test("error taxonomy distinguishes extraction and runtime failures", () => {
  const sample = makeSample(200, 160);
  assert.equal(classifyMath500Sample(sample), "semantic-mismatch");
  assert.equal(
    classifyMath500Sample({ ...sample, evaluation: { ...sample.evaluation!, extractedPrediction: [] } }),
    "answer-not-extracted",
  );
  assert.equal(classifyMath500Sample({ ...sample, ok: false }), "runtime-failure");
  assert.equal(exactMcnemarPValue(10, 0), 0.001953);
});

const dataset = { revision: "fixture", sha256: "a".repeat(64), rowCount: 500 };

test("499 changed evaluator configs cannot inherit the first item's valid fingerprint", () => {
  const baseline = makeLog("baseline", "2026-08-10T00:00:00Z", 160);
  const candidate = makeLog("candidate", "2026-08-11T00:00:00Z", 170);
  for (const sample of candidate.results[0].samples.slice(1)) sample.evaluation!.configId = "math-500-v2";
  const before = buildMath500RunAnalysis(baseline, rows, dataset)!;
  const after = buildMath500RunAnalysis(candidate, rows, dataset)!;
  assert.equal(before.localStatus, "pass");
  assert.equal(after.localStatus, "hold");
  assert.notEqual(before.evaluator.fingerprint, after.evaluator.fingerprint);
  assert.equal(after.evaluator.configId, null);
  const decision = buildBenchmarkDecisionIntelligence({ logs: [baseline, candidate], rows, dataset });
  assert.equal(decision.localStatus, "hold");
  assert.equal(decision.comparison?.promotionDecision, "hold");
  assert.equal(decision.comparison?.evaluatorCompatible, false);
  assert.equal(decision.comparison?.sharedSamples, 1);
  assert.deepEqual(decision.comparison?.incompatibleItemIds, rows.slice(1).map(row => row.unique_id).sort());
  assert.deepEqual(decision.eligibleRuns.map(run => run.runId), ["baseline"]);
});

test("both runs using the same invalid binding must still fail closed", () => {
  const mutations: Array<(samples: AgentBenchmarkSample[]) => void> = [
    samples => { samples[499].evaluation!.evaluatorId = "other"; },
    samples => { samples[499].evaluation!.evaluatorVersion = "unknown"; },
    samples => { samples[499].evaluation!.status = "error"; },
    samples => { samples[499].evaluation = undefined; },
    samples => { samples[499].itemId = "foreign"; },
    samples => { samples[499].itemId = samples[498].itemId; },
    samples => { samples[499].ok = false; },
    samples => { samples[499].legacyIdentityUnverified = true; },
  ];
  for (const mutate of mutations) {
    const logs = [makeLog("baseline", "2026-08-10T00:00:00Z", 160), makeLog("candidate", "2026-08-11T00:00:00Z", 170)];
    for (const log of logs) mutate(log.results[0].samples);
    const decision = buildBenchmarkDecisionIntelligence({ logs, rows, dataset });
    assert.equal(decision.localStatus, "hold");
    assert.equal(decision.comparison?.promotionDecision, "hold");
    assert.equal(decision.comparison?.evaluatorCompatible, false);
    assert.ok(decision.comparison?.incompatibleItemIds?.includes(rows[499].unique_id));
    assert.equal(decision.eligibleRuns.length, 0);
  }
});

test("frozen item and evaluator identity survives result reordering but not a malformed dataset", () => {
  const baseline = makeLog("baseline", "2026-08-10T00:00:00Z", 160);
  const candidate = makeLog("candidate", "2026-08-11T00:00:00Z", 170);
  candidate.results[0].samples.reverse();
  const decision = buildBenchmarkDecisionIntelligence({ logs: [baseline, candidate], rows, dataset });
  assert.equal(decision.comparison?.promotionDecision, "pass");
  assert.equal(decision.comparison?.sharedSamples, 500);
  assert.equal(decision.comparison?.discordant.candidateWins, 10);
  assert.deepEqual(decision.comparison?.incompatibleItemIds, []);
  const duplicate = [...rows.slice(0, 499), rows[0]];
  assert.equal(buildMath500RunAnalysis(candidate, duplicate, dataset)?.localStatus, "hold");
  assert.equal(buildMath500RunAnalysis(candidate, rows, { ...dataset, rowCount: 499 })?.localStatus, "hold");
});

test("the review keeps partial and drifted candidates visible without promoting them", () => {
  const baseline = makeLog("base", "2026-08-10", 160);
  const candidate = makeLog("new", "2026-08-11", 170);
  const samples = candidate.results[0].samples;
  for (const sample of samples.slice(1)) sample.evaluation!.configId = "math-500-v2";
  const input = { rows, dataset, logs: [baseline, candidate], review: true, baselineRunId: "base", candidateRunId: "new" };
  const drift = buildBenchmarkDecisionIntelligence(input);
  assert.equal(drift.reviewRuns?.length, 2);
  assert.equal(drift.itemReview?.items.filter(i => i.issues.includes("scorer")).length, 499);
  assert.equal(drift.comparison?.sharedSamples, 1);
  assert.equal(drift.comparison?.promotionDecision, "hold");
  samples.pop();
  samples[1].itemId = samples[2].itemId;
  const partial = buildBenchmarkDecisionIntelligence(input);
  assert.equal(partial.itemReview?.items.filter(i => i.issues.includes("duplicate")).length, 1);
  assert.equal(partial.itemReview?.items.filter(i => i.issues.includes("missing")).length, 2);
  assert.equal(partial.comparison?.promotionDecision, "hold");
  const duplicate = buildBenchmarkDecisionIntelligence({ ...input, itemId: samples[2].itemId });
  assert.equal(duplicate.itemReview?.detail?.right.length, 2);
});

test("frozen questions, references, revision, missing answers and old sessions fail closed by item", () => {
  const baseline = makeLog("base", "2026-08-10", 160);
  const candidate = makeLog("new", "2026-08-11", 170);
  const samples = candidate.results[0].samples;
  samples[0].math500Binding!.prompt += " altered";
  samples[1].math500Binding!.gold = "changed";
  samples[2].math500Binding!.revision = "other";
  delete samples[3].math500Binding;
  delete samples[4].outputText;
  const input = { rows, dataset, logs: [baseline, candidate], review: true };
  const evidence = buildBenchmarkDecisionIntelligence(input);
  assert.deepEqual(evidence.itemReview?.items.slice(0, 5).map(i => i.issues),
    [["question"], ["gold"], ["scorer"], ["unknown"], ["runtime"]]);
  assert.equal(evidence.comparison?.sharedSamples, 495);
  assert.equal(evidence.comparison?.promotionDecision, "hold");
  assert.equal(evidence.itemReview?.detail, null);
  assert.ok(!JSON.stringify(evidence.itemReview).includes("boxed"));
  const reversed = buildBenchmarkDecisionIntelligence({ ...input, logs: [candidate, baseline], itemId: samples[1].itemId });
  assert.equal(reversed.itemReview?.detail?.left[0].gold, "1");
  assert.equal(reversed.itemReview?.detail?.right[0].gold, "changed");
  assert.equal(reversed.itemReview?.digest, evidence.itemReview?.digest);
  samples.reverse();
  assert.equal(buildBenchmarkDecisionIntelligence(input).itemReview?.digest, evidence.itemReview?.digest);
  samples[0].outputText = "different answer";
  assert.notEqual(buildBenchmarkDecisionIntelligence(input).itemReview?.digest, evidence.itemReview?.digest);
});

test("repeated snapshots do not invent a candidate and explicit single review never substitutes another run", () => {
  const a = makeLog("base", "2026-08-10", 160);
  const b = makeLog("new", "2026-08-11", 170);
  const input = { rows, dataset, logs: [a, structuredClone(a)], review: true };
  const review = buildBenchmarkDecisionIntelligence(input);
  assert.equal(review.reviewRuns?.length, 1);
  assert.equal(review.itemReview?.candidate, null);
  assert.throws(() => buildBenchmarkDecisionIntelligence({ ...input, baselineRunId: "base", candidateRunId: "base" }));
  const single = buildBenchmarkDecisionIntelligence({ ...input, logs: [a, b], baselineRunId: "base" });
  assert.equal(single.itemReview?.candidate, null);
  assert.equal(single.comparison?.promotionDecision, "evidence-needed");
});

test("a saved review belongs to the selected snapshot and even failed attempts freeze the task", async () => {
  const { scoreAndRecordBenchmarkSample } = await import("@/features/benchmark/score-and-record-sample");
  const { math500Prompt } = await import("@/features/benchmark/math500-item-binding");
  const row = rows[0], baseline = makeLog("base", "2026-08-10", 160);
  const failed = await scoreAndRecordBenchmarkSample({ ...makeSample(0, 1), ok: false, math500Binding: undefined }, {
    workloadId: "math-500-qualified", workloadLabel: "MATH-500", sampleRun: 1, itemId: row.unique_id,
    prompt: math500Prompt(row.problem), evaluator: { kind: "math-equivalence", evaluatorId: "huggingface-math-verify",
      evaluatorVersion: "0.9.0", configId: "math-500-v1", gold: row.answer }, contextWindow: 4096, maxTokens: 256,
  });
  assert.deepEqual(failed.math500Binding, baseline.results[0].samples[0].math500Binding);
  const input = { dataset, logs: [baseline], review: true };
  const original = buildBenchmarkDecisionIntelligence({ ...input, rows });
  const changed = buildBenchmarkDecisionIntelligence({ ...input, rows: [{ ...row, problem: "changed" }, ...rows.slice(1)] });
  assert.notEqual(original.itemReview?.digest, changed.itemReview?.digest);
  assert.deepEqual(changed.itemReview?.items[0].issues, ["question"]);
});

test("power counts scored answers while the audit retains every recorded attempt", () => {
  const log = makeLog("base", "2026-08-10", 1);
  const samples = log.results[0].samples;
  for (const sample of samples.slice(1)) {
    sample.ok = false;
    sample.evaluation = undefined;
    sample.passed = null;
    sample.score = null;
    sample.outputText = undefined;
  }
  const assess = () => buildBenchmarkDecisionIntelligence({ logs: [log], rows, dataset, review: true });
  const one = assess();
  assert.equal(one.localStatus, "hold");
  assert.equal(one.baseline?.accuracy, 100);
  assert.equal(one.audit?.accountedSamples, 500);
  assert.equal(one.reviewRuns?.[0].scored, 1);
  assert.deepEqual(one.power?.targets.map(t => t.availableSamples), [1, 1, 1]);
  assert.ok(one.power?.targets.every(t => !t.sufficientlyPowered));

  samples.length = 7;
  const partial = assess();
  assert.equal(partial.audit?.accountedSamples, 7);
  assert.equal(partial.reviewRuns?.[0].samples, 7);
  assert.equal(partial.reviewRuns?.[0].scored, 1);
  assert.deepEqual(partial.power, one.power);

  samples.shift();
  const zero = assess();
  assert.equal(zero.reviewRuns?.[0].samples, 6);
  assert.equal(zero.reviewRuns?.[0].scored, 0);
  assert.equal(zero.localStatus, "hold");
  assert.equal(zero.baseline, null);
  assert.equal(zero.power, null);
});

test("a scored truncation, wrong model and mismatched output budget keep raw answers but do not vote",()=>{
  const a=makeLog("a","2026-08-10",160), b=makeLog("b","2026-08-11",165);
  const samples=b.results[0].samples;
  samples[0].finishReason="length";
  samples[1].runtimeEvidence={actualModel:"unrequested-model"};
  b.results[0].resolvedModel="requested-model";
  samples[2].outputBudgetTokens=512;
  a.results[0].samples[2].outputBudgetTokens=256;
  const check=buildBenchmarkDecisionIntelligence({logs:[a,b],rows,dataset,review:true,itemId:samples[0].itemId});
  assert.deepEqual(check.itemReview?.items.slice(0,3).map(r=>r.issues),[["truncated"],["identity"],["budget"]]);
  assert.equal(check.comparison?.sharedSamples,497);
  assert.equal(check.itemReview?.detail?.right[0].text,samples[0].outputText);
});
