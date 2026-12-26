import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { readKnowledgeJson, updateKnowledgeJson } from "@/lib/agent/knowledge-persistence";
import { getObservabilityPaths } from "@/lib/agent/log-store";
import {
  buildKnowledgeChunks, knowledgeFormat, PARSER_REVISIONS,
  type KnowledgeChunkRecord, type KnowledgeDocument, type KnowledgeFormat,
} from "@/lib/agent/knowledge-parser";
import {
  buildChunkSignature, buildRetrievalVectorIndex, isRetrievalVectorIndex,
  type RetrievalVectorIndex,
} from "@/lib/agent/retrieval-vector-store";

export class KnowledgeIndexError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export const DEFAULT_DATASET_ID = "default";
const SCHEMA_VERSION = "knowledge-index.v2";

export function normalizeDatasetId(value?: unknown) {
  if (value === undefined) return DEFAULT_DATASET_ID;
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value)) {
    throw new KnowledgeIndexError("Invalid datasetId.");
  }
  return value;
}

type Corpus = { documents: KnowledgeDocument[]; chunks: KnowledgeChunkRecord[] };
type Checkpoint = Corpus & { id: string; digest: string; index?: RetrievalVectorIndex };
type DatasetState = {
  datasetId: string;
  revision: number;
  index: RetrievalVectorIndex;
  rollback?: Checkpoint;
};
type Snapshot = Corpus & { schemaVersion?: string; indexes?: DatasetState[] };
export type KnowledgeDataset = Corpus & { datasetId: string; state?: DatasetState };
export type KnowledgeFence = { expectedRevision: number; expectedStateDigest: string };
export type KnowledgeDocumentInput = {
  id?: string;
  title: string;
  source?: string;
  tags?: string[];
  content: string;
  format?: KnowledgeFormat;
};

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function snapshotPath() {
  return path.join(getObservabilityPaths().dataDir, "knowledge-base-snapshot.json");
}

function legacySnapshot(): Snapshot {
  const paths = getObservabilityPaths();
  return {
    documents: readKnowledgeJson(paths.knowledgeDocumentFile, () => [] as KnowledgeDocument[]),
    chunks: readKnowledgeJson(paths.knowledgeChunkFile, () => [] as KnowledgeChunkRecord[]),
  };
}

function isSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Snapshot;
  return Array.isArray(candidate.documents) && Array.isArray(candidate.chunks);
}

function assertReadable(snapshot: Snapshot) {
  if (!isSnapshot(snapshot)) throw new KnowledgeIndexError("Invalid knowledge snapshot; corpus retained.", 409);
  // Unknown upgrades are rejected outside durable-store recovery: never quarantine
  // or downgrade a well-formed future schema just because this reader is older.
  if (snapshot.schemaVersion !== undefined && snapshot.schemaVersion !== SCHEMA_VERSION) {
    throw new KnowledgeIndexError("Unsupported knowledge index schema; corpus retained.", 409);
  }
  if (snapshot.indexes !== undefined && (!Array.isArray(snapshot.indexes)
    || snapshot.indexes.some((state) => !state || !Number.isSafeInteger(state.revision)
      || state.revision < 1 || !isRetrievalVectorIndex(state.index)))) {
    throw new KnowledgeIndexError("Invalid knowledge index metadata; corpus retained.", 409);
  }
  if (snapshot.schemaVersion === SCHEMA_VERSION && !Array.isArray(snapshot.indexes)) {
    throw new KnowledgeIndexError("Missing knowledge index metadata; corpus retained.", 409);
  }
  const datasetIds = new Set<string>();
  for (const state of snapshot.indexes ?? []) {
    if (typeof state.datasetId !== "string" || datasetIds.has(normalizeDatasetId(state.datasetId))) {
      throw new KnowledgeIndexError("Invalid dataset index ownership; corpus retained.", 409);
    }
    datasetIds.add(state.datasetId);
  }
  const documentIds = new Set<string>();
  for (const document of snapshot.documents) {
    if (!document || typeof document.id !== "string" || typeof document.title !== "string"
      || typeof document.content !== "string" || !Array.isArray(document.tags)
      || document.tags.some((tag) => typeof tag !== "string")
      || typeof document.updatedAt !== "string" || documentIds.has(document.id)) {
      throw new KnowledgeIndexError("Invalid knowledge document; corpus retained.", 409);
    }
    normalizeDatasetId(document.datasetId);
    documentIds.add(document.id);
  }
  const chunkIds = new Set<string>();
  for (const chunk of snapshot.chunks) {
    if (!chunk || typeof chunk.id !== "string" || typeof chunk.content !== "string"
      || typeof chunk.title !== "string" || !Array.isArray(chunk.tags)
      || chunk.tags.some((tag) => typeof tag !== "string")
      || !Array.isArray(chunk.sectionPath) || chunk.sectionPath.some((part) => typeof part !== "string")
      || !Number.isSafeInteger(chunk.order) || chunk.order < 1
      || !Number.isFinite(chunk.charCount) || !Number.isFinite(chunk.tokenEstimate)
      || chunkIds.has(chunk.id)
      || !snapshot.documents.some((document) => document.id === chunk.documentId
        && normalizeDatasetId(document.datasetId) === normalizeDatasetId(chunk.datasetId))) {
      throw new KnowledgeIndexError("Invalid knowledge chunk lineage; corpus retained.", 409);
    }
    chunkIds.add(chunk.id);
  }
}

function selectDataset(snapshot: Snapshot, datasetId: string): KnowledgeDataset {
  return {
    datasetId,
    documents: snapshot.documents.filter((document) => normalizeDatasetId(document.datasetId) === datasetId),
    chunks: snapshot.chunks.filter((chunk) => normalizeDatasetId(chunk.datasetId) === datasetId),
    state: snapshot.indexes?.find((state) => state.datasetId === datasetId),
  };
}

export function vectorChunks(chunks: KnowledgeChunkRecord[]) {
  return chunks.map((chunk) => ({
    chunkId: chunk.id, title: chunk.title, source: chunk.source,
    sectionPath: chunk.sectionPath, tags: chunk.tags, content: chunk.content,
    order: chunk.order, charCount: chunk.charCount,
  }));
}

export function knowledgeDatasetVectorIndex(dataset: KnowledgeDataset) {
  if (!dataset.state) return buildRetrievalVectorIndex(vectorChunks(dataset.chunks));
  const index = dataset.state.index;
  if (index.chunkSignature !== buildChunkSignature(vectorChunks(dataset.chunks))
    || index.items.length !== dataset.chunks.length
    || index.items.some((item, position) => item.chunkId !== dataset.chunks[position].id)) {
    throw new KnowledgeIndexError("Knowledge index does not match corpus; explicit repair required.", 409);
  }
  return index;
}

export function readKnowledgeDataset(datasetId = DEFAULT_DATASET_ID) {
  datasetId = normalizeDatasetId(datasetId);
  const snapshot = readKnowledgeJson(snapshotPath(), legacySnapshot);
  assertReadable(snapshot);
  const dataset = selectDataset(snapshot, datasetId);
  knowledgeDatasetVectorIndex(dataset);
  return dataset;
}

export function knowledgeIndexMetadata(dataset: KnowledgeDataset) {
  return {
    datasetId: dataset.datasetId,
    revision: dataset.state?.revision ?? 0,
    stateDigest: digest({ datasetId: dataset.datasetId, documents: dataset.documents,
      chunks: dataset.chunks, state: dataset.state }),
    parserRevisions: [...new Set(dataset.documents.map((document) => document.parserRevision ?? "legacy-unversioned"))].sort(),
    indexRevision: dataset.state?.index.indexRevision ?? "legacy-unversioned",
    rollbackId: dataset.state?.rollback?.id ?? null,
  };
}

function checkFence(dataset: KnowledgeDataset, fence: KnowledgeFence) {
  const metadata = knowledgeIndexMetadata(dataset);
  if (!Number.isSafeInteger(fence.expectedRevision) || fence.expectedRevision !== metadata.revision
    || fence.expectedStateDigest !== metadata.stateDigest) {
    throw new KnowledgeIndexError("Stale knowledge index preview; refresh before applying.", 409);
  }
}

function commitDataset(snapshot: Snapshot, dataset: KnowledgeDataset, corpus: Corpus,
  rollback?: Checkpoint, restoredIndex?: RetrievalVectorIndex) {
  const index = restoredIndex ?? buildRetrievalVectorIndex(vectorChunks(corpus.chunks));
  const state: DatasetState = {
    datasetId: dataset.datasetId, revision: (dataset.state?.revision ?? 0) + 1, index,
    ...(rollback ? { rollback } : {}),
  };
  const next: Snapshot = {
    ...snapshot, schemaVersion: SCHEMA_VERSION,
    documents: snapshot.documents.filter((document) => normalizeDatasetId(document.datasetId) !== dataset.datasetId).concat(corpus.documents),
    chunks: snapshot.chunks.filter((chunk) => normalizeDatasetId(chunk.datasetId) !== dataset.datasetId).concat(corpus.chunks),
    indexes: (snapshot.indexes ?? []).filter((entry) => entry.datasetId !== dataset.datasetId).concat(state),
  };
  assertReadable(next);
  knowledgeDatasetVectorIndex(selectDataset(next, dataset.datasetId));
  return next;
}

function mutateDataset(datasetId: string, mutate: (snapshot: Snapshot, dataset: KnowledgeDataset) => Snapshot) {
  datasetId = normalizeDatasetId(datasetId);
  const next = updateKnowledgeJson(snapshotPath(), legacySnapshot, (snapshot) => {
    assertReadable(snapshot);
    const dataset = selectDataset(snapshot, datasetId);
    knowledgeDatasetVectorIndex(dataset);
    return mutate(snapshot, dataset);
  }, assertReadable);
  return selectDataset(next, datasetId);
}

export function upsertKnowledgeDocuments(inputs: KnowledgeDocumentInput[], datasetId = DEFAULT_DATASET_ID) {
  if (!inputs.length) throw new KnowledgeIndexError("No documents supplied.");
  const imported: KnowledgeDocument[] = [];
  const dataset = mutateDataset(datasetId, (snapshot, current) => {
    let documents = current.documents.slice();
    let chunks = current.chunks.slice();
    for (const input of inputs) {
      if (!input.title?.trim() || typeof input.content !== "string" || !input.content.trim()) {
        throw new KnowledgeIndexError("title and content are required.");
      }
      const existing = input.id ? documents.find((document) => document.id === input.id) : undefined;
      if (input.id && !existing) throw new KnowledgeIndexError("Document not found in dataset.", 404);
      const now = new Date().toISOString();
      const inferredFormat = knowledgeFormat(input);
      const document: KnowledgeDocument = {
        id: existing?.id ?? `kb-doc-${randomUUID()}`, datasetId: current.datasetId,
        title: input.title.trim(), source: input.source?.trim() || undefined,
        tags: [...new Set((input.tags ?? []).flatMap((tag) => tag.split(",")).map((tag) => tag.trim()).filter(Boolean))],
        content: input.content,
        format: input.format ?? (inferredFormat === "csv" ? "csv" : existing?.format ?? inferredFormat),
        createdAt: existing?.createdAt ?? now, updatedAt: now, chunkCount: 0,
        charCount: input.content.length,
      };
      document.parserRevision = PARSER_REVISIONS[document.format!];
      const nextChunks = buildKnowledgeChunks(document);
      document.chunkCount = nextChunks.length;
      documents = documents.filter((entry) => entry.id !== document.id).concat(document);
      chunks = chunks.filter((entry) => entry.documentId !== document.id).concat(nextChunks);
      imported.push(document);
    }
    return commitDataset(snapshot, current, { documents, chunks });
  });
  return { documents: imported, dataset };
}

export function removeKnowledgeDocument(documentId: string, datasetId = DEFAULT_DATASET_ID) {
  let deleted = false;
  mutateDataset(datasetId, (snapshot, dataset) => {
    if (!dataset.documents.some((document) => document.id === documentId)) return snapshot;
    deleted = true;
    return commitDataset(snapshot, dataset, {
      documents: dataset.documents.filter((document) => document.id !== documentId),
      chunks: dataset.chunks.filter((chunk) => chunk.documentId !== documentId),
    });
  });
  return deleted;
}

function rebuild(dataset: KnowledgeDataset): Corpus {
  const chunks: KnowledgeChunkRecord[] = [];
  const documents = dataset.documents.map((document) => {
    const format = knowledgeFormat(document);
    const next = { ...document, datasetId: dataset.datasetId, format, parserRevision: PARSER_REVISIONS[format] };
    const parsed = buildKnowledgeChunks(next);
    chunks.push(...parsed);
    return { ...next, chunkCount: parsed.length, charCount: next.content.length };
  });
  return { documents, chunks };
}

function preview(dataset: KnowledgeDataset, corpus: Corpus) {
  const index = buildRetrievalVectorIndex(vectorChunks(corpus.chunks));
  return {
    ...knowledgeIndexMetadata(dataset),
    targetParserRevisions: [...new Set(corpus.documents.map((document) => document.parserRevision))].sort(),
    targetIndexRevision: index.indexRevision,
    previewDigest: digest({ datasetId: dataset.datasetId, corpus, indexRevision: index.indexRevision,
      chunkSignature: index.chunkSignature, items: index.items }),
    documentCount: corpus.documents.length, chunkCount: corpus.chunks.length,
    changed: digest({ documents: dataset.documents, chunks: dataset.chunks }) !== digest(corpus)
      || !dataset.state,
  };
}

export function previewKnowledgeReindex(datasetId = DEFAULT_DATASET_ID) {
  const dataset = readKnowledgeDataset(datasetId);
  return preview(dataset, rebuild(dataset));
}

export function applyKnowledgeReindex(input: KnowledgeFence & { datasetId?: string; previewDigest: string }) {
  const dataset = mutateDataset(input.datasetId ?? DEFAULT_DATASET_ID, (snapshot, current) => {
    checkFence(current, input);
    const corpus = rebuild(current);
    const candidate = preview(current, corpus);
    if (input.previewDigest !== candidate.previewDigest) {
      throw new KnowledgeIndexError("Re-index preview does not match current parser output.", 409);
    }
    return commitDataset(snapshot, current, corpus, {
      id: randomUUID(), documents: current.documents, chunks: current.chunks, index: current.state?.index,
      digest: digest({ documents: current.documents, chunks: current.chunks, index: current.state?.index }),
    });
  });
  return knowledgeIndexMetadata(dataset);
}

export function rollbackKnowledgeReindex(input: KnowledgeFence & { datasetId?: string; rollbackId: string }) {
  const dataset = mutateDataset(input.datasetId ?? DEFAULT_DATASET_ID, (snapshot, current) => {
    checkFence(current, input);
    const previous = current.state?.rollback;
    if (!previous || input.rollbackId !== previous.id) {
      throw new KnowledgeIndexError("Re-index rollback is unavailable or stale.", 409);
    }
    if (!Array.isArray(previous.documents) || !Array.isArray(previous.chunks)
      || previous.digest !== digest({ documents: previous.documents, chunks: previous.chunks, index: previous.index })
      || previous.documents.some((document) => normalizeDatasetId(document.datasetId) !== current.datasetId)
      || previous.chunks.some((chunk) => normalizeDatasetId(chunk.datasetId) !== current.datasetId)) {
      throw new KnowledgeIndexError("Re-index rollback integrity check failed; corpus retained.", 409);
    }
    return commitDataset(snapshot, current, previous, undefined, previous.index);
  });
  return knowledgeIndexMetadata(dataset);
}
