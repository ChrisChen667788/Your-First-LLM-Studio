import { resolveTargetWithMode } from "@/lib/agent/providers";
import {
  prewarmTarget,
  releaseLocalBenchmarkRuntime,
  setLocalBenchmarkPrewarmState,
} from "@/features/benchmark/run-local-prewarm";
import type { AgentTarget, BenchmarkLoadEvidence } from "@/lib/agent/types";

export async function prepareLocalBenchmarkRuntime({
  runId,
  target,
}: {
  runId: string;
  target: AgentTarget;
}) {
  if (target.runtimeOwnership === "user-managed") return { benchmarkBaseUrl: null };
  const benchmarkBaseUrl = resolveTargetWithMode(target.id, "standard").resolvedBaseUrl;
  const startedAt = Date.now();
  setLocalBenchmarkPrewarmState(runId, {
    targetId: target.id,
    targetLabel: target.label,
    phase: "releasing-runtime",
    message: `Releasing local runtime before prewarming ${target.label}.`,
    loadingAlias: null,
    startedAt: new Date().toISOString(),
    elapsedMs: 0,
  });
  const released = await releaseLocalBenchmarkRuntime(benchmarkBaseUrl);
  const loadMs = await prewarmTarget(target.id, runId);
  const loadEvidence: BenchmarkLoadEvidence = {
    state: released ? "cold" : "unknown",
    coldLoadMs: released ? loadMs : null,
    preparationMs: Date.now() - startedAt,
  };
  return { benchmarkBaseUrl, loadEvidence };
}

export async function releasePreparedLocalBenchmarkRuntime({
  runId,
  benchmarkBaseUrl,
}: {
  runId: string;
  benchmarkBaseUrl: string | null;
}) {
  if (benchmarkBaseUrl === null) return;
  setLocalBenchmarkPrewarmState(runId, null);
  await releaseLocalBenchmarkRuntime(benchmarkBaseUrl);
}

export function clearLocalBenchmarkRuntimePrewarmState(runId: string) {
  setLocalBenchmarkPrewarmState(runId, null);
}
