import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { calculateTokenThroughputTps, percentile } from "@/lib/agent/metrics";

function average(values: Array<number | null | undefined>) {
  const filtered = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (!filtered.length) return null;
  return Number((filtered.reduce((sum, value) => sum + value, 0) / filtered.length).toFixed(2));
}

export function benchmarkHistoryAverages(samples: AgentBenchmarkSample[]) {
  const successful = samples.filter((sample) => sample.ok);
  return {
    avgFirstTokenLatencyMs: average(successful.map((sample) => sample.firstTokenLatencyMs)),
    avgLatencyMs: average(successful.map((sample) => sample.latencyMs)),
    avgTokenThroughputTps: average(successful.map((sample) =>
      calculateTokenThroughputTps(sample.completionTokens, sample.latencyMs, sample.firstTokenLatencyMs))),
  };
}

function buildPercentiles(values: Array<number | null | undefined>) {
  return {
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99)
  };
}

export function normalizeBenchmarkResult<T extends {
  avgTokenThroughputTps: number;
  avgFirstTokenLatencyMs: number;
  avgLatencyMs: number;
  samples: Array<{
    firstTokenLatencyMs: number | null;
    latencyMs: number;
    completionTokens: number;
    tokenThroughputTps: number | null;
    ok: boolean;
  }>;
}>(result: T, compactSamples = false) {
  const normalizedSamples = result.samples.map((sample) => ({
    ...sample,
    tokenThroughputTps:
      calculateTokenThroughputTps(sample.completionTokens, sample.latencyMs, sample.firstTokenLatencyMs) ?? null
  }));
  const successfulSamples = normalizedSamples.filter((sample) => sample.ok);

  return {
    ...result,
    avgFirstTokenLatencyMs: average(successfulSamples.map((sample) => sample.firstTokenLatencyMs)) ?? 0,
    avgLatencyMs: average(successfulSamples.map((sample) => sample.latencyMs)) ?? 0,
    avgTokenThroughputTps: average(successfulSamples.map((sample) => sample.tokenThroughputTps)) ?? 0,
    firstTokenLatencyPercentiles: buildPercentiles(successfulSamples.map((sample) => sample.firstTokenLatencyMs)),
    totalLatencyPercentiles: buildPercentiles(successfulSamples.map((sample) => sample.latencyMs)),
    tokenThroughputPercentiles: buildPercentiles(successfulSamples.map((sample) => sample.tokenThroughputTps)),
    samples: compactSamples
      ? normalizedSamples.filter((sample) => !sample.ok).slice(-100)
      : normalizedSamples
  };
}

export function countBenchmarkRuleVerdicts(samples: Pick<AgentBenchmarkSample, "ok" | "passed" | "evaluation">[]) {
  if (!samples.length) return undefined;
  const judged = samples.filter((sample) => sample.ok && typeof sample.passed === "boolean" &&
    (!sample.evaluation || sample.evaluation.status === "scored"));
  return { passed: judged.filter((sample) => sample.passed).length, judged: judged.length };
}
