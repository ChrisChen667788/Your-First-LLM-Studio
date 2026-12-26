import { createHash, timingSafeEqual } from "node:crypto";
import { KnowledgeIndexError, normalizeDatasetId } from "@/lib/agent/knowledge-index";

type Permission = "read" | "index" | "operator";
type DatasetKey = { key: string; datasetId: string; permissions: Permission[] };

// FIRST_LLM_RETRIEVAL_DATASET_KEYS is a JSON array of { key, datasetId,
// permissions: ["read", "index", "operator"] }. Operator is additional authority
// for local path import/probing; read/index alone never grants filesystem access.
// Without configuration, HTTP retains the local default-workspace behavior.
// With configuration, every retrieval HTTP request requires a matching grant.
// Trusted in-process Agent callers still read the local default corpus; dataset
// selection is NOT organization identity, tenant RLS, or an OS security boundary.
// Keys are never persisted in corpus, replay, timeline, or returned metadata.
function configuredKeys(): DatasetKey[] {
  try {
    const keys: unknown = JSON.parse(process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS ?? "[]");
    if (!Array.isArray(keys) || keys.some((entry: DatasetKey) => !entry
      || typeof entry.key !== "string" || entry.key.length < 16
      || typeof entry.datasetId !== "string" || !normalizeDatasetId(entry.datasetId)
      || !Array.isArray(entry.permissions) || !entry.permissions.length
      || entry.permissions.some((permission) => permission !== "read" && permission !== "index" && permission !== "operator"))
      || new Set(keys.map((entry: DatasetKey) => entry.key)).size !== keys.length) {
      throw new Error("invalid configuration");
    }
    return keys;
  } catch {
    throw new KnowledgeIndexError("Retrieval dataset key configuration is invalid.", 503);
  }
}

export function resolveRetrievalDataset(request: Request, permission: Permission, bodyDatasetId?: unknown) {
  const url = new URL(request.url);
  const values: unknown[] = [...url.searchParams.getAll("datasetId")];
  if (bodyDatasetId !== undefined) values.push(bodyDatasetId);
  const headerScope = request.headers.get("x-retrieval-dataset");
  if (headerScope !== null) values.push(headerScope);
  const scopes = values.map(normalizeDatasetId);
  if (new Set(scopes).size > 1) throw new KnowledgeIndexError("Conflicting dataset scopes.", 403);

  const keys = configuredKeys();
  const providedKey = request.headers.get("x-retrieval-dataset-key");
  if (providedKey !== null) {
    const providedDigest = createHash("sha256").update(providedKey).digest();
    const grant = keys.find((entry) => timingSafeEqual(providedDigest, createHash("sha256").update(entry.key).digest()));
    if (!grant || !grant.permissions.includes(permission)
      || (scopes.length && scopes[0] !== grant.datasetId)) {
      throw new KnowledgeIndexError("Dataset access denied.", 403);
    }
    return grant.datasetId;
  }
  if (keys.length) throw new KnowledgeIndexError("A retrieval dataset key is required.", 401);
  const datasetId = scopes[0] ?? normalizeDatasetId();
  if (datasetId !== "default") throw new KnowledgeIndexError("Named datasets require a scoped key.", 403);
  return datasetId;
}

export function retrievalErrorStatus(error: unknown, fallback = 400) {
  if (error instanceof KnowledgeIndexError) return error.status;
  if (error instanceof Error && "code" in error
    && (error.code === "store_locked" || error.code === "store_invalid")) return 409;
  return fallback;
}
