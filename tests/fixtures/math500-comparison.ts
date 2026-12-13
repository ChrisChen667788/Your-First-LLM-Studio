import { math500Binding, math500Prompt } from "@/features/benchmark/math500-item-binding";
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

export const rows = Array.from({ length: 500 }, (_, index) => ({
  answer: String(index),
  problem: `Compute ${index} + 0.`,
  subject: subjects[index % subjects.length],
  level: (index % 5) + 1,
  unique_id: `test/item-${index}.json`,
}));

export function makeSample(index: number, correctCount: number): AgentBenchmarkSample {
  const passed = index < correctCount;
  return {
    run: 1,
    workloadId: "math-500-qualified",
    itemId: rows[index].unique_id,
    math500Binding: math500Binding(rows[index].unique_id, math500Prompt(rows[index].problem), rows[index].answer),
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

export function makeLog(runId: string, generatedAt: string, correctCount: number, targetId = "local-qwen3-0.6b"): StoredBenchmarkLog {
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
        targetId,
        targetLabel: targetId,
        resolvedModel: targetId,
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
