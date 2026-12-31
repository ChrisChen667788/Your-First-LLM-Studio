import { privateLoopback } from "@/features/runtime/private-loopback";
import { reportsRemote } from "./remote-flags";
import { parseProviderJson, requestProviderText } from "@/lib/agent/provider-response";

export type CatalogConnection = boolean | typeof privateLoopback;
export type CatalogService = "compatible" | "ollama" | "lm-studio";
export type CatalogArtifact = {
  model: string;
  sourceRepoId?: string;
  artifactRevision?: string;
  quantizationLabel?: string;
  bytes?: number;
  parameters?: string;
  maxContext?: number;
  loadedContext?: number;
  selectedVariant?: string;
};
export const repoPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/;
export const revisionPattern = /^(?:sha256:)?[a-f0-9]{7,64}$/i;
export const quantPattern = /^[a-zA-Z0-9_.-]{1,24}$/;
const paramsPattern = /^[0-9A-Za-z. _-]{1,32}$/;

export function validModelId(id: unknown): id is string {
  return typeof id === "string" && !!id.trim() && id.length <= 1024 && !/[\p{Cc}]/u.test(id);
}

export function catalogService(baseUrl: string, service: unknown): CatalogService {
  if (service === "ollama" || service === "lm-studio" || service === "compatible") return service;
  if (service !== undefined) throw new Error("Unknown model discovery protocol.");
  const port = new URL(baseUrl).port;
  return port === "11434" ? "ollama" : port === "1234" ? "lm-studio" : "compatible";
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

type Row = Record<string, unknown>;
function object(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
}

export function validArtifact(a: CatalogArtifact) {
  return a && validModelId(a.model) &&
    (a.sourceRepoId === undefined || (typeof a.sourceRepoId === "string" && repoPattern.test(a.sourceRepoId))) &&
    (a.artifactRevision === undefined || (typeof a.artifactRevision === "string" && revisionPattern.test(a.artifactRevision))) &&
    (a.quantizationLabel === undefined || (typeof a.quantizationLabel === "string" && quantPattern.test(a.quantizationLabel))) &&
    (a.parameters === undefined || (typeof a.parameters === "string" && paramsPattern.test(a.parameters))) &&
    (a.selectedVariant === undefined || validModelId(a.selectedVariant)) &&
    [a.bytes, a.maxContext, a.loadedContext].every(x => x === undefined || positive(x));
}

// Honor explicit server declarations. Names such as "embed-chat" are not capabilities.
const nonChat = new Set(["embedding", "embeddings", "embed", "rerank", "reranker", "image", "audio", "transcription", "tts"]);
function remoteOrEmbedding(row: Row) {
  const capabilities = Array.isArray(row.capabilities)
    ? row.capabilities.flatMap(c => typeof c === "string" ? [c.trim().toLowerCase()] : []) : [];
  return !!(reportsRemote(row) || reportsRemote(row.details) ||
    nonChat.has(String(row.type ?? "").trim().toLowerCase()) ||
    (capabilities.some(c => nonChat.has(c)) &&
      !capabilities.some(c => ["completion", "chat", "chat.completions"].includes(c))));
}

function compatible(row: Row): CatalogArtifact {
  const result: CatalogArtifact = { model: String(row.id) };
  if (typeof row.base_repository === "string" && repoPattern.test(row.base_repository)) result.sourceRepoId = row.base_repository;
  if (typeof row.artifact_revision === "string" && revisionPattern.test(row.artifact_revision)) result.artifactRevision = row.artifact_revision;
  if (typeof row.quantization === "string" && quantPattern.test(row.quantization)) result.quantizationLabel = row.quantization;
  return result;
}

async function query(url: string, signal?: AbortSignal, direct: CatalogConnection = false) {
  const { response, text } = await requestProviderText(url,
    { method: "GET", cache: "no-store", signal }, { timeoutMs: 8000, transport: direct === true ? privateLoopback : direct || undefined });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      throw new Error("The inference service requires its own authentication. No workspace token was sent.");
    if (response.status === 404) throw new Error("Catalog unavailable. Check the service type and port.");
    throw new Error(`Model discovery returned HTTP ${response.status}.`);
  }
  return parseProviderJson(text);
}

// Only intersect native metadata with IDs that the service itself exposes for
// OpenAI-compatible requests. Never infer a repository or digest from a label.
function nativeIndex(rows: unknown[], service: Exclude<CatalogService, "compatible">) {
  const index = new Map<string, CatalogArtifact>();
  const blocked = new Set<string>();
  for (const input of rows) {
    const row = object(input);
    const ollama = service === "ollama";
    const name = ollama ? row.model ?? row.name : row.key;
    if (!validModelId(name)) throw new Error("Invalid native model catalog.");
    if (remoteOrEmbedding(row) || (!ollama && row.type !== "llm") ||
        (ollama && /(?:-|:)cloud(?::latest)?$/i.test(name))) {
      blocked.add(name);
      // An excluded native entry can also shadow an otherwise eligible loaded alias.
      if (!ollama) {
        if (validModelId(row.selected_variant)) blocked.add(row.selected_variant);
        for (const item of Array.isArray(row.loaded_instances) ? row.loaded_instances : []) {
          const id = object(item).id;
          if (validModelId(id)) blocked.add(id);
        }
      }
      continue;
    }
    const details = object(row.details);
    const quant = ollama ? details.quantization_level : object(row.quantization).name;
    const revision = ollama ? row.digest : undefined;
    const bytes = ollama ? row.size : row.size_bytes;
    const params = ollama ? details.parameter_size : row.params_string;
    const max = ollama ? details.context_length : row.max_context_length;
    const artifact: CatalogArtifact = { model: name };
    if (typeof quant === "string" && quantPattern.test(quant)) artifact.quantizationLabel = quant;
    if (typeof revision === "string" && /^(sha256:)?[a-f0-9]{64}$/i.test(revision))
      artifact.artifactRevision = revision.replace(/^sha256:/i, "").toLowerCase();
    if (positive(bytes)) artifact.bytes = bytes;
    if (typeof params === "string" && paramsPattern.test(params)) artifact.parameters = params;
    if (positive(max)) artifact.maxContext = max;
    const ids = new Map<string, number | undefined>([[name, undefined]]);
    if (!ollama) {
      if (validModelId(row.selected_variant)) {
        if (Array.isArray(row.variants) && row.variants.length &&
            row.variants.every(validModelId) && !row.variants.includes(row.selected_variant)) {
          blocked.add(name);
          continue;
        }
        artifact.selectedVariant = row.selected_variant;
        ids.set(row.selected_variant, undefined);
      } else if (Array.isArray(row.variants) && row.variants.length > 1) {
        // Without a selected variant no single set of metadata can be assigned to this key.
        blocked.add(name);
        continue;
      }
      const instances = new Set<string>();
      for (const instance of Array.isArray(row.loaded_instances) ? row.loaded_instances : []) {
        const { id, config } = object(instance);
        if (!validModelId(id) || instances.has(id)) throw new Error("Ambiguous model instance.");
        instances.add(id);
        const context = object(config).context_length;
        if (positive(context) && positive(max) && context > max)
          throw new Error("Loaded context exceeds the catalog maximum.");
        ids.set(id, positive(context) ? context : undefined);
      }
    }
    for (const [model, loadedContext] of ids) {
      if (index.has(model)) throw new Error("Ambiguous native model metadata.");
      index.set(model, { ...artifact, model, ...(loadedContext && { loadedContext }) });
    }
  }
  for (const key of blocked) index.delete(key);
  return index;
}

// Optional inspection is limited to this exact read. Do not put raw service
// metadata into the persisted endpoint catalog or fetch it a second time.
export type CatalogObservation = {
  available: readonly string[];
  compatible: readonly unknown[];
  native: readonly unknown[];
  serviceVersion: unknown;
};

// The caller must pass a normalized loopback base URL. Native requests carry no
// query, prompt, user credentials, model path or workspace settings.
export async function readServiceCatalog(baseUrl: string, service: CatalogService, signal?: AbortSignal, direct: CatalogConnection = false,
  inspect?: (observation: CatalogObservation) => void) {
  const payload = await query(baseUrl + "/models", signal, direct);
  if (reportsRemote(payload) || !Array.isArray(payload.data) || !payload.data.every(item => validModelId(item?.id)))
    throw new Error("The service returned an invalid /v1/models catalog.");
  const modelIds = new Set<string>(payload.data.map(item => item.id));
  let native: Map<string, CatalogArtifact> | undefined;
  let nativeRows: unknown[] = [];
  let serviceVersion = payload.service_version;
  if (service !== "compatible" && modelIds.size) {
    const path = service === "ollama" ? "/api/tags" : "/api/v1/models";
    const response = await query(new URL(baseUrl).origin + path, signal, direct);
    if (reportsRemote(response) || !Array.isArray(response.models)) throw new Error("Invalid native model catalog.");
    native = nativeIndex(response.models, service);
    nativeRows = response.models;
    serviceVersion = response.service_version ?? serviceVersion;
  }
  const known = new Map<string, CatalogArtifact>();
  const blocked = new Set<string>();
  for (const row of payload.data) {
    if (remoteOrEmbedding(row) || /(?:-|:)cloud(?::latest)?$/i.test(row.id)) {
      blocked.add(row.id);
      continue;
    }
    const model = native ? native.get(row.id) : compatible(row);
    if (!model) continue;
    if (known.has(model.model) && JSON.stringify(model) !== JSON.stringify(known.get(model.model)))
      throw new Error("Ambiguous artifact metadata for a repeated model ID.");
    known.set(model.model, model);
  }
  for (const id of blocked) known.delete(id);
  const models = [...known.keys()];
  inspect?.({ available: models, compatible: payload.data, native: nativeRows, serviceVersion });
  const artifacts = [...known.values()].filter(a => Object.keys(a).length > 1);
  const excluded = modelIds.size - models.length;
  return { models, ...(artifacts.length ? { artifacts } : {}), ...(excluded ? { excluded } : {}) };
}
