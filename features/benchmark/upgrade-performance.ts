import { isInferenceOutOfMemory, isSkippedBenchmarkSample } from "@/lib/agent/metrics";
import type { AgentBenchmarkResult, BenchmarkRuntimeEvidence } from "@/lib/agent/types";

export { isInferenceOutOfMemory as isBenchmarkOutOfMemory } from "@/lib/agent/metrics";

export function readMlxMeasurement(value: unknown): BenchmarkRuntimeEvidence {
  const evidence: BenchmarkRuntimeEvidence = {};
  if (!value || typeof value !== "object") return evidence;
  const data = value as Record<string, unknown>;
  const fields = {
    native_decode_tps: "nativeDecodeTokensPerSecond", mlx_peak_bytes: "mlxPeakBytes",
    weight_file_bytes: "weightFileBytes", total_parameters: "totalParameters",
    active_parameters: "activeParameters", input_tokens: "inputTokens", submitted_input_tokens: "submittedInputTokens",
  } as const;
  for (const [key, field] of Object.entries(fields)) {
    const n = data[key];
    if (typeof n === "number" && Number.isFinite(n) && n > 0 &&
        (field === "nativeDecodeTokensPerSecond" || Number.isSafeInteger(n))) evidence[field] = n;
  }
  if (typeof data.input_truncated === "boolean") evidence.inputTruncated = data.input_truncated;
  return evidence;
}

function observations(samples: Array<number | null | undefined>) {
  return samples.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0);
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function estimateUpgradePerformance(result: AgentBenchmarkResult, callsPerTarget: number) {
  const samples = result.samples.filter(s => !s.resumedFromCheckpoint);
  const skipped = samples.filter(isSkippedBenchmarkSample).length;
  const ok = samples.filter(s => s.ok);
  const times = observations(ok.map(s => s.latencyMs));
  const memory = observations(samples.map(s => s.runtimeEvidence?.mlxPeakBytes));
  const oom = samples.filter(s => !s.ok && !isSkippedBenchmarkSample(s) && isInferenceOutOfMemory(s.warning)).length;
  const failed = samples.length - ok.length - skipped;
  const overhead = result.loadEvidence?.preparationMs;
  const canEstimate = times.length > 0 && !failed && !skipped && Number.isSafeInteger(callsPerTarget) && callsPerTarget > 0;
  const hardware = samples.find(s => s.runtimeEvidence?.weightFileBytes || s.runtimeEvidence?.totalParameters)?.runtimeEvidence;
  return {
    measured: samples.length, succeeded: ok.length, failed, skipped, oom,
    meanResponseMs: mean(times),
    successfulRequestMs: times.length ? times.reduce((sum, n) => sum + n, 0) : null,
    meanVisibleMs: mean(observations(ok.map(s => s.firstVisibleTokenLatencyMs))),
    nativeDecodeTps: mean(observations(ok.map(s => s.runtimeEvidence?.nativeDecodeTokensPerSecond))),
    peakMlxBytes: memory.length ? Math.max(...memory) : null,
    weightFileBytes: hardware?.weightFileBytes ?? null,
    totalParameters: hardware?.totalParameters ?? null,
    activeParameters: hardware?.activeParameters ?? null,
    preparationMs: overhead ?? null,
    // A planning allowance, not a confidence interval. A single short pilot
    // cannot predict the output lengths of later tasks.
    budgetMs: canEstimate ? [
      Math.round((overhead ?? 0) + Math.min(...times) * callsPerTarget * 0.75),
      Math.round((overhead ?? 0) + Math.max(...times) * callsPerTarget * 1.5),
    ] as const : null,
  };
}
