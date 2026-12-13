import type { AgentNativeUsage, AgentUsage } from "@/lib/agent/types";

const OPENAI_FIELDS = ["prompt_tokens", "completion_tokens", "total_tokens",
  "prompt_tokens_details.cached_tokens", "prompt_tokens_details.cache_write_tokens",
  "prompt_cache_hit_tokens", "prompt_cache_miss_tokens"] as const;
const RESPONSES_FIELDS = ["input_tokens", "output_tokens", "total_tokens", "input_tokens_details.cached_tokens"] as const;
const ANTHROPIC_FIELDS = ["input_tokens", "output_tokens", "cache_read_input_tokens",
  "cache_creation_input_tokens", "cache_creation.ephemeral_5m_input_tokens",
  "cache_creation.ephemeral_1h_input_tokens"] as const;

function tokenCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function normalizeAgentUsage(
  input: unknown,
  format: AgentNativeUsage["format"] = "openai-compatible",
  previous?: AgentUsage,
): AgentUsage | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return previous;
  const fields: AgentNativeUsage["fields"] = {};
  for (const key of format === "anthropic" ? ANTHROPIC_FIELDS : format === "openai-responses" ? RESPONSES_FIELDS : OPENAI_FIELDS) {
    const value = key.split(".").reduce<unknown>((current, part) =>
      current && typeof current === "object" ? (current as Record<string, unknown>)[part] : undefined, input);
    if (tokenCount(value)) fields[key] = value;
  }
  if (!Object.keys(fields).length) return previous;
  // Streaming usage is cumulative: overlay snapshots; never sum stream events.
  const prior = previous?.nativeUsage?.[0];
  const merged = { ...(prior?.format === format ? prior.fields : {}), ...fields };
  const cachedInputTokens = format === "anthropic"
    ? merged.cache_read_input_tokens
    : format === "openai-responses"
      ? merged["input_tokens_details.cached_tokens"]
      : merged["prompt_tokens_details.cached_tokens"] ?? merged.prompt_cache_hit_tokens;
  const cacheCreationInputTokens = format === "anthropic"
    ? merged.cache_creation_input_tokens : merged["prompt_tokens_details.cache_write_tokens"];
  // Compatibility totals sum reported counts only; the native receipt retains missing fields.
  const promptTokens = format === "anthropic"
    ? (merged.input_tokens ?? 0) + (cachedInputTokens ?? 0) + (cacheCreationInputTokens ?? 0)
    : format === "openai-responses" ? (merged.input_tokens ?? 0) : merged.prompt_tokens ?? 0;
  const completionTokens = (format === "anthropic" || format === "openai-responses" ? merged.output_tokens : merged.completion_tokens) ?? 0;
  return {
    promptTokens, completionTokens,
    totalTokens: merged.total_tokens ?? promptTokens + completionTokens,
    ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(cacheCreationInputTokens !== undefined ? { cacheCreationInputTokens } : {}),
    nativeUsage: [{ format, fields: merged }],
  };
}

export function addAgentUsage(previous: AgentUsage | undefined, next: AgentUsage | undefined): AgentUsage | undefined {
  if (!next) return previous;
  if (!previous) return next;
  return {
    promptTokens: previous.promptTokens + next.promptTokens,
    completionTokens: previous.completionTokens + next.completionTokens,
    totalTokens: previous.totalTokens + next.totalTokens,
    ...(previous.cachedInputTokens !== undefined || next.cachedInputTokens !== undefined
      ? { cachedInputTokens: (previous.cachedInputTokens ?? 0) + (next.cachedInputTokens ?? 0) } : {}),
    ...(previous.cacheCreationInputTokens !== undefined || next.cacheCreationInputTokens !== undefined
      ? { cacheCreationInputTokens: (previous.cacheCreationInputTokens ?? 0) + (next.cacheCreationInputTokens ?? 0) } : {}),
    ...(previous.serverToolUse || next.serverToolUse ? { serverToolUse: {
      search: (previous.serverToolUse?.search || 0) + (next.serverToolUse?.search || 0),
      fetch: (previous.serverToolUse?.fetch || 0) + (next.serverToolUse?.fetch || 0),
      imageSearch: (previous.serverToolUse?.imageSearch || 0) + (next.serverToolUse?.imageSearch || 0),
    } } : {}),
    nativeUsage: [...(previous.nativeUsage || []), ...(next.nativeUsage || [])],
  };
}
