import { createHash } from "node:crypto";

import {
  readJsonFileDurably,
  replaceJsonFileDurably,
} from "@/features/persistence/durable-json-file";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";

export const COMPETITIVE_SOURCE_REGISTRY_SCHEMA_VERSION =
  "competitive.official-source-registry.v1" as const;

export type CompetitiveSourceStability =
  | "stable"
  | "preview"
  | "mixed"
  | "deprecated";

export type CompetitiveSourceRecord = {
  id: string;
  owner: string;
  category: "product" | "provider-model" | "agent" | "training";
  url: string;
  reviewedAt: string;
  stability: CompetitiveSourceStability;
  claims: string[];
  modelIds: string[];
  contentDigest: string;
  fetchedAt: string | null;
  lastHttpStatus: number | null;
  lastFetchError: string | null;
};

export type CompetitiveSourceDecision = {
  sourceId: string;
  detectedAt: string;
  previousDigest: string;
  observedDigest: string;
  decision: "no-material-change" | "review-required" | "fetch-failed";
  reason: string;
};

type CompetitiveSourceStore = {
  schemaVersion: typeof COMPETITIVE_SOURCE_REGISTRY_SCHEMA_VERSION;
  records: CompetitiveSourceRecord[];
  decisions: CompetitiveSourceDecision[];
};

const STORE_PATH = getLocalAgentDataPath(
  "competitive",
  "official-source-registry.json",
);
const REVIEWED_AT = "2026-12-21T00:00:00.000+08:00";
const DAY_MS = 24 * 60 * 60 * 1000;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function source(input: Omit<CompetitiveSourceRecord, "contentDigest" | "fetchedAt" | "lastHttpStatus" | "lastFetchError">): CompetitiveSourceRecord {
  return {
    ...input,
    contentDigest: digest({
      url: input.url,
      reviewedAt: input.reviewedAt,
      stability: input.stability,
      claims: input.claims,
      modelIds: input.modelIds,
    }),
    fetchedAt: null,
    lastHttpStatus: null,
    lastFetchError: null,
  };
}

const BUILTIN_SOURCES: CompetitiveSourceRecord[] = [
  source({ id: "lm-studio-runtime", owner: "LM Studio", category: "product", url: "https://lmstudio.ai/changelog/bionic-v1.2.7", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["Desktop 0.4.32 and Bionic 1.2.7 can apply model-recommended sampling defaults and reconnect stalled Hugging Face downloads", "Desktop can choose llama.cpp load mode and flash attention automatically; record observed settings, not just requested values"], modelIds: [] }),
  source({ id: "ollama-runtime", owner: "Ollama", category: "product", url: "https://github.com/ollama/ollama/releases/tag/v0.40.25", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["0.40.25 is the stable tag despite the rc0 comparison link. MLX now treats control-token spellings inside message text as literal text", "Keep the earlier Go SDK and desktop check for interruption before native done distinct from SSE completion; changes in speculative decoding are not Studio throughput"], modelIds: [] }),
  source({ id: "open-webui", owner: "Open WebUI", category: "product", url: "https://github.com/open-webui/open-webui/releases/tag/v0.14.3", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["0.14.3 fixes HTTP streaming with WebSockets disabled and continuity on polling fallback; sign-in can restore the open conversation", "Restoring a chat is not proof of uninterrupted inference or authority to retry a job"], modelIds: [] }),
  source({ id: "jan", owner: "Jan", category: "product", url: "https://github.com/janhq/jan/releases/tag/v0.8.8", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["local API browser origins require Trusted Hosts and server-side tool execution remains opt-in", "workspace file tools reject escaping links; local engine proxy bypass does not authorize bypassing remote provider proxies"], modelIds: [] }),
  source({ id: "anythingllm", owner: "AnythingLLM", category: "product", url: "https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.21.0", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["Custom multi-user roles limit delegated permissions; new developer keys can restrict scopes and workspaces", "Existing keys keep full access; assigning a new role is not proof of key migration or revocation"], modelIds: [] }),
  source({ id: "dify", owner: "Dify", category: "product", url: "https://github.com/langgenius/dify/releases/tag/1.21.0", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["Built-in MCP supports polling and cancelling background runs; external A2A agents are opt-in", "CSV log export replaces the legacy message export command; verify retention and cancellation independently"], modelIds: [] }),
  source({ id: "cherry-studio", owner: "Cherry Studio", category: "product", url: "https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.9", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["2.2.9 uses the selected model when an assistant lacks a default; its Chat Completions gateway accepts PDF data URLs without a media type", "Late cancelled or replaced image uploads no longer insert stale images in Notes; this does not prove tool cancellation"], modelIds: [] }),
  source({ id: "localai", owner: "LocalAI", category: "product", url: "https://github.com/mudler/LocalAI/releases/tag/v5.3.0", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["5.3.0 links Responses and Realtime tool results to calls; background Responses can outlive the initiating request. Ollama compatibility addresses exact tags, seed and length termination", "Single-server model reclaim is opt-in; distributed workers reclaim staged copies by default. Do not apply this policy to original files", "Studio treats dev-master as an unsupported prerelease, not the stable reference"], modelIds: [] }),
  source({ id: "llama-factory", owner: "LLaMA-Factory", category: "training", url: "https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["Qwen3.5, Qwen3.6 and Gemma4 support", "Transformers v5 compatibility"], modelIds: [] }),
  source({ id: "modelscope-swift", owner: "ModelScope SWIFT", category: "training", url: "https://github.com/modelscope/ms-swift/releases/tag/v4.6.2", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["Qwen4-35B-A3B support and a breaking mcore-bridge 1.7.2 default: affected Qwen4 and DeepSeek-V4.1 PLE/Engram tables start frozen on the host", "Verify actual placement and trainable parameters; preflight is not an executable worker"], modelIds: [] }),
  source({ id: "openai-models", owner: "OpenAI", category: "provider-model", url: "https://developers.openai.com/api/docs/changelog", reviewedAt: REVIEWED_AT, stability: "mixed", claims: ["GPT-6.2 Astra and Sol support Responses and Chat Completions, but tool calling requires Responses", "6.2 drops reasoning after prefix, certain model or user/organization changes; top-level instructions follow input; local cache hashes are not provider replay acceptance", "specialist trusted-access gates remain; Agents and discounted background windows are public beta, not automatic Studio defaults", "November 24 updates mutable chat-latest and adds Responses healthcare configurations; neither establishes pinned benchmark identity or an approved Studio clinical workflow", "GPT-6.3 Astra is available on Chat Completions and Responses; direct audio, video_read and beta persistent reasoning are Responses features, not generic Chat parity", "On December 15, self-serve fine-tuning jobs and history shut down (HTTP 410). Accessible fine-tuned models can still serve until their base model shuts down", "Agent outcome evaluation is public beta. GPT-Live-1.2 video input uses Live sessions, not Chat Completions"], modelIds: ["gpt-6-astra", "gpt-6.1-sol", "gpt-6-luna", "gpt-6.1-terra", "gpt-6-rosalind", "gpt-6-cyber", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.3-astra", "gpt-live-1.2"] }),
  source({ id: "anthropic-models", owner: "Anthropic", category: "provider-model", url: "https://platform.claude.com/docs/en/release-notes/overview", reviewedAt: REVIEWED_AT, stability: "mixed", claims: ["Fable 5.2 and verified-organization Mythos 5.2 retain full signed-prefix and account constraints; self-hosted Managed Agents needs account-team access and Dreams remains research-preview", "linked billing is beta for directly billed organizations; payer/profile attribution, consent and revocation need separate acceptance and must not be inferred from a local credential digest", "November 30 retires Sonnet 4.5 on the Claude API and removes Opus 4.8 fast mode, not Opus 4.8 itself; December 1 Bedrock Managed Agents is beta with AWS IAM and billing", "Messages async tools require model support and distinguish running, wait and late results. Managed Agents async tools are opt-in beta; pause is not proof that every tool stopped", "OpenTelemetry export and the Plugins API are out of beta. Git-synced organization plugins may serve a prior revision during a scan; MCP connector image results are beta"], modelIds: ["claude-fable-5-1", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-mythos-5-2"] }),
  source({ id: "gemini-models", owner: "Google", category: "provider-model", url: "https://aistudio.google.com/docs/changelog", reviewedAt: REVIEWED_AT, stability: "mixed", claims: ["Gemini 2.5 Pro is deprecated and now routes to 3.8 Flash at replacement rates; migration changes thought_signature, thinking_level and removed parameters", "Neon joins Carbon and Hydrogen as GA; tool retrieval is preview on Interactions v1beta, not generateContent; Decision 1 uses a separate API", "gemini-embedding-2-preview is deprecated and routes to gemini-embedding-2 in the same embedding space; other model or index migrations are not implied", "Carbon and Argon introductory pricing ended November 30; standard rates apply December 1 and need dated cost estimates, not invoice claims", "2.5 Flash now routes to 3.5 Flash-Lite; 2.5 Flash-Lite itself remains available. Argon is deprecated. Since December 15, 2026 existing projects route to Carbon; new projects cannot call Argon", "Gemini 4 implicit cache eviction can persist encrypted prefixes on SSD for up to 12 hours outside approved ZDR. Cache write pricing changes January 12, 2027 (scheduled)", "Helium and Live 1 are GA. Helium PDFs default to page images; requested page text is billed. Decision 2 and Live Duplex 1 use v1beta interfaces, not general Chat capabilities"], modelIds: ["gemini-4-argon", "gemini-3.8-flash", "gemini-3.8-live", "gemini-3.8-live-extended-thinking", "gemini-3.1-pro-preview", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-decision-1", "gemini-embedding-2", "gemini-4-neon", "gemini-3.5-flash-lite", "gemini-4-live", "gemini-helium", "gemini-live-1", "gemini-live-duplex-1", "gemini-decision-2"] }),
  source({ id: "deepseek-models", owner: "DeepSeek", category: "provider-model", url: "https://api-docs.deepseek.com/updates/", reviewedAt: REVIEWED_AT, stability: "mixed", claims: ["deepseek-flash application APIs add server-managed search, URL reading, file input and safety across Messages, Responses and Chat Completions", "server tools, citations, refusals and tool usage are distinct from local function execution; Studio now has a bounded Responses search adapter, not live account or complete safety-event acceptance", "The existing deepseek-flash alias now serves DeepSeek-V4.1-Flash-1214 at unchanged pricing; the dated revision is not a new callable ID or a receipt for an old run"], modelIds: ["deepseek-flash", "deepseek-v4-pro"] }),
  source({ id: "minimax-models", owner: "MiniMax", category: "provider-model", url: "https://platform.minimax.io/docs/api-reference/text-anthropic-api", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["MiniMax-M4, M4-Highspeed and M3.1 Flash require thinking; disabling it is unsupported, effort defaults to max and max_tokens includes thinking", "M3 defaults off in Messages and Responses but on in Chat. service_tier is not listed here; omission of M2.x is not global retirement", "M4-Highspeed and optional US partner hosting are pay-as-you-go only. Third-party DeepSeek-Flash on this host has separate thinking controls"], modelIds: ["MiniMax-M3.1-Flash", "MiniMax-M3", "MiniMax-M4", "MiniMax-M4-Highspeed", "DeepSeek-Flash"] }),
  source({ id: "kimi-models", owner: "Kimi", category: "provider-model", url: "https://platform.kimi.com/docs/models", reviewedAt: REVIEWED_AT, stability: "mixed", claims: ["K3.1 Pro and highspeed remain catalog references, not Studio runtime acceptance", "K2.6 and K2.7 code are restricted: users registered before November 1 can continue; end-December retirement remains planned, not effective for all accounts", "K2.5 and moonshot-v1 are retired; a retired-section heading does not override the per-model existing-user exception"], modelIds: ["kimi-k3.1-pro", "kimi-k3.1-pro-highspeed", "kimi-k3", "kimi-k2.7-code", "kimi-k2.7-code-highspeed", "kimi-k2.6"] }),
  source({ id: "glm-models", owner: "Zhipu GLM", category: "provider-model", url: "https://docs.bigmodel.cn/cn/guide/start/model-overview", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["GLM-5.4 and the GLM-5.3-Flash family list video, image, text and file inputs with thinking enabled only", "Plain GLM-5.3 is text-only. Neither similar names nor catalog presence establish runtime support or subscription eligibility"], modelIds: ["glm-5.3", "glm-5.4", "glm-5.3-flash", "glm-5.3-flashx", "glm-5.3-flashx-legal"] }),
  source({ id: "qwen-agent", owner: "Qwen", category: "agent", url: "https://github.com/QwenLM/qwen-code/releases/tag/v0.30.9", reviewedAt: REVIEWED_AT, stability: "stable", claims: ["CLI 0.30.9 fixes HTTP 429 backoff amplification and singleAttempt handling; local standby workers and loopback preview diagnostics are opt-in", "Stable CLI, SDK, preview and nightly streams are distinct; Studio integration remains planned"], modelIds: [] }),
];

function initialStore(): CompetitiveSourceStore {
  return {
    schemaVersion: COMPETITIVE_SOURCE_REGISTRY_SCHEMA_VERSION,
    records: BUILTIN_SOURCES,
    decisions: [],
  };
}

function validStore(value: unknown): value is CompetitiveSourceStore {
  const candidate = value as CompetitiveSourceStore;
  return Boolean(
    candidate &&
      candidate.schemaVersion === COMPETITIVE_SOURCE_REGISTRY_SCHEMA_VERSION &&
      Array.isArray(candidate.records) &&
      Array.isArray(candidate.decisions),
  );
}

function readStore() {
  const stored = readJsonFileDurably(STORE_PATH, initialStore, validStore);
  const byId = new Map(stored.records.map((entry) => [entry.id, entry]));
  for (const builtin of BUILTIN_SOURCES) {
    if (!byId.has(builtin.id)) byId.set(builtin.id, builtin);
  }
  return { ...stored, records: [...byId.values()] };
}

function freshness(record: CompetitiveSourceRecord, now: number) {
  const reviewedAt = Date.parse(record.reviewedAt);
  const ageDays = Number.isFinite(reviewedAt)
    ? Math.max(0, Math.floor((now - reviewedAt) / DAY_MS))
    : Number.POSITIVE_INFINITY;
  return { ageDays, fresh: ageDays <= 14 };
}

export function readCompetitiveSourceRegistry(options?: { now?: number }) {
  const now = options?.now ?? Date.now();
  const store = readStore();
  const records = store.records.map((record) => ({ ...record, freshness: freshness(record, now) }));
  return {
    ok: true as const,
    schemaVersion: COMPETITIVE_SOURCE_REGISTRY_SCHEMA_VERSION,
    generatedAt: new Date(now).toISOString(),
    records,
    decisions: store.decisions,
    totals: {
      sources: records.length,
      fresh: records.filter((record) => record.freshness.fresh).length,
      stale: records.filter((record) => !record.freshness.fresh).length,
      providerModels: records.filter((record) => record.category === "provider-model").length,
      reviewRequired: store.decisions.filter((entry) => entry.decision === "review-required").length,
    },
    policy: {
      maxAgeDays: 14,
      firstPartyOnly: true,
      vendorBenchmarksAreProductEvidence: false,
      contentChangeAutoUpdatesClaims: false,
    },
    path: STORE_PATH,
  };
}

export async function refreshCompetitiveSourceRegistry(input?: {
  sourceIds?: string[];
  fetchImpl?: typeof fetch;
  now?: number;
}) {
  const fetchImpl = input?.fetchImpl || fetch;
  const now = input?.now ?? Date.now();
  const selectedIds = new Set(input?.sourceIds || []);
  const store = readStore();
  const decisions: CompetitiveSourceDecision[] = [];
  const records: CompetitiveSourceRecord[] = [];

  for (const record of store.records) {
    if (selectedIds.size && !selectedIds.has(record.id)) {
      records.push(record);
      continue;
    }
    try {
      const response = await fetchImpl(record.url, {
        cache: "no-store",
        redirect: "follow",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`official source returned ${response.status}`);
      const observedDigest = createHash("sha256").update(await response.text()).digest("hex");
      const changed = Boolean(record.fetchedAt && record.contentDigest !== observedDigest);
      records.push({
        ...record,
        contentDigest: observedDigest,
        fetchedAt: new Date(now).toISOString(),
        lastHttpStatus: response.status,
        lastFetchError: null,
      });
      decisions.push({
        sourceId: record.id,
        detectedAt: new Date(now).toISOString(),
        previousDigest: record.contentDigest,
        observedDigest,
        decision: changed ? "review-required" : "no-material-change",
        reason: changed
          ? "Official content digest changed. Claims and roadmap remain frozen pending review."
          : "No previously fetched content change requires product review.",
      });
    } catch (error) {
      records.push({
        ...record,
        fetchedAt: new Date(now).toISOString(),
        lastHttpStatus: null,
        lastFetchError: error instanceof Error ? error.message : String(error),
      });
      decisions.push({
        sourceId: record.id,
        detectedAt: new Date(now).toISOString(),
        previousDigest: record.contentDigest,
        observedDigest: record.contentDigest,
        decision: "fetch-failed",
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  replaceJsonFileDurably(
    STORE_PATH,
    {
      schemaVersion: COMPETITIVE_SOURCE_REGISTRY_SCHEMA_VERSION,
      records,
      decisions: [...decisions, ...store.decisions].slice(0, 200),
    },
    validStore,
  );
  return readCompetitiveSourceRegistry({ now });
}
