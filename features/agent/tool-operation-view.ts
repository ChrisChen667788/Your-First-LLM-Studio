import type { AgentToolRun } from "@/lib/agent/types";
import { parseToolOutput, readStringField } from "@/features/compare/review";

/** Merge into the original card. Receipts for another action and late progress
 * cannot overwrite a final result, including after restoring a saved session. */
export function mergeToolDecision(current: AgentToolRun, token: string, result: AgentToolRun | null): AgentToolRun {
  const proposal = parseToolOutput(current.output);
  if (proposal?.status !== "confirmation_required" || proposal.confirmationToken !== token) return current;
  const receipt = result ? parseToolOutput(result.output) : null;
  if (result && (result.name !== current.name ||
    (receipt?.operationId && receipt.operationId !== proposal.operationId))) return current;
  const state = readStringField(receipt, "status") || "unknown";
  if (result && receipt?.operationId && receipt.operationId === proposal.operationId &&
    ["ok", "written", "patched", "patched_after_repair", "rejected_by_user", "expired", "cancelled", "error", "blocked", "patch_failed", "dry_run_failed"].includes(state)) {
    return { ...current, output: result.output };
  }
  if (proposal.decisionState === "executing" && state === "pending") return current;
  const decisionState = receipt?.operationId && (state === "executing" || state === "pending") ? state : "unknown";
  return { ...current, output: JSON.stringify({ ...proposal, decisionState }) };
}

export function canResumeToolRun(run: AgentToolRun) {
  const payload = parseToolOutput(run.output);
  return payload?.recovered !== true && payload?.verified !== false && !payload?.confirmationToken && !Object.hasOwn(run.input, "confirmationToken") &&
    ["ok", "written", "patched", "patched_after_repair", "dry_run_ok"].includes(readStringField(payload, "status") || "");
}

export function publicToolDetails(record: Record<string, unknown>) {
  return JSON.stringify(record, (key, value) => key === "confirmationToken" ? undefined : value, 2);
}
