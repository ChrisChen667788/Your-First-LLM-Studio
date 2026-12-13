import { runUserManagedChat } from "@/features/runtime/user-managed-chat";
import { resolveSuggestedMaxTokens } from "@/lib/agent/providers";
import type { AgentChatRequest, AgentChatResponse, ResolvedTarget } from "@/lib/agent/types";

export async function runUserManagedLane(
  target: ResolvedTarget, request: AgentChatRequest, systemPrompt: string, signal?: AbortSignal,
): Promise<AgentChatResponse> {
  const reply = await runUserManagedChat({
    target, signal,
    messages: [{ role: "system", content: systemPrompt }, ...request.messages, { role: "user", content: request.input }],
    maxTokens: resolveSuggestedMaxTokens({ target, input: request.input, enableTools: false, providerProfile: request.providerProfile, thinkingMode: request.thinkingMode }),
  });
  if (!reply.content.trim()) {
    const detail = reply.finishReason === "length"
      ? "The output budget was reached before a visible answer was produced."
      : "The service returned no visible answer.";
    throw new Error(detail);
  }
  return {
    targetLabel: target.label, providerLabel: target.providerLabel, execution: target.execution,
    resolvedBaseUrl: target.resolvedBaseUrl, resolvedModel: reply.actualModel || "unknown",
    providerProfile: request.providerProfile, thinkingMode: request.thinkingMode,
    toolRuns: [], usage: reply.usage, content: reply.content,
    warning: reply.finishReason === "length" ? "The output budget truncated this answer." : undefined,
  };
}
