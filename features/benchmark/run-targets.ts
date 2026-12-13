import { listEvaluationTargets } from "./evaluation-targets";
import type { BenchmarkRequestBody } from "@/features/benchmark/run-plan";
import type { AgentTarget } from "@/lib/agent/types";

export type BenchmarkRunTargetSelection = {
  selectedTargets: AgentTarget[];
  targetIds: string[];
  localTargets: AgentTarget[];
  remoteTargets: AgentTarget[];
};

export function resolveBenchmarkRunTargetSelection(
  body: BenchmarkRequestBody,
): BenchmarkRunTargetSelection | { error: string } {
  const benchmarkTargets = listEvaluationTargets();
  const requested = body.targetIds;
  if (requested !== undefined && (
    !Array.isArray(requested) || requested.some((id) => typeof id !== "string" || !id.trim())
  )) {
    return { error: "Target IDs must be an array of non-empty strings." };
  }
  const ids = requested === undefined ? null : new Set(requested);
  const selectedTargets = ids
    ? benchmarkTargets.filter((target) => ids.has(target.id))
    : benchmarkTargets.filter((target) => target.runtimeOwnership !== "user-managed");
  if (ids && selectedTargets.length !== ids.size) {
    const matched = new Set(selectedTargets.map((target) => target.id));
    const unknown = [...ids].filter((id) => !matched.has(id));
    return { error: `Unknown benchmark targets: ${unknown.join(", ")}.` };
  }

  if (!selectedTargets.length) {
    return { error: "No benchmark targets selected." };
  }

  return {
    selectedTargets,
    targetIds: selectedTargets.map((target) => target.id),
    localTargets: selectedTargets.filter((target) => target.execution === "local"),
    remoteTargets: selectedTargets.filter((target) => target.execution === "remote"),
  };
}
