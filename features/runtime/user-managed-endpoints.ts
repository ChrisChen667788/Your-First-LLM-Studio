import { createHash, randomUUID } from "node:crypto";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import {
  catalogService, readServiceCatalog, validModelId, validArtifact,
  type CatalogArtifact, type CatalogService, type CatalogConnection,
} from "./user-managed-catalog";
import type { AgentTarget } from "@/lib/agent/types";
import { readJsonFileDurably, updateJsonFileDurably } from "@/features/persistence/durable-json-file";

export type UserManagedEndpoint = {
  baseUrl: string;
  models: string[];
  revision?: string;
  artifacts?: CatalogArtifact[];
  service?: CatalogService;
  excluded?: number;
};
type CatalogTarget = AgentTarget & { catalogService?: CatalogService; loadedContext?: number };

export class EndpointRefreshConflict extends Error {}

const emptyEndpoints = (): UserManagedEndpoint[] => [];
const storePath = () => getLocalAgentDataPath("user-managed-evaluation-endpoints.json");

export function normalizeUserManagedBase(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Enter a local service URL.");
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || !/^\/(?:v1\/?)?$/u.test(url.pathname)) {
    throw new Error("Use a loopback HTTP(S) service URL with an optional /v1 path.");
  }
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  return `${url.origin}/v1`;
}

function validEndpointStore(value: unknown): value is UserManagedEndpoint[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  return value.every(entry => {
    if (!entry || !Array.isArray(entry.models) || !entry.models.every(validModelId)) return false;
    const models = new Set(entry.models);
    if (models.size !== entry.models.length ||
        (entry.service !== undefined && !["ollama", "lm-studio", "compatible"].includes(entry.service)) ||
        (entry.excluded !== undefined && (!Number.isSafeInteger(entry.excluded) || entry.excluded < 0)) ||
        (entry.artifacts !== undefined && (!Array.isArray(entry.artifacts) ||
          !entry.artifacts.every((a: CatalogArtifact) => validArtifact(a) && models.has(a.model)) ||
          new Set(entry.artifacts.map((a: CatalogArtifact) => a.model)).size !== entry.artifacts.length)) ||
        (entry.revision !== undefined && typeof entry.revision !== "string") || seen.has(entry.baseUrl)) return false;
    try {
      if (normalizeUserManagedBase(entry.baseUrl) !== entry.baseUrl) return false;
    } catch { return false; }
    seen.add(entry.baseUrl);
    return true;
  });
}

export function readUserManagedEndpoints() {
  return readJsonFileDurably(storePath(), emptyEndpoints, validEndpointStore);
}

export function listUserManagedTargets(endpoints = readUserManagedEndpoints()): AgentTarget[] {
  return endpoints.flatMap(({ baseUrl, models, artifacts, service }) => {
    const byModel = new Map(artifacts?.map(row => [row.model, row]));
    const host = new URL(baseUrl).host;
    return models.map(model => {
      const artifact = byModel.get(model);
      const native = service && service !== "compatible";
      // Freeze the variant and the loaded context if one was observable.
      // Never treat a catalog maximum as the context used for a generation.
      const identity = native
        ? [baseUrl, model, service, artifact?.artifactRevision, artifact?.quantizationLabel,
           artifact?.bytes, artifact?.selectedVariant, artifact?.maxContext, artifact?.parameters, artifact?.loadedContext]
        : [baseUrl, model];
      const fingerprint = createHash("sha256").update(JSON.stringify(identity)).digest("hex").slice(0, 24);
      const provider = service === "ollama" ? "Ollama" : service === "lm-studio" ? "LM Studio" : "OpenAI-compatible";
      return {
        id: `user-endpoint-${fingerprint}`,
        label: model,
        ...(service && { catalogService: service }),
        ...(artifact?.loadedContext && { loadedContext: artifact.loadedContext }),
        ...(artifact?.parameters && { parameterScale: artifact.parameters }),
        ...(artifact?.sourceRepoId && { sourceRepoId: artifact.sourceRepoId }),
        ...(artifact?.artifactRevision && { artifactRevision: artifact.artifactRevision }),
        ...(artifact?.quantizationLabel && { quantizationLabel: artifact.quantizationLabel }),
        providerLabel: `${provider} · ${host}`,
        description: "Text evaluation on a user-managed local inference service.",
        transport: "openai-compatible", execution: "local", runtimeOwnership: "user-managed",
        modelEnv: "", modelDefault: model, baseUrlEnv: "", baseUrlDefault: baseUrl,
        supportsTools: false, recommendedContext: "Service setting", memoryProfile: "User-managed",
        sourceLabel: "User-managed endpoint", notes: [],
      } satisfies CatalogTarget;
    });
  });
}

function checkRevision(entry: UserManagedEndpoint | undefined, revision: unknown) {
  if (revision !== undefined && (!entry || (entry.revision ?? null) !== revision))
    throw new EndpointRefreshConflict("This saved connection changed. Reopen the catalog and check the current models.");
}

export async function discoverUserManagedEndpoint(value: unknown, protocol?: unknown, revision?: unknown) {
  const baseUrl = normalizeUserManagedBase(value);
  const before = readUserManagedEndpoints().find(endpoint => endpoint.baseUrl === baseUrl);
  checkRevision(before, revision);
  const service = catalogService(baseUrl, protocol ?? before?.service);
  const snapshot = { baseUrl, service, ...await readServiceCatalog(baseUrl, service) };
  updateJsonFileDurably(storePath(), emptyEndpoints, endpoints => {
    const current = endpoints.find(endpoint => endpoint.baseUrl === baseUrl);
    if (current && current.service === service && current.excluded === snapshot.excluded &&
          JSON.stringify(current.models) === JSON.stringify(snapshot.models) &&
          JSON.stringify(current.artifacts) === JSON.stringify(snapshot.artifacts)) return endpoints;
    if (Boolean(current) !== Boolean(before) || current?.revision !== before?.revision) {
      throw new EndpointRefreshConflict("This connection changed during discovery. Refresh its catalog to try again.");
    }
    return [...endpoints.filter(endpoint => endpoint.baseUrl !== baseUrl), { ...snapshot, revision: randomUUID() }];
  }, validEndpointStore);
  return snapshot;
}

// Recheck a native tag immediately before dispatch. Discovery metadata is a
// guard against a changed selection, never a substitute for generation evidence.
export async function assertCatalogCurrent(target: CatalogTarget, baseUrl: string, model: string, signal?: AbortSignal, checkUnpinned = false, direct: CatalogConnection = false) {
  const service = target.catalogService;
  if (!service) {
    if (catalogService(baseUrl, undefined) !== "compatible")
      throw new EndpointRefreshConflict("Refresh this service before using the saved connection.");
    return;
  }
  if (!checkUnpinned && service === "compatible" && !target.artifactRevision && !target.quantizationLabel && !target.sourceRepoId) return;
  const live = await readServiceCatalog(baseUrl, service, signal, direct);
  const observed = live.artifacts?.find(item => item.model === model);
  // A model not yet loaded at discovery may have been auto-loaded since then.
  // Preserve the original lack of evidence until the user refreshes the catalog.
  if (observed && target.loadedContext === undefined) delete observed.loadedContext;
  // A request targets one model. Avoid rehashing every other entry on each prompt.
  const selected = live.models.includes(model)
    ? listUserManagedTargets([{ baseUrl, service, models: [model], artifacts: observed ? [observed] : [] }])[0]
    : undefined;
  if (selected?.id !== target.id || selected.modelDefault !== model || selected.artifactRevision !== target.artifactRevision ||
      selected.quantizationLabel !== target.quantizationLabel || selected.sourceRepoId !== target.sourceRepoId)
    throw new EndpointRefreshConflict("Model, quantization or loaded context changed. Refresh the service and select the model again.");
}

export function removeUserManagedEndpoint(value: unknown, _protocol?: unknown, revision?: unknown) {
  const baseUrl = normalizeUserManagedBase(value);
  updateJsonFileDurably(storePath(), emptyEndpoints, entries => {
    checkRevision(entries.find(entry => entry.baseUrl === baseUrl), revision);
    return entries.filter(entry => entry.baseUrl !== baseUrl);
  }, validEndpointStore);
}
