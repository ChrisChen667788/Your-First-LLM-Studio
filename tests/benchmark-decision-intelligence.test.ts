import assert from "node:assert/strict";
import test from "node:test";

import {
  buildBenchmarkDecisionIntelligence,
  classifyMath500Sample,
  exactMcnemarPValue,
} from "@/features/benchmark/decision-intelligence-service";
import { buildMath500RunAnalysis } from "@/features/benchmark/math500-run-analysis";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { AgentBenchmarkSample } from "@/lib/agent/types";

const subjects = [
  "Algebra",
  "Counting & Probability",
  "Geometry",
  "Intermediate Algebra",
  "Number Theory",
  "Prealgebra",
  "Precalculus",
];

const rows = Array.from({ length: 500 }, (_, index) => ({
  answer: String(index),
  subject: subjects[index % subjects.length],
  level: (index % 5) + 1,
  unique_id: `test/item-${index}.json`,
}));

function makeSample(index: number, correctCount: number): AgentBenchmarkSample {
  const passed = index < correctCount;
  return {
    run: 1,
    workloadId: "math-500-qualified",
    itemId: rows[index].unique_id,
    firstTokenLatencyMs: 10,
    latencyMs: 100 + index,
    completionTokens: 20 + (index % 40),
    totalTokens: 100,
    tokenThroughputTps: 80,
    outputText: `\\boxed{${passed ? index : index + 1}}`,
    score: passed ? 100 : 0,
    passed,
    evaluation: {
      evaluatorId: "huggingface-math-verify",
      evaluatorVersion: "0.9.0",
      configId: "math-500-v1",
      status: "scored",
      rationale: "fixture",
      extractedGold: [String(index)],
      extractedPrediction: [String(passed ? index : index + 1)],
    },
    resumedFromCheckpoint: index < 490,
    ok: true,
  };
}

function makeLog(runId: string, generatedAt: string, correctCount: number): StoredBenchmarkLog {
  const samples = rows.map((_, index) => makeSample(index, correctCount));
  return {
    kind: "benchmark",
    id: runId,
    runId,
    generatedAt,
    benchmarkMode: "dataset",
    prompt: "",
    datasetId: "math-500-qualified",
    contextWindow: 4096,
    runs: 1,
    providerProfile: "balanced",
    thinkingMode: "standard",
    results: [
      {
        targetId: "local-qwen3-0.6b",
        targetLabel: "Local Qwen3 0.6B",
        resolvedModel: "local-qwen3-0.6b",
        contextWindow: 4096,
        runs: 500,
        okRuns: 500,
        avgFirstTokenLatencyMs: 10,
        avgLatencyMs: 350,
        avgTokenThroughputTps: 80,
        firstTokenLatencyPercentiles: { p50: 10, p95: 10, p99: 10 },
        totalLatencyPercentiles: { p50: 350, p95: 575, p99: 595 },
        tokenThroughputPercentiles: { p50: 80, p95: 80, p99: 80 },
        samples,
      },
    ],
    ok: true,
  };
}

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
