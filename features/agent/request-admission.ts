import type { AgentDecodeProfile, ResolvedTarget } from "@/lib/agent/types";
import { readProviderModelContract } from "@/lib/agent/provider-model-lifecycle";
import { prepareAgentReplay } from "./replay-validation";

export const AGENT_REQUEST_LIMITS = {
  inputCharacters: 32_768,
  systemPromptCharacters: 65_536,
  messageCount: 100,
  historyCharacters: 160_000,
  interactiveOutputTokens: 4_096,
  longDecodeOutputTokens: 16_384,
  interactiveRemoteTimeoutMs: 45_000,
  longDecodeRemoteTimeoutMs: 180_000,
} as const;

export type AgentInputModality = "text" | "image" | "audio" | "video";

export class AgentRequestShapeError extends Error {
  constructor(message: string, public readonly status: 400 | 413 | 422 = 400) {
    super(message);
  }
}

export function decideAgentRequestAdmission(input: {
  target: ResolvedTarget;
  modalities?: AgentInputModality[];
  maxOutputTokens?: number;
  decodeProfile?: AgentDecodeProfile;
}) {
  const decodeProfile = input.decodeProfile || "interactive";
  const tokenLimit = decodeProfile === "long"
    ? AGENT_REQUEST_LIMITS.longDecodeOutputTokens
    : AGENT_REQUEST_LIMITS.interactiveOutputTokens;
  const modalities = input.modalities || ["text"];
  const contract = readProviderModelContract(input.target.id, input.target.resolvedModel);
  const reasons: string[] = [];

  if (decodeProfile !== "interactive" && decodeProfile !== "long") reasons.push("Unknown decode profile.");
  if (!modalities.length || modalities.some((modality) => !["text", "image", "audio", "video"].includes(modality))) {
    reasons.push("The requested input modality set is invalid.");
  }
  for (const modality of modalities) {
    if (modality !== "text") reasons.push(`${modality} input is not implemented by the current Agent request adapter.`);
    else if (contract.vendorCapabilities.text !== true) reasons.push("The configured model contract does not confirm text input.");
  }
  if (input.maxOutputTokens !== undefined && (!Number.isSafeInteger(input.maxOutputTokens) || input.maxOutputTokens < 1 || input.maxOutputTokens > tokenLimit)) {
    reasons.push(`maxOutputTokens must be an integer between 1 and ${tokenLimit} for the ${decodeProfile} decode profile.`);
  }

  return {
    ok: reasons.length === 0,
    schemaVersion: "agent.request-decision.v1" as const,
    targetId: input.target.id,
    model: input.target.resolvedModel,
    transport: input.target.transport,
    modalities,
    decodeProfile,
    outputTokenLimit: tokenLimit,
    timeoutMs: input.target.execution === "local"
      ? 300_000
      : decodeProfile === "long"
        ? AGENT_REQUEST_LIMITS.longDecodeRemoteTimeoutMs
        : AGENT_REQUEST_LIMITS.interactiveRemoteTimeoutMs,
    contract: {
      status: contract.status,
      reviewedAt: contract.reviewedAt,
      sourceUrl: contract.sourceUrl,
      capabilities: contract.vendorCapabilities,
    },
    reasons,
  };
}

export function validateAgentTextRequest(input: {
  input: string;
  systemPrompt?: string;
  messages: unknown;
  body?: Record<string, unknown>;
}) {
  if (input.input.length > AGENT_REQUEST_LIMITS.inputCharacters) {
    throw new AgentRequestShapeError(`Agent input exceeds ${AGENT_REQUEST_LIMITS.inputCharacters} characters.`, 413);
  }
  if ((input.systemPrompt?.length || 0) > AGENT_REQUEST_LIMITS.systemPromptCharacters) {
    throw new AgentRequestShapeError(`Agent system prompt exceeds ${AGENT_REQUEST_LIMITS.systemPromptCharacters} characters.`, 413);
  }
  for (const field of ["image", "images", "audio", "video", "media", "inputMedia"] as const) {
    if (input.body?.[field] !== undefined) throw new AgentRequestShapeError(`${field} input is not supported by the current Agent adapter.`, 422);
  }
  const requestedModalities = input.body?.modalities;
  if (requestedModalities !== undefined &&
      (!Array.isArray(requestedModalities) || requestedModalities.length !== 1 || requestedModalities[0] !== "text")) {
    throw new AgentRequestShapeError("The current Agent adapter admits text input only.", 422);
  }
  if (!Array.isArray(input.messages)) throw new AgentRequestShapeError("messages must be a history array.");
  if (input.messages.length > AGENT_REQUEST_LIMITS.messageCount) {
    throw new AgentRequestShapeError(`Agent history exceeds ${AGENT_REQUEST_LIMITS.messageCount} messages.`, 413);
  }
  const includesProtocolReplay = input.messages.some(message =>
    message && typeof message === "object" && (
      message.role === "tool" || "tool_calls" in message || "tool_call_id" in message ||
      (Array.isArray(message.content) && message.content.some((block: { type?: string } | null) =>
        ["tool_use", "tool_result", "thinking", "redacted_thinking"].includes(block?.type ?? "")))
    ));
  if (includesProtocolReplay) {
    try {
      prepareAgentReplay(input.messages);
    } catch (error) {
      throw new AgentRequestShapeError(error instanceof Error ? error.message : "Malformed Agent replay.");
    }
    throw new AgentRequestShapeError("Agent history supports only user and assistant text messages.", 422);
  }
  let historyCharacters = 0;
  for (const value of input.messages) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new AgentRequestShapeError("Agent history messages must be objects.");
    const message = value as Record<string, unknown>;
    if (message.role !== "user" && message.role !== "assistant") throw new AgentRequestShapeError("Agent history supports only user and assistant text messages.", 422);
    if (typeof message.content !== "string") throw new AgentRequestShapeError("Image, audio, video and structured media blocks are not supported by the current Agent adapter.", 422);
    if (Object.keys(message).some((key) => key !== "role" && key !== "content")) throw new AgentRequestShapeError("Agent history contains an unsupported modality or protocol field.", 422);
    historyCharacters += message.content.length;
  }
  if (historyCharacters > AGENT_REQUEST_LIMITS.historyCharacters) {
    throw new AgentRequestShapeError(`Agent history exceeds ${AGENT_REQUEST_LIMITS.historyCharacters} text characters.`, 413);
  }
}
