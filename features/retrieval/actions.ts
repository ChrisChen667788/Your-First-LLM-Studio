import type {
  AgentKnowledgeDocument,
  AgentRetrievalEvidenceMode,
  AgentRetrievalScope,
  AgentRetrievalSourcePreference,
} from "@/lib/agent/types";
import type {
  RetrievalEditor,
  RetrievalPathInspection,
  RetrievalQueryResponse,
  RetrievalQueryReplaySummary,
  RetrievalSnapshot,
  RetrievalAccess,
  RetrievalIndexPreview,
  RetrievalIndexState,
} from "@/features/retrieval/contracts";

const RETRIEVAL_API = "/api/retrieval";

function accessHeaders(access?: RetrievalAccess) {
  return { "Content-Type": "application/json", ...(access ? { "x-retrieval-dataset": access.datasetId } : {}), ...(access?.datasetKey ? { "x-retrieval-dataset-key": access.datasetKey } : {}) };
}

async function readPayload<T>(response: Response, fallback: string) {
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || fallback);
  return payload;
}

export async function loadRetrievalSnapshot(documentId?: string, access?: RetrievalAccess) {
  const query = documentId ? `?documentId=${encodeURIComponent(documentId)}` : "";
  const response = await fetch(`${RETRIEVAL_API}${query}`, { cache: "no-store", headers: accessHeaders(access) });
  return readPayload<RetrievalSnapshot>(response, "Failed to load retrieval workspace.");
}

export async function saveRetrievalDocument(editor: RetrievalEditor, access?: RetrievalAccess) {
  const response = await fetch(RETRIEVAL_API, {
    method: "POST",
    headers: accessHeaders(access),
    body: JSON.stringify({
      id: editor.id,
      title: editor.title,
      source: editor.source,
      tags: editor.tagsText,
      content: editor.content,
    }),
  });
  return readPayload<{ ok: true; document: AgentKnowledgeDocument }>(
    response,
    "Failed to save knowledge document.",
  );
}

export async function inspectRetrievalPath(input: {
  path: string;
  recursive: boolean;
  tags: string;
}, access?: RetrievalAccess) {
  const response = await fetch(RETRIEVAL_API, {
    method: "POST",
    headers: accessHeaders(access),
    body: JSON.stringify({ ...input, importMode: "path-probe" }),
  });
  return readPayload<{
    ok: true;
    inspection: RetrievalPathInspection;
    supportedExtensions: string[];
  }>(response, "Failed to inspect retrieval path.");
}

export async function importRetrievalPath(input: {
  path: string;
  recursive: boolean;
  tags: string;
}, access?: RetrievalAccess) {
  const response = await fetch(RETRIEVAL_API, {
    method: "POST",
    headers: accessHeaders(access),
    body: JSON.stringify({ ...input, importMode: "path" }),
  });
  return readPayload<{
    ok: true;
    importedCount: number;
    importedDocuments: AgentKnowledgeDocument[];
    inspection: RetrievalPathInspection;
    supportedExtensions: string[];
  }>(response, "Failed to import retrieval path.");
}

export async function deleteRetrievalDocument(id: string, access?: RetrievalAccess) {
  const response = await fetch(`${RETRIEVAL_API}?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: accessHeaders(access),
  });
  return readPayload<{ ok: true; id: string }>(
    response,
    "Failed to delete knowledge document.",
  );
}

export async function runRetrievalProbe(input: {
  query: string;
  scope: AgentRetrievalScope;
  sourcePreference: AgentRetrievalSourcePreference;
  evidenceMode: AgentRetrievalEvidenceMode;
}, access?: RetrievalAccess) {
  const response = await fetch(`${RETRIEVAL_API}/query`, {
    method: "POST",
    headers: accessHeaders(access),
    body: JSON.stringify({ ...input, topK: 6 }),
  });
  return readPayload<RetrievalQueryResponse>(response, "Retrieval probe failed.");
}

export async function loadRetrievalQueryReplay(limit = 12, access?: RetrievalAccess) {
  const response = await fetch(`${RETRIEVAL_API}/query?limit=${encodeURIComponent(String(limit))}`, {
    cache: "no-store",
    headers: accessHeaders(access),
  });
  return readPayload<RetrievalQueryReplaySummary>(
    response,
    "Failed to load retrieval query replay.",
  );
}

export async function previewRetrievalIndex(access: RetrievalAccess) {
  const response = await fetch(RETRIEVAL_API, { method: "POST", headers: accessHeaders(access), body: JSON.stringify({ action: "reindex-preview" }) });
  return (await readPayload<{ ok: true; preview: RetrievalIndexPreview }>(response, "Index preview failed.")).preview;
}

export async function mutateRetrievalIndex(access: RetrievalAccess, state: RetrievalIndexState, preview?: RetrievalIndexPreview) {
  const response = await fetch(RETRIEVAL_API, { method: "POST", headers: accessHeaders(access), body: JSON.stringify({
    action: preview ? "reindex-apply" : "reindex-rollback",
    expectedRevision: state.revision, expectedStateDigest: state.stateDigest,
    ...(preview ? { previewDigest: preview.previewDigest } : { rollbackId: state.rollbackId }),
  }) });
  return (await readPayload<{ ok: true; indexState: RetrievalIndexState }>(response, "Index update failed.")).indexState;
}
