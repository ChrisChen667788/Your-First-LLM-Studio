import { parseProviderJson, requestProviderText } from "./provider-response";
import { modelReferenceDigest } from "./model-reference";
import { basename } from "path";
import { agentTargets as builtinAgentTargets } from "@/lib/agent/catalog";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import type { AgentTarget } from "@/lib/agent/types";
import {
  readJsonFileDurably,
  updateJsonFileDurably,
} from "@/features/persistence/durable-json-file";

const DISCOVERED_LOCAL_TARGETS_FILE = getLocalAgentDataPath("discovered-local-targets.json");
const LOCAL_GATEWAY_BASE_URL = (process.env.LOCAL_AGENT_BASE_URL || "http://127.0.0.1:4000/v1").replace(/\/$/, "");

type LocalGatewayModelRecord = {
  id?: string;
  repo?: string;
  repo_id?: string;
  artifact_revision?: string;
  quantization?: string;
  source_path?: string;
  source_kind?: string;
  discovery_root?: string;
  adapter_path?: string;
  adapter_digest?: string;
  runtime_fingerprint?: string;
  adapter_name?: string;
  adapter_job_id?: string;
  base_alias?: string;
};

const BUILTIN_TARGET_IDS = new Set(builtinAgentTargets.map((target) => target.id));
const BUILTIN_REMOTE_IDS = new Set(builtinAgentTargets.filter((target) => target.execution === "remote").map((target) => target.id));

function toEnvKey(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function looksLikeFilesystemPath(value?: string) {
  if (!value) return false;
  return value.startsWith("/") || value.startsWith("~") || value.startsWith(".");
}

function humanizeLocalModelName(alias: string, modelDescriptor?: string) {
  const source = (modelDescriptor?.split("/").pop() || alias)
    .replace(/[-_]+/g, " ")
    .replace(/\bmlx\b/gi, "MLX")
    .replace(/\bqwen\b/gi, "Qwen")
    .replace(/\bgemma\b/gi, "Gemma")
    .replace(/\b(e\d+b|it|qat)\b/gi, (token) => token.toUpperCase())
    .replace(/\bllama\b/gi, "Llama")
    .replace(/\bmistral\b/gi, "Mistral")
    .replace(/\bphi\b/gi, "Phi")
    .replace(/\b4bit\b/gi, "4-bit")
    .replace(/\b8bit\b/gi, "8-bit")
    .replace(/\b(\d+(?:\.\d+)?)b\b/gi, (_, size: string) => `${size}B`)
    .trim();

  const title = source
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      if (/^[A-Z0-9.-]+$/.test(token)) return token;
      return token.charAt(0).toUpperCase() + token.slice(1);
    })
    .join(" ");

  return title.startsWith("Local ") ? title : `Local ${title}`;
}

function inferParameterScale(alias: string, modelDescriptor?: string) {
  const sizeMatch = `${alias} ${modelDescriptor || ""}`.match(/(e?\d+(?:\.\d+)?)b/i);
  if (!sizeMatch) return undefined;
  return `${sizeMatch[1].toUpperCase()}B`;
}

function inferQuantizationLabel(alias: string, modelDescriptor?: string) {
  const source = `${modelDescriptor || ""} ${alias}`.toLowerCase();
  const gguf = source.match(/(?:^|[^a-z0-9])(i?q[1-8](?:_[a-z0-9]+)*)(?=$|[^a-z0-9])/i);
  if (gguf) return gguf[1].toUpperCase();
  const parts: string[] = [];
  const bitMatch = source.match(/(\d+)\s*bit|\b(\d+)bit\b/);
  const bitValue = bitMatch?.[1] || bitMatch?.[2];
  if (bitValue) parts.push(`${bitValue}-bit`);
  if (/\bqat\b/.test(source)) parts.push("QAT");

  return parts.length ? parts.join(" · ") : undefined;
}

function inferRecommendedContextWindow(alias: string, modelDescriptor?: string) {
  const sizeMatch = `${alias} ${modelDescriptor || ""}`.match(/(\d+(?:\.\d+)?)b/i);
  const size = sizeMatch ? Number(sizeMatch[1]) : null;
  if (typeof size === "number" && Number.isFinite(size)) {
    if (size <= 1) return 8192;
    if (size <= 4) return 16384;
    return 32768;
  }
  return null;
}

function inferContextRecommendation(alias: string, modelDescriptor?: string) {
  const recommendedContextWindow = inferRecommendedContextWindow(alias, modelDescriptor);
  if (recommendedContextWindow === 8192) return "4K-8K";
  if (recommendedContextWindow === 16384) return "8K-16K";
  if (recommendedContextWindow === 32768) return "8K-32K";
  return "Depends on model";
}

function inferMemoryProfile(alias: string, modelDescriptor?: string) {
  const sizeMatch = `${alias} ${modelDescriptor || ""}`.match(/(\d+(?:\.\d+)?)b/i);
  const size = sizeMatch ? Number(sizeMatch[1]) : null;
  if (typeof size === "number" && Number.isFinite(size)) {
    if (size <= 1) return "Low memory pressure. Good fit for always-on local use.";
    if (size <= 4) return "Moderate memory pressure. Best used with a cleaner desktop session.";
    return "Higher memory pressure. Prefer loading this when the machine is otherwise quiet.";
  }
  return "Auto-discovered local profile. Check live runtime metrics before keeping it loaded.";
}

function normalizeSourceKind(value?: string): AgentTarget["sourceKind"] | undefined {
  if (value === "configured-local-path") return "configured";
  if (
    value === "configured" ||
    value === "huggingface-cache" ||
    value === "lm-studio" ||
    value === "custom-directory" ||
    value === "adapter-runtime"
  ) {
    return value;
  }
  return undefined;
}

function inferSourceLabel(sourceKind?: string) {
  switch (sourceKind) {
    case "configured":
      return "Configured gateway target";
    case "huggingface-cache":
      return "Hugging Face cache";
    case "lm-studio":
      return "LM Studio library";
    case "custom-directory":
      return "Custom model directory";
    case "adapter-runtime":
      return "Fine-tune adapter runtime";
    default:
      return undefined;
  }
}

function buildSourceNotes(entry: LocalGatewayModelRecord, sourceLabel?: string) {
  const notes: string[] = ["This target was auto-discovered from the local gateway model registry."];
  if (entry.base_alias) {
    notes.push(`Base model alias: ${entry.base_alias}`);
  }
  if (entry.adapter_name) {
    notes.push(`Adapter runtime: ${entry.adapter_name}`);
  }
  if (entry.adapter_path) {
    notes.push(`Adapter path: ${entry.adapter_path}`);
  }
  if (entry.repo_id) {
    notes.push(`Detected repo id: ${entry.repo_id}`);
  }
  if (entry.source_path) {
    notes.push(`Source path: ${entry.source_path}`);
  } else if (sourceLabel) {
    notes.push(`Discovery source: ${sourceLabel}`);
  } else if (entry.repo) {
    notes.push(`Gateway source: ${entry.repo}`);
  } else {
    notes.push("Gateway did not expose a source location for this model.");
  }
  notes.push("If the model stays unloaded, use prewarm or send a chat request to activate it.");
  return notes;
}

function extractLegacySourcePath(notes: string[]) {
  for (const note of notes) {
    const matched = note.match(/^(?:Source path|Gateway repo):\s+(.+)$/i);
    if (matched && looksLikeFilesystemPath(matched[1].trim())) {
      return matched[1].trim();
    }
  }
  return undefined;
}

function extractLegacyRepoId(notes: string[]) {
  for (const note of notes) {
    const matched = note.match(/^(?:Detected repo id|Gateway repo):\s+(.+)$/i);
    if (matched && !looksLikeFilesystemPath(matched[1].trim())) {
      return matched[1].trim();
    }
  }
  return undefined;
}

function inferSourceKindFromLegacyPath(sourcePath?: string): AgentTarget["sourceKind"] | undefined {
  if (!sourcePath) return undefined;
  const normalized = sourcePath.toLowerCase();
  if (normalized.includes(".lmstudio") || normalized.includes("lm studio")) {
    return "lm-studio";
  }
  return "custom-directory";
}

function enrichStoredDiscoveredTarget(target: AgentTarget): AgentTarget {
  const sourcePath = target.sourcePath || extractLegacySourcePath(target.notes || []);
  const sourceRepoId = target.sourceRepoId || extractLegacyRepoId(target.notes || []);
  const sourceKind = target.sourceKind || inferSourceKindFromLegacyPath(sourcePath);
  const sourceLabel = target.sourceLabel || inferSourceLabel(sourceKind);
  const modelDescriptor =
    sourceRepoId || (sourcePath ? basename(sourcePath) : undefined) || target.modelDefault || target.id;
  return {
    ...target,
    ...(target.id.startsWith("user-endpoint-") && { id: `gateway-${encodeURIComponent(target.id)}` }),
    recommendedContextWindow:
      typeof target.recommendedContextWindow === "number"
        ? target.recommendedContextWindow
        : inferRecommendedContextWindow(target.id, modelDescriptor),
    parameterScale: target.parameterScale || inferParameterScale(target.id, modelDescriptor),
    quantizationLabel: target.quantizationLabel || inferQuantizationLabel(target.id, modelDescriptor),
    sourceKind,
    sourceLabel,
    sourcePath,
    sourceRepoId,
    notes: buildSourceNotes(
      {
        id: target.id,
        repo: sourcePath || sourceRepoId || target.modelDefault,
        repo_id: sourceRepoId,
        source_path: sourcePath,
        source_kind: sourceKind
      },
      sourceLabel
    )
  };
}

function buildDiscoveredLocalTarget(entry: LocalGatewayModelRecord): AgentTarget {
  const alias = entry.id!.trim();
  // Keep familiar local IDs while preserving punctuation, case and Unicode on the wire.
  const plainId = /^[a-z0-9][a-z0-9._-]*$/.test(alias) && !alias.startsWith("gateway-") && !alias.startsWith("user-endpoint-") && !BUILTIN_REMOTE_IDS.has(alias);
  const targetId = plainId ? alias : `gateway-${encodeURIComponent(alias)}`;
  const envKeyBase = toEnvKey(targetId);
  const modelDescriptor = entry.repo_id || (entry.source_path ? basename(entry.source_path) : undefined) || (looksLikeFilesystemPath(entry.repo) ? basename(entry.repo!) : entry.repo) || alias;
  const sourceKind = normalizeSourceKind(entry.source_kind);
  const sourceLabel = inferSourceLabel(sourceKind);
  return {
    id: targetId,
    label:
      sourceKind === "adapter-runtime"
        ? entry.adapter_name?.trim() || `${humanizeLocalModelName(targetId, modelDescriptor)} Adapter`
        : humanizeLocalModelName(targetId, modelDescriptor),
    providerLabel: "Local MLX Gateway",
    transport: "openai-compatible",
    execution: "local",
    description:
      sourceKind === "adapter-runtime"
        ? "Fine-tune adapter mounted on the local MLX gateway. It can be used anywhere the current local targets already work: chat, compare, runtime ops, and benchmark runs."
        : "Auto-discovered local model from the MLX gateway registry. It can be used anywhere the current local targets already work: chat, compare, runtime ops, and benchmark runs.",
    modelEnv: `LOCAL_${envKeyBase}_MODEL`,
    modelDefault: alias,
    baseUrlEnv: "LOCAL_AGENT_BASE_URL",
    baseUrlDefault: LOCAL_GATEWAY_BASE_URL,
    supportsTools: true,
    recommendedContext: inferContextRecommendation(targetId, modelDescriptor),
    recommendedContextWindow: inferRecommendedContextWindow(targetId, modelDescriptor),
    memoryProfile: inferMemoryProfile(targetId, modelDescriptor),
    parameterScale: inferParameterScale(targetId, modelDescriptor),
    artifactRevision: entry.artifact_revision || (entry.repo ? modelReferenceDigest(entry.repo) : undefined),
    adapterId: entry.adapter_job_id,
    adapterDigest: entry.adapter_digest || undefined,
    runtimeFingerprint: entry.runtime_fingerprint,
    adapterPath: entry.adapter_path,
    quantizationLabel: entry.quantization || inferQuantizationLabel(alias, [entry.source_path && basename(entry.source_path), modelDescriptor].filter(Boolean).join(" ")),
    sourceKind,
    sourceLabel,
    sourcePath: entry.source_path,
    sourceRepoId: entry.repo_id,
    notes: buildSourceNotes(entry, sourceLabel),
    launchHints: [
      sourceKind === "adapter-runtime"
        ? "Use benchmark or compare directly against this adapter-backed local target."
        : "Drop a compatible MLX model into the local gateway registry or Hugging Face cache.",
      sourceKind === "adapter-runtime"
        ? "Refresh /agent or /admin if the adapter runtime metadata changes."
        : "Refresh /agent or /admin to rescan the gateway model list."
    ]
  };
}

function readDiscoveredRegistry() {
  return readJsonFileDurably(
    DISCOVERED_LOCAL_TARGETS_FILE,
    () => [] as AgentTarget[],
    (value): value is AgentTarget[] => Array.isArray(value),
  );
}

function readDiscoveredLocalTargets() {
  return readDiscoveredRegistry().filter((target): target is AgentTarget => {
      return Boolean(
        target &&
          typeof target === "object" &&
          typeof (target as AgentTarget).id === "string" &&
          typeof (target as AgentTarget).label === "string" &&
          (target as AgentTarget).execution === "local"
      );
    }).map((target) => enrichStoredDiscoveredTarget(target));
}

function updateDiscoveredLocalTargets(
  mutate: (targets: AgentTarget[]) => AgentTarget[],
) {
  return updateJsonFileDurably(
    DISCOVERED_LOCAL_TARGETS_FILE,
    () => [] as AgentTarget[],
    mutate,
    (value): value is AgentTarget[] => Array.isArray(value),
  );
}

export function upsertDiscoveredLocalTarget(target: AgentTarget) {
  if (BUILTIN_TARGET_IDS.has(target.id)) {
    return listServerAgentTargets();
  }
  updateDiscoveredLocalTargets((current) =>
    [target, ...current.filter((entry) => entry.id !== target.id)].sort((left, right) =>
      left.label.localeCompare(right.label),
    ),
  );
  return listServerAgentTargets();
}

export function removeDiscoveredLocalTarget(targetId: string) {
  if (BUILTIN_TARGET_IDS.has(targetId)) {
    return listServerAgentTargets();
  }
  updateDiscoveredLocalTargets((targets) =>
    targets.filter((target) => target.id !== targetId),
  );
  return listServerAgentTargets();
}

export function listServerAgentTargets() {
  const discovered = readDiscoveredLocalTargets();
  const byId = new Map(discovered.map((target) => [target.id, target]));
  const configured = builtinAgentTargets.map((target) => {
    const live = byId.get(target.id);
    if (!live || target.execution !== "local") return target;
    return {
      ...target, sourcePath: live.sourcePath, sourceRepoId: live.sourceRepoId,
      sourceKind: live.sourceKind, runtimeFingerprint: live.runtimeFingerprint, artifactRevision: live.artifactRevision,
      quantizationLabel: live.quantizationLabel, adapterId: live.adapterId, adapterDigest: live.adapterDigest, adapterPath: live.adapterPath,
    };
  });
  return [...configured, ...discovered.filter((target) => !BUILTIN_TARGET_IDS.has(target.id))];
}

export function getServerAgentTarget(targetId: string) {
  return listServerAgentTargets().find((target) => target.id === targetId);
}

// Parallel model pickers share a scan. A later explicit refresh always probes the gateway.
type ScanResult = { targets: AgentTarget[]; observed: Set<string> | null };
let pendingScan: Promise<ScanResult> | undefined;

function readGatewayScan() {
  if (!pendingScan) {
    pendingScan = scanGatewayTargets().finally(() => { pendingScan = undefined; });
  }
  return pendingScan;
}

export async function syncDiscoveredLocalTargetsFromGateway() {
  return (await readGatewayScan()).targets;
}

// Built-in configuration presets and stale MLX history are not evidence of an installed model.
export async function previewGatewayTargets() {
  const { targets, observed } = await readGatewayScan();
  return targets.filter(t => t.execution !== "local" || observed?.has(t.id));
}

async function scanGatewayTargets(): Promise<ScanResult> {
  let observed: Set<string> | null = null;
  try {
    const { response, text } = await requestProviderText(`${LOCAL_GATEWAY_BASE_URL.replace(/\/v1$/, "")}/v1/models`, {
      cache: "no-store",
    }, { timeoutMs: 1500 });
    if (!response.ok) return { targets: listServerAgentTargets(), observed };
    const models = parseProviderJson(text).data;
    if (!Array.isArray(models) || !models.every(entry => typeof entry?.id === "string" && entry.id.trim())) {
      return { targets: listServerAgentTargets(), observed };
    }
    const discovered = models.map(buildDiscoveredLocalTarget);
    const ids = new Set(discovered.map(target => target.id));
    if (ids.size !== discovered.length) return { targets: listServerAgentTargets(), observed };
    observed = ids;
    const merge = (current: AgentTarget[]) => [
      ...discovered, ...current.filter(target => target?.sourceKind === "adapter-runtime" && !ids.has(target.id)),
    ];
    const current = readDiscoveredRegistry();
    if (JSON.stringify(current) !== JSON.stringify(merge(current))) {
      updateDiscoveredLocalTargets(merge);
    }
  } catch {
    // A failed or incomplete scan leaves the last usable catalog available.
  }
  return { targets: listServerAgentTargets(), observed };
}
