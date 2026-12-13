import { createHash, randomUUID } from "node:crypto";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import { parseProviderJson, requestProviderText } from "@/lib/agent/provider-response";
import type { AgentTarget } from "@/lib/agent/types";
import { readJsonFileDurably, updateJsonFileDurably } from "@/features/persistence/durable-json-file";

type CatalogArtifact = { model: string; sourceRepoId?: string; artifactRevision?: string; quantizationLabel?: string };
export type UserManagedEndpoint = { baseUrl: string; models: string[]; revision?: string; artifacts?: CatalogArtifact[] };
const repoPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/;
const revisionPattern = /^(?:sha256:)?[a-f0-9]{7,64}$/i;
const quantPattern = /^[a-zA-Z0-9_-]{1,24}$/;
function catalogArtifact(row: Record<string, unknown>): CatalogArtifact | undefined {
  const result: CatalogArtifact = { model: String(row.id) };
  if (typeof row.base_repository === "string" && repoPattern.test(row.base_repository)) result.sourceRepoId=row.base_repository;
  if (typeof row.artifact_revision === "string" && revisionPattern.test(row.artifact_revision)) result.artifactRevision=row.artifact_revision;
  if (typeof row.quantization === "string" && quantPattern.test(row.quantization)) result.quantizationLabel=row.quantization;
  return result.sourceRepoId || result.artifactRevision || result.quantizationLabel ? result : undefined;
}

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

function validModelId(id: unknown): id is string {
  return typeof id === "string" && id.trim().length > 0 && id.length <= 1024;
}

function validEndpointStore(value: unknown): value is UserManagedEndpoint[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  return value.every(entry => {
    if (!entry || !Array.isArray(entry.models) || !entry.models.every(validModelId) ||
        new Set(entry.models).size !== entry.models.length ||
        (entry.artifacts !== undefined && (!Array.isArray(entry.artifacts) || !entry.artifacts.every((a: CatalogArtifact) =>
          a && entry.models.includes(a.model) && (!a.sourceRepoId || repoPattern.test(a.sourceRepoId)) &&
          (!a.artifactRevision || revisionPattern.test(a.artifactRevision)) && (!a.quantizationLabel || quantPattern.test(a.quantizationLabel))))) ||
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
  return endpoints.flatMap(({ baseUrl, models, artifacts }) =>
    models.map(model => {
      const artifact = artifacts?.find(row => row.model === model);
      const fingerprint = createHash("sha256").update(JSON.stringify([baseUrl, model])).digest("hex").slice(0, 24);
      return {
        id: `user-endpoint-${fingerprint}`,
        label: model,
        ...(artifact?.sourceRepoId && { sourceRepoId: artifact.sourceRepoId }),
        ...(artifact?.artifactRevision && { artifactRevision: artifact.artifactRevision }),
        ...(artifact?.quantizationLabel && { quantizationLabel: artifact.quantizationLabel }),
        providerLabel: `OpenAI-compatible · ${new URL(baseUrl).host}`,
        description: "Text evaluation on a user-managed local inference service.",
        transport: "openai-compatible", execution: "local", runtimeOwnership: "user-managed",
        modelEnv: "", modelDefault: model, baseUrlEnv: "", baseUrlDefault: baseUrl,
        supportsTools: false, recommendedContext: "Service setting", memoryProfile: "User-managed",
        sourceLabel: "User-managed endpoint", notes: [],
      } satisfies AgentTarget;
    }),
  );
}

export async function discoverUserManagedEndpoint(value: unknown) {
  const baseUrl = normalizeUserManagedBase(value);
  const before = readUserManagedEndpoints().find(endpoint => endpoint.baseUrl === baseUrl);
  const { response, text } = await requestProviderText(`${baseUrl}/models`, {
    method: "GET", cache: "no-store",
  }, { timeoutMs: 8000 });
  if (!response.ok) throw new Error(`Model discovery returned HTTP ${response.status}.`);
  const payload = parseProviderJson(text);
  if (!Array.isArray(payload.data) || !payload.data.every(item =>
    validModelId(item?.id))) {
    throw new Error("The service returned an invalid /v1/models catalog.");
  }
  const models = [...new Set<string>(payload.data.map(item => item.id))];
  const artifacts = payload.data.flatMap(item => {
    const result = catalogArtifact(item);
    return result ? [result] : [];
  });
  if (new Set(artifacts.map(a => a.model)).size !== artifacts.length) throw new Error("Ambiguous artifact metadata for a repeated model ID.");
  updateJsonFileDurably(storePath(), emptyEndpoints, endpoints => {
    const current = endpoints.find(endpoint => endpoint.baseUrl === baseUrl);
    if (Boolean(current) !== Boolean(before) || current?.revision !== before?.revision) {
      if (current && JSON.stringify(current.models) === JSON.stringify(models) && JSON.stringify(current.artifacts ?? []) === JSON.stringify(artifacts)) return endpoints;
      throw new EndpointRefreshConflict("This connection changed during discovery. Refresh its catalog to try again.");
    }
    return [...endpoints.filter(endpoint => endpoint.baseUrl !== baseUrl), { baseUrl, models, ...(artifacts.length && {artifacts}), revision: randomUUID() }];
  }, validEndpointStore);
  return { baseUrl, models };
}

export function removeUserManagedEndpoint(value: unknown) {
  const baseUrl = normalizeUserManagedBase(value);
  updateJsonFileDurably(storePath(), emptyEndpoints, entries => entries.filter(entry => entry.baseUrl !== baseUrl), validEndpointStore);
}
