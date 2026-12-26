import path from "path";
import {
  readJsonFileDurably,
  updateJsonFileDurably,
} from "@/features/persistence/durable-json-file";
import type { AgentCacheMode, AgentProviderProfile, AgentThinkingMode, AgentUsage } from "@/lib/agent/types";
import { getObservabilityPaths } from "@/lib/agent/log-store";

type PromptCacheEntry = {
  id: string;
  createdAt: string;
  targetId: string;
  resolvedModel: string;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  contextWindow: number;
  retrievalEnabled: boolean;
  accountScopeDigest: string;
  promptPrefixDigest: string;
  input: string;
  normalizedInput: string;
  content: string;
  usage?: AgentUsage;
};

const CACHE_FILE = path.join(getObservabilityPaths().dataDir, "prompt-cache.json");
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 400;

function readCache(): PromptCacheEntry[] {
  return readJsonFileDurably(CACHE_FILE, () => [], Array.isArray);
}

function normalizeInput(input: string) {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value: string) {
  return new Set(
    normalizeInput(value)
      .split(" ")
      .map((token) => token.trim())
      .filter((token) => token.length >= 2)
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) {
    if (b.has(token)) overlap += 1;
  }
  return overlap / Math.max(a.size + b.size - overlap, 1);
}

function filterCurrentEntries(entries: PromptCacheEntry[]) {
  const now = Date.now();
  return entries.filter((entry) => {
    const createdAt = new Date(entry.createdAt).getTime();
    return (
      typeof entry.accountScopeDigest === "string" &&
      /^[a-f0-9]{64}$/u.test(entry.accountScopeDigest) &&
      typeof entry.promptPrefixDigest === "string" &&
      /^[a-f0-9]{64}$/u.test(entry.promptPrefixDigest) &&
      Number.isFinite(createdAt) &&
      now - createdAt <= CACHE_TTL_MS
    );
  });
}

function currentEntries() {
  return filterCurrentEntries(readCache());
}

type CacheLookupOptions = {
  targetId: string;
  resolvedModel: string;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  contextWindow: number;
  retrievalEnabled: boolean;
  accountScopeDigest?: string;
  promptPrefixDigest?: string;
  input: string;
};

export function lookupPromptCache(options: CacheLookupOptions) {
  const accountScopeDigest = options.accountScopeDigest;
  const promptPrefixDigest = options.promptPrefixDigest;
  if (!isDigest(accountScopeDigest) || !isDigest(promptPrefixDigest)) return null;
  const normalizedInput = normalizeInput(options.input);
  if (!normalizedInput) return null;

  const candidates = currentEntries().filter((entry) => {
    return (
      entry.targetId === options.targetId &&
      entry.resolvedModel === options.resolvedModel &&
      entry.accountScopeDigest === accountScopeDigest &&
      entry.promptPrefixDigest === promptPrefixDigest &&
      entry.providerProfile === options.providerProfile &&
      entry.thinkingMode === options.thinkingMode &&
      entry.contextWindow === options.contextWindow &&
      entry.retrievalEnabled === options.retrievalEnabled
    );
  });

  const exact = candidates.find((entry) => entry.normalizedInput === normalizedInput);
  if (exact) {
    return { mode: "exact" as AgentCacheMode, entry: exact };
  }

  const queryTokens = tokenize(options.input);
  let best: PromptCacheEntry | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const score = jaccardSimilarity(queryTokens, tokenize(candidate.input));
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  if (best && bestScore >= 0.88) {
    return { mode: "semantic" as AgentCacheMode, entry: best, score: Number(bestScore.toFixed(3)) };
  }

  return null;
}

type CacheWriteOptions = CacheLookupOptions & {
  content: string;
  usage?: AgentUsage;
};

export function savePromptCache(options: CacheWriteOptions) {
  const accountScopeDigest = options.accountScopeDigest;
  const promptPrefixDigest = options.promptPrefixDigest;
  if (!isDigest(accountScopeDigest) || !isDigest(promptPrefixDigest)) return;
  const normalizedInput = normalizeInput(options.input);
  if (!normalizedInput || !options.content.trim()) return;

  const nextEntry: PromptCacheEntry = {
    id: `${options.targetId}:${Date.now()}`,
    createdAt: new Date().toISOString(),
    targetId: options.targetId,
    resolvedModel: options.resolvedModel,
    providerProfile: options.providerProfile,
    thinkingMode: options.thinkingMode,
    contextWindow: options.contextWindow,
    retrievalEnabled: options.retrievalEnabled,
    accountScopeDigest,
    promptPrefixDigest,
    input: options.input,
    normalizedInput,
    content: options.content,
    usage: options.usage
  };

  updateJsonFileDurably(CACHE_FILE, () => [], (entries) => {
    const existing = filterCurrentEntries(entries).filter((entry) => !(
      entry.targetId === nextEntry.targetId &&
      entry.resolvedModel === nextEntry.resolvedModel &&
      entry.accountScopeDigest === nextEntry.accountScopeDigest &&
      entry.promptPrefixDigest === nextEntry.promptPrefixDigest &&
      entry.providerProfile === nextEntry.providerProfile &&
      entry.thinkingMode === nextEntry.thinkingMode &&
      entry.contextWindow === nextEntry.contextWindow &&
      entry.retrievalEnabled === nextEntry.retrievalEnabled &&
      entry.normalizedInput === nextEntry.normalizedInput
    ));
    return [nextEntry, ...existing].slice(0, MAX_CACHE_ENTRIES);
  }, Array.isArray);
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
}
