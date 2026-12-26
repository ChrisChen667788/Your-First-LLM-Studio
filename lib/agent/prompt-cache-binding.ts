import { createHash } from "node:crypto";
import type {
  AgentMessage,
  AgentProviderProfile,
  AgentThinkingMode,
  ResolvedTarget,
} from "./types";

export type PromptCacheRequestBinding = {
  accountScopeDigest: string;
  promptPrefixDigest: string;
};

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

function digest(value: unknown) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function normalizedEndpoint(target: ResolvedTarget): string | null {
  let url: URL;
  try {
    url = new URL(target.resolvedBaseUrl);
  } catch {
    return null;
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/u, "")}`;
}

export function buildPromptCacheRequestBinding(input: {
  target: ResolvedTarget;
  systemPrompt: string;
  messages: AgentMessage[];
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  contextWindow: number;
  toolsEnabled: boolean;
  retrievalEnabled: boolean;
}): PromptCacheRequestBinding | null {
  const endpoint = normalizedEndpoint(input.target);
  if (!endpoint) return null;
  const accountScopeDigest = digest({
    targetId: input.target.id,
    transport: input.target.transport,
    endpoint,
    credentialDigest: digest(input.target.resolvedApiKey || ""),
  });
  const promptPrefixDigest = digest({
    accountScopeDigest,
    targetId: input.target.id,
    resolvedModel: input.target.resolvedModel,
    transport: input.target.transport,
    systemPrompt: input.systemPrompt,
    messages: input.messages,
    providerProfile: input.providerProfile,
    thinkingMode: input.thinkingMode,
    contextWindow: input.contextWindow,
    toolsEnabled: input.toolsEnabled,
    retrievalEnabled: input.retrievalEnabled,
  });
  return { accountScopeDigest, promptPrefixDigest };
}
