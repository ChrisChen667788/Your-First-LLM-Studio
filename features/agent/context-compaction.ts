import type { AgentContextCompactionReceipt, AgentMessage, AgentProviderProfile, AgentReplayBinding, AgentThinkingMode, ResolvedTarget } from "@/lib/agent/types";
import { buildPromptCacheRequestBinding } from "@/lib/agent/prompt-cache-binding";
import { prepareAgentReplay } from "./replay-validation";

function estimatedTokens(messages: AgentMessage[]) {
  return messages.reduce((total, message) => total + Math.ceil(JSON.stringify(message).length / 4) + 8, 0);
}

export async function compactAgentContext(input: {
  messages: AgentMessage[];
  currentInput: string;
  contextWindow: number;
}) {
  // Yield once so large replay scans do not monopolize the request setup turn.
  await new Promise<void>((resolve) => setImmediate(resolve));
  const before = [...input.messages, { role: "user" as const, content: input.currentInput }];
  const retainedWithInput = prepareAgentReplay(before, {
    tokenBudget: Math.max(1024, Math.min(input.contextWindow, 32768)),
  });
  const last = retainedWithInput.at(-1);
  if (!last || last.role !== "user" || last.content !== input.currentInput) {
    throw new Error("Replay compaction could not preserve the current user input.");
  }
  const messages = retainedWithInput.slice(0, -1);
  const beforeTokens = estimatedTokens(before);
  const retainedTokens = estimatedTokens(retainedWithInput);
  const droppedMessages = Math.max(0, input.messages.length - messages.length);
  return {
    messages,
    receipt: {
      status: droppedMessages ? "compacted" as const : "not-needed" as const,
      strategy: "atomic-prefix-trim" as const,
      inputMessages: before.length,
      retainedMessages: retainedWithInput.length,
      droppedMessages,
      estimatedInputTokens: beforeTokens,
      estimatedRetainedTokens: retainedTokens,
      providerBilledTokens: 0 as const,
      generatedAt: new Date().toISOString(),
    } satisfies AgentContextCompactionReceipt,
  };
}

export function buildAgentReplayBinding(input: {
  target: ResolvedTarget;
  systemPrompt: string;
  messages: AgentMessage[];
  currentInput: string;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  contextWindow: number;
  toolsEnabled: boolean;
  retrievalEnabled: boolean;
}): AgentReplayBinding | null {
  const binding = buildPromptCacheRequestBinding({
    target: input.target,
    systemPrompt: input.systemPrompt,
    messages: [...input.messages, { role: "user", content: input.currentInput }],
    providerProfile: input.providerProfile,
    thinkingMode: input.thinkingMode,
    contextWindow: input.contextWindow,
    toolsEnabled: input.toolsEnabled,
    retrievalEnabled: input.retrievalEnabled,
  });
  return binding ? {
    targetId: input.target.id,
    resolvedModel: input.target.resolvedModel,
    ...binding,
  } : null;
}
