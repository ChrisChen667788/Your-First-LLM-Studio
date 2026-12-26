import { createHash } from "node:crypto";
import type {
  EnterpriseEmbeddingSpaceIdentity,
  EnterpriseRetrievalMigrationSummary,
} from "@/features/retrieval/contracts";

export type EmbeddingSpaceDescriptor = EnterpriseEmbeddingSpaceIdentity;

function normalizeEndpoint(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Embedding endpoint must be an absolute HTTP(S) URL.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Embedding endpoint must use HTTP(S) without credentials, query, or fragment.");
  }
  url.pathname = url.pathname.replace(/\/+$/u, "").replace(/\/embeddings$/u, "");
  return `${url.origin}${url.pathname}`;
}

export function createEmbeddingSpaceDescriptor(input: {
  endpoint: string;
  model: string;
  dimensions: number;
  revision: string;
}): EmbeddingSpaceDescriptor {
  const endpoint = normalizeEndpoint(input.endpoint);
  const model = input.model.trim();
  const revision = input.revision.trim();
  if (!model || model.length > 256 || /[\u0000-\u001f\u007f]/u.test(model)) {
    throw new Error("Embedding model identity is invalid.");
  }
  if (!revision || revision.length > 128 || /[\u0000-\u001f\u007f]/u.test(revision)) {
    throw new Error("Embedding revision must be a non-empty, bounded identifier.");
  }
  if (!Number.isSafeInteger(input.dimensions) || input.dimensions < 1 || input.dimensions > 65_536) {
    throw new Error("Embedding dimensions must be an integer from 1 to 65536.");
  }
  const identity = { endpoint, model, dimensions: input.dimensions, revision };
  const digest = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
  return { ...identity, digest };
}

export function summarizeEmbeddingMigration(input: {
  activeDigest: string;
  totalRows: number;
  activeRows: number;
}): EnterpriseRetrievalMigrationSummary {
  const totalRows = Math.max(0, Math.floor(input.totalRows));
  const activeRows = Math.min(totalRows, Math.max(0, Math.floor(input.activeRows)));
  return {
    status: totalRows === activeRows ? "ready" as const : "reindex-required" as const,
    activeDigest: input.activeDigest,
    totalRows,
    activeRows,
    staleRows: totalRows - activeRows,
  };
}
