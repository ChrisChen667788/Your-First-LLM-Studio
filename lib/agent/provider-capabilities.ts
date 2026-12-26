import { createHash } from "node:crypto";
import { messagesEndpoint, messagesVersion } from "./anthropic-wire";
import { requiresAccountCatalog } from "./provider-request-policy";
import type { AgentThinkingMode, ResolvedTarget } from "@/lib/agent/types";
import { assertProviderModelDispatch, effectiveModelCapabilities, readProviderModelContract, type ProviderModelContract } from "./provider-model-lifecycle";

export const PROVIDER_CAPABILITY_SCHEMA_VERSION =
  "providers.capability-route.v1" as const;

export type ProviderCapabilityRoute = {
  schemaVersion: typeof PROVIDER_CAPABILITY_SCHEMA_VERSION;
  target: ResolvedTarget;
  fallbackTargets: ResolvedTarget[];
  advertisedModels: string[];
  probed: boolean;
  sourceUrl?: string;
  deprecatedModels?: string[];
  modelContract?: ProviderModelContract;
  dispatchAllowed?: boolean;
  migrationCandidates?: string[];
  capabilities?: {
    text: boolean;
    vision: boolean | "probe-required";
    tools: boolean | "probe-required";
    structuredOutput: boolean | "probe-required";
    thinking: boolean | "probe-required";
  };
  warning?: string;
};

type CachedModels = {
  expiresAt: number;
  models: string[];
};

const modelCache = new Map<string, CachedModels>();
const CAPABILITY_CACHE_TTL_MS = 5 * 60_000;

type ProviderDiscoveryPolicy = {
  candidates: string[];
  deprecatedModels: string[];
  sourceUrl: string;
  capabilities: NonNullable<ProviderCapabilityRoute["capabilities"]>;
};

const PROVIDER_DISCOVERY_POLICIES: Record<string, ProviderDiscoveryPolicy> = {
  "openai-codex": {
    candidates: ["gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna"],
    deprecatedModels: ["gpt-5.3-codex", "gpt-5.2-codex"],
    sourceUrl: "https://developers.openai.com/api/docs/models",
    capabilities: { text: true, vision: true, tools: true, structuredOutput: true, thinking: true },
  },
  "openai-gpt54": {
    candidates: ["gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna"],
    deprecatedModels: ["gpt-5.5", "gpt-5.4"],
    sourceUrl: "https://developers.openai.com/api/docs/models",
    capabilities: { text: true, vision: true, tools: true, structuredOutput: true, thinking: true },
  },
  "anthropic-claude": {
    candidates: ["claude-fable-5", "claude-opus-5", "claude-sonnet-5"],
    deprecatedModels: ["claude-opus-4-1-20250805", "claude-opus-4-20250514"],
    sourceUrl: "https://platform.claude.com/docs/en/models/overview",
    capabilities: { text: true, vision: true, tools: true, structuredOutput: "probe-required", thinking: true },
  },
  "deepseek-api": {
    candidates: ["deepseek-v4-pro", "deepseek-flash", "deepseek-v4-flash"],
    deprecatedModels: ["deepseek-chat", "deepseek-reasoner"],
    sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing",
    capabilities: { text: true, vision: false, tools: true, structuredOutput: true, thinking: true },
  },
  "minimax-m3": {
    candidates: ["MiniMax-M2.7", "MiniMax-M2.7-highspeed", "MiniMax-M3"],
    deprecatedModels: [],
    sourceUrl: "https://platform.minimax.io/docs/guides/models-intro",
    capabilities: { text: true, vision: "probe-required", tools: "probe-required", structuredOutput: "probe-required", thinking: true },
  },
  "kimi-api": {
    candidates: ["kimi-k2.6", "kimi-k3", "kimi-k2.7-code"],
    deprecatedModels: ["kimi-k2.5", "kimi-latest", "kimi-k2", "moonshot-v1-auto", "moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"],
    sourceUrl: "https://platform.kimi.com/docs/models",
    capabilities: { text: true, vision: true, tools: true, structuredOutput: "probe-required", thinking: true },
  },
  "glm-api": {
    candidates: ["glm-5.2", "glm-5.1", "glm-5"],
    deprecatedModels: [],
    sourceUrl: "https://docs.bigmodel.cn/cn/guide/models/text/glm-5.2",
    capabilities: { text: true, vision: false, tools: true, structuredOutput: true, thinking: true },
  },
  "qwen-api": {
    candidates: ["qwen3-max", "qwen3-coder-plus", "qwen3-max-preview"],
    deprecatedModels: [],
    sourceUrl: "https://help.aliyun.com/zh/model-studio/getting-started/models",
    capabilities: { text: true, vision: "probe-required", tools: true, structuredOutput: true, thinking: true },
  },
};

function uniqueModels(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

async function probeAdvertisedModels(
  target: ResolvedTarget,
  fetchImpl: typeof fetch,
  freshProbe = false,
) {
  const version = target.transport === "anthropic" ? messagesVersion(target.resolvedBaseUrl) : null;
  const cacheKey = createHash("sha256").update(JSON.stringify([target.id, target.resolvedBaseUrl.replace(/\/$/u, ""), target.transport, version, target.resolvedApiKey || ""])).digest("hex");
  const cached = modelCache.get(cacheKey);
  if (!freshProbe && cached && cached.expiresAt > Date.now()) {
    return [...cached.models];
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetchImpl(version ? messagesEndpoint(target.resolvedBaseUrl, "models") : `${target.resolvedBaseUrl.replace(/\/$/u, "")}/models`, {
      headers: target.resolvedApiKey
        ? target.transport === "anthropic"
          ? { "x-api-key": target.resolvedApiKey, "anthropic-version": version! }
          : { Authorization: `Bearer ${target.resolvedApiKey}` }
        : undefined,
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`model catalog returned ${response.status}`);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("model catalog has no body");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1_048_576) { await reader.cancel(); throw new Error("model catalog exceeds the size limit"); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      data?: Array<{ id?: unknown }>;
      has_more?: unknown;
    };
    if (!payload || !Array.isArray(payload.data) || payload.data.length > 5000 || payload.data.some((entry) => !entry || typeof entry.id !== "string" || !entry.id.trim() || entry.id.length > 256)) throw new Error("invalid model catalog");
    if (payload.has_more === true) throw new Error("partial model catalog cannot prove account model absence");
    const models = uniqueModels(
      (payload.data || []).map((entry) =>
        typeof entry.id === "string" ? entry.id : "",
      ),
    );
    if (modelCache.size >= 128) modelCache.delete(modelCache.keys().next().value!);
    modelCache.set(cacheKey, {
      expiresAt: Date.now() + CAPABILITY_CACHE_TTL_MS,
      models,
    });
    return [...models];
  } finally {
    clearTimeout(timer);
  }
}

export function clearProviderCapabilityCache() {
  modelCache.clear();
}

export function readProviderDiscoveryPolicy(targetId: string) {
  return PROVIDER_DISCOVERY_POLICIES[targetId] || null;
}

export async function resolveProviderCapabilityRoute(input: {
  target: ResolvedTarget;
  thinkingMode: AgentThinkingMode;
  required?: { tools?: boolean; thinking?: boolean; vision?: boolean };
  candidateModels?: string[];
  fetchImpl?: typeof fetch;
  freshProbe?: boolean;
}): Promise<ProviderCapabilityRoute> {
  const { target } = input;
  const policy = PROVIDER_DISCOVERY_POLICIES[target.id];
  if (target.execution !== "remote" || !policy) {
    return {
      schemaVersion: PROVIDER_CAPABILITY_SCHEMA_VERSION,
      target,
      fallbackTargets: [],
      advertisedModels: [],
      probed: false,
    };
  }

  const candidates = uniqueModels([
    target.resolvedModel,
    ...(input.candidateModels || []),
  ]);
  const compatible = (model: string) => {
    try { assertProviderModelDispatch({ ...target, resolvedModel: model }, input.required); return true; } catch { return false; }
  };
  const modelContract = readProviderModelContract(target.id, target.resolvedModel);
  const restricted = requiresAccountCatalog(target.id, target.resolvedModel);
  const restrictedMessage = "Kimi K2 access is account-restricted; verify this exact model in the account catalog. No automatic migration.";
  const base = {
    schemaVersion: PROVIDER_CAPABILITY_SCHEMA_VERSION,
    sourceUrl: policy.sourceUrl,
    deprecatedModels: policy.deprecatedModels,
    capabilities: effectiveModelCapabilities(modelContract),
    modelContract,
    dispatchAllowed: compatible(target.resolvedModel),
    migrationCandidates: policy.candidates.filter(compatible),
  };
  if (!target.resolvedApiKey || /\.example(?:\/|$)/u.test(target.resolvedBaseUrl)) {
    return {
      ...base,
      target,
      fallbackTargets: [],
      advertisedModels: [],
      probed: false,
      dispatchAllowed: base.dispatchAllowed && !restricted,
      warning: restricted ? restrictedMessage : `${target.label} model discovery is unavailable until its endpoint and API key are configured.`,
    };
  }
  try {
    const advertisedModels = await probeAdvertisedModels(
      target,
      input.fetchImpl || fetch,
      restricted || input.freshProbe,
    );
    const available = candidates.filter((model) =>
      advertisedModels.includes(model) && compatible(model),
    );
    const selectedModel = target.resolvedModel;
    const fallbackModels = available.filter((model) => model !== selectedModel);
    const selectedTarget = { ...target, resolvedModel: selectedModel };
    return {
      ...base,
      target: selectedTarget,
      fallbackTargets: fallbackModels.map((resolvedModel) => ({
        ...target,
        resolvedModel,
      })),
      advertisedModels,
      probed: true,
      dispatchAllowed: base.dispatchAllowed && advertisedModels.includes(selectedModel),
      migrationCandidates: policy.candidates.filter((model) => advertisedModels.includes(model) && compatible(model)),
      warning:
        !base.dispatchAllowed || !advertisedModels.includes(selectedModel)
          ? `${selectedModel} is retired, incompatible, or absent from this account catalog. Explicit model configuration is required; discovery never migrates it automatically.`
          : modelContract.status === "redirect"
            ? `${selectedModel} is a compatibility alias for ${modelContract.canonicalModel}; it is not an immutable version pin.`
          : policy.deprecatedModels.includes(selectedModel)
            ? `${selectedModel} is deprecated by the pinned official catalog and should be migrated.`
            : undefined,
    };
  } catch {
    return {
      ...base,
      target,
      fallbackTargets: [],
      advertisedModels: [],
      probed: false,
      dispatchAllowed: base.dispatchAllowed && !restricted,
      warning: restricted ? restrictedMessage : `${target.label} capability probe failed; preserving the configured model without unverified fallback candidates.`,
    };
  }
}
