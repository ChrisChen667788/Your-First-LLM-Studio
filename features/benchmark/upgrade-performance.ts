import { callState, requestAccounting } from "./upgrade-accounting";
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
  for (const [key, field] of [["weights_sha256", "weightsSha256"], ["tokenizer_sha256", "tokenizerSha256"], ["input_ids_sha256", "inputIdsSha256"]] as const) {
    const digest = data[key];
    if (typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest)) evidence[field] = digest;
  }
  if (data.residency === "cold" || data.residency === "resident") evidence.residency = data.residency;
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
  const counts = requestAccounting(result.samples);
  const ok = samples.filter(s => callState(s) === "completed");
  const times = observations(ok.map(s => s.latencyMs));
  const memory = observations(samples.map(s => s.runtimeEvidence?.mlxPeakBytes));
  const { failed, skipped, oom, unknown } = counts;
  const overhead = result.loadEvidence?.preparationMs;
  const canEstimate = !counts.priorCount && times.length > 0 && times.length === ok.length && !failed && !skipped && !unknown && Number.isSafeInteger(callsPerTarget) && callsPerTarget > 0;
  const hardware = samples.find(s => s.runtimeEvidence?.weightFileBytes || s.runtimeEvidence?.totalParameters)?.runtimeEvidence;
  return {
    measured: samples.length + (counts.priorCount ?? 0), succeeded: counts.completed, failed, skipped, oom, unknown,
    meanResponseMs: mean(times),
    successfulRequestMs: counts.successfulRequestMs,
    failedRequestMs: counts.failedRequestMs,
    attemptedRequestMs: counts.attemptedRequestMs,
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
