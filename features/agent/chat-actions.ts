import type { AgentTurn } from "@/features/agent/session-model";
import type {
  AgentCacheMode,
  AgentChatResponse,
  AgentGroundedVerification,
  AgentMessage,
  AgentProviderProfile,
  AgentRetrievalSummary,
  AgentThinkingMode,
  AgentToolDecisionResponse,
  AgentToolRun,
  AgentUsage,
  AgentTarget,
} from "@/lib/agent/types";

export type AgentStreamEvent =
  | {
      type: "meta";
      targetId: string;
      targetLabel: string;
      providerLabel: string;
      resolvedModel: string;
      resolvedBaseUrl: string;
      execution: "local" | "remote";
      providerProfile?: AgentProviderProfile;
      thinkingMode?: AgentThinkingMode;
      thinkingFallbackToStandard?: boolean;
      localFallbackUsed?: boolean;
      localFallbackTargetId?: string;
      localFallbackTargetLabel?: string;
      localFallbackReason?: string;
      cacheHit?: boolean;
      cacheMode?: AgentCacheMode;
      plannerSteps?: string[];
      memorySummary?: string;
      retrieval?: AgentRetrievalSummary;
      verification?: AgentGroundedVerification;
    }
  | { type: "delta"; delta: string }
  | {
      type: "done";
      content: string;
      toolRuns?: AgentToolRun[];
      providerProfile?: AgentProviderProfile;
      thinkingMode?: AgentThinkingMode;
      thinkingFallbackToStandard?: boolean;
      localFallbackUsed?: boolean;
      localFallbackTargetId?: string;
      localFallbackTargetLabel?: string;
      localFallbackReason?: string;
      cacheHit?: boolean;
      cacheMode?: AgentCacheMode;
      plannerSteps?: string[];
      memorySummary?: string;
      retrieval?: AgentRetrievalSummary;
      verification?: AgentGroundedVerification;
      usage?: AgentUsage;
      warning?: string;
    }
  | { type: "error"; error: string }
  | { type: "cancelled" };

export type AgentChatRequestInput = {
  targetId: string;
  input: string;
  messages: AgentMessage[];
  systemPrompt: string;
  enableTools: boolean;
  enableRetrieval: boolean;
  enableHostedSearch?: boolean;
  contextWindow: number;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
};

export function createPendingAgentTurn(input: {
  id: string;
  target: AgentTarget;
  prompt: string;
  displayPrompt?: string;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  replaySource?: AgentTurn["replaySource"];
}): AgentTurn {
  return {
    id: input.id,
    completion: "pending",
    targetId: input.target.id,
    prompt: input.prompt,
    displayPrompt: input.displayPrompt || input.prompt,
    response: "",
    providerLabel: input.target.providerLabel,
    targetLabel: input.target.label,
    resolvedModel: input.target.modelDefault,
    resolvedBaseUrl: input.target.baseUrlDefault,
    providerProfile:
      input.target.execution === "remote" ? input.providerProfile : undefined,
    thinkingMode:
      input.target.execution === "remote" ? input.thinkingMode : undefined,
    thinkingFallbackToStandard: false,
    localFallbackUsed: false,
    cacheHit: false,
    toolRuns: [],
    replaySource: input.replaySource,
  };
}

export function applyAgentStreamEvent(
  turn: AgentTurn,
  event: AgentStreamEvent,
  noAssistantContent: string,
): AgentTurn {
  if (turn.completion && turn.completion !== "pending") return turn;
  if (event.type === "cancelled" || event.type === "error") {
    return { ...turn, completion: event.type === "cancelled" ? "cancelled" : "interrupted" };
  }
  if (event.type === "delta") {
    return { ...turn, response: `${turn.response}${event.delta}` };
  }
  if (event.type === "meta") {
    return {
      ...turn,
      providerLabel: event.providerLabel,
      targetLabel: event.targetLabel,
      resolvedModel: event.resolvedModel,
      resolvedBaseUrl: event.resolvedBaseUrl,
      providerProfile: event.providerProfile,
      thinkingMode: event.thinkingMode,
      thinkingFallbackToStandard: event.thinkingFallbackToStandard,
      localFallbackUsed: event.localFallbackUsed,
      localFallbackTargetId: event.localFallbackTargetId,
      localFallbackTargetLabel: event.localFallbackTargetLabel,
      localFallbackReason: event.localFallbackReason,
      cacheHit: event.cacheHit,
      cacheMode: event.cacheMode,
      plannerSteps: event.plannerSteps,
      memorySummary: event.memorySummary,
      retrieval: event.retrieval,
      verification: event.verification,
    };
  }
  if (event.type === "done") {
    return {
      ...turn,
      completion: "complete",
      response: event.content || turn.response || event.warning || noAssistantContent,
      toolRuns: event.toolRuns || [],
      providerProfile: event.providerProfile || turn.providerProfile,
      thinkingMode: event.thinkingMode || turn.thinkingMode,
      thinkingFallbackToStandard:
        event.thinkingFallbackToStandard ?? turn.thinkingFallbackToStandard,
      localFallbackUsed: event.localFallbackUsed ?? turn.localFallbackUsed,
      localFallbackTargetId:
        event.localFallbackTargetId || turn.localFallbackTargetId,
      localFallbackTargetLabel:
        event.localFallbackTargetLabel || turn.localFallbackTargetLabel,
      localFallbackReason: event.localFallbackReason || turn.localFallbackReason,
      cacheHit: event.cacheHit ?? turn.cacheHit,
      cacheMode: event.cacheMode || turn.cacheMode,
      plannerSteps: event.plannerSteps || turn.plannerSteps,
      memorySummary: event.memorySummary || turn.memorySummary,
      retrieval: event.retrieval || turn.retrieval,
      verification: event.verification || turn.verification,
      usage: event.usage || turn.usage,
      warning: event.warning,
    };
  }
  return turn;
}

export async function streamAgentPrompt(input: {
  request: AgentChatRequestInput;
  requestFailed: string;
  onEvent: (event: AgentStreamEvent) => void;
  signal?: AbortSignal;
}) {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const cancelReader = () => { void reader?.cancel().catch(() => undefined); };
  try {
    input.signal?.throwIfAborted();
    const response = await fetch("/api/agent/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input.request),
      signal: input.signal,
    });
    if (!response.ok) {
      const data = (await response.json()) as { error?: string };
      throw new Error(data.error || input.requestFailed);
    }
    reader = response.body?.getReader();
    if (!reader) throw new Error(input.requestFailed);
    input.signal?.addEventListener("abort", cancelReader, { once: true });
    const decoder = new TextDecoder();
    let buffer = "";
    const consume = (line: string) => {
      input.signal?.throwIfAborted();
      const event = JSON.parse(line) as AgentStreamEvent;
      if (event.type === "error") throw new Error(event.error || input.requestFailed);
      if (event.type === "cancelled") throw new DOMException("Stream cancelled.", "AbortError");
      input.onEvent(event);
      return event.type === "done";
    };
    while (true) {
      input.signal?.throwIfAborted();
      const { done, value } = await reader.read();
      input.signal?.throwIfAborted();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let lineBreak = buffer.indexOf("\n");
      while (lineBreak !== -1) {
        const line = buffer.slice(0, lineBreak).trim();
        buffer = buffer.slice(lineBreak + 1);
        if (line && consume(line)) return;
        lineBreak = buffer.indexOf("\n");
      }
      if (done) break;
    }
    if (buffer.trim() && consume(buffer.trim())) return;
    throw new Error("Agent stream ended without a completion event.");
  } catch (error) {
    const cancelled = input.signal?.aborted || (error instanceof Error && error.name === "AbortError");
    input.onEvent(cancelled ? { type: "cancelled" } : { type: "error", error: error instanceof Error ? error.message : input.requestFailed });
    throw error;
  } finally {
    input.signal?.removeEventListener("abort", cancelReader);
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}

export async function runAgentResumeRequest(
  request: AgentChatRequestInput,
  requestFailed: string,
  signal?: AbortSignal,
) {
  const response = await fetch("/api/agent/chat", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const data = (await response.json()) as AgentChatResponse & { error?: string };
  if (!response.ok) throw new Error(data.error || requestFailed);
  return data;
}

export async function submitAgentToolDecision(input: {
  signal?: AbortSignal;
  targetId: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  confirmationToken: string;
  action: "approve" | "reject" | "status";
  requestFailed: string;
}) {
  const response = await fetch("/api/agent/tool/decision", {
    signal: input.signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetId: input.targetId,
      toolName: input.toolName,
      input: input.toolInput,
      confirmationToken: input.confirmationToken,
      action: input.action,
    }),
  });
  const data = (await response.json()) as AgentToolDecisionResponse & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || input.requestFailed);
  return data;
}
