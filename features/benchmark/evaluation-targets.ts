import { DurableJsonStoreError } from "@/features/persistence/durable-json-store";
import { resolveTargetWithMode } from "@/lib/agent/providers";
import { listServerAgentTargets } from "@/lib/agent/server-targets";
import type { AgentTarget, AgentThinkingMode, ResolvedTarget } from "@/lib/agent/types";
import { listUserManagedTargets, normalizeUserManagedBase } from "@/features/runtime/user-managed-endpoints";

// Only evaluation surfaces accept user-managed services. MLX administration uses the project registry.
export function listEvaluationTargets(managed = listServerAgentTargets()) {
  try {
    return [...managed, ...listUserManagedTargets()];
  } catch (error) {
    // A quarantined user catalog must not block evaluation of existing project targets.
    if (error instanceof DurableJsonStoreError && error.code === "store_corrupt") return managed;
    throw error;
  }
}

export function getEvaluationTarget(id: string) {
  return listEvaluationTargets().find(target => target.id === id);
}

export function resolveEvaluationTarget(target: AgentTarget, mode: AgentThinkingMode): ResolvedTarget {
  if (target.runtimeOwnership === "user-managed") {
    return {
      ...target,
      resolvedBaseUrl: normalizeUserManagedBase(target.baseUrlDefault),
      resolvedModel: target.modelDefault,
    };
  }
  return resolveTargetWithMode(target.id, mode);
}
