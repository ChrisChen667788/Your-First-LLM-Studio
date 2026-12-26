import { createHash } from "node:crypto";

export const CONNECTOR_INDEX_LIFECYCLE_SCHEMA_VERSION =
  "retrieval.connector-index-lifecycle.v1" as const;

export type CorpusRevision = {
  id: string;
  parentId: string | null;
  connectorId: string;
  parserVersion: string;
  documentIds: string[];
  deletedDocumentIds: string[];
  indexVersion: string;
  state: "staged" | "active" | "rolled-back";
};

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function evaluateConnectorIndexLifecycle(input: {
  revisions: CorpusRevision[];
  activeRevisionId: string;
  indexedDocumentIds: string[];
}) {
  const active = input.revisions.find((revision) => revision.id === input.activeRevisionId) || null;
  const revisionIds = new Set(input.revisions.map((revision) => revision.id));
  const revisionsById = new Map(input.revisions.map((revision) => [revision.id, revision]));
  const indexedIds = new Set(input.indexedDocumentIds);
  const activeDocumentIds = new Set(active?.documentIds || []);
  const parentChainAcyclic = input.revisions.every((revision) => {
    const visited = new Set<string>();
    let current: CorpusRevision | undefined = revision;
    while (current) {
      if (visited.has(current.id)) return false;
      visited.add(current.id);
      current = current.parentId ? revisionsById.get(current.parentId) : undefined;
    }
    return true;
  });
  const checks = {
    uniqueRevisionIds: revisionIds.size === input.revisions.length && input.revisions.every((revision) => Boolean(revision.id.trim())),
    activeRevisionExists: Boolean(active && active.state === "active"),
    singleActiveRevision: input.revisions.filter((revision) => revision.state === "active").length === 1,
    parentChainResolvable: input.revisions.every(
      (revision) => revision.parentId === null || revisionIds.has(revision.parentId),
    ),
    parentChainAcyclic,
    parentConnectorConsistent: input.revisions.every((revision) => !revision.parentId ||
      revisionsById.get(revision.parentId)?.connectorId === revision.connectorId),
    parserVersionPinned: input.revisions.every((revision) => Boolean(revision.parserVersion.trim())),
    indexVersionPinned: input.revisions.every((revision) => Boolean(revision.indexVersion.trim())),
    uniqueDocumentIds: input.revisions.every((revision) => new Set(revision.documentIds).size === revision.documentIds.length &&
      new Set(revision.deletedDocumentIds).size === revision.deletedDocumentIds.length),
    activeDeletionDisjoint: Boolean(active) && active!.deletedDocumentIds.every((documentId) => !activeDocumentIds.has(documentId)),
    deletionsPropagated:
      Boolean(active) &&
      active!.deletedDocumentIds.every((documentId) => !indexedIds.has(documentId)),
    activeDocumentsIndexed:
      Boolean(active) &&
      active!.documentIds.every((documentId) => indexedIds.has(documentId)),
    indexMatchesActiveRevision: Boolean(active) && indexedIds.size === input.indexedDocumentIds.length &&
      indexedIds.size === activeDocumentIds.size && [...indexedIds].every((documentId) => activeDocumentIds.has(documentId)),
    rollbackAvailable: Boolean(active?.parentId && revisionsById.get(active.parentId)?.connectorId === active.connectorId),
  };
  const withoutDigest = {
    activeRevisionId: input.activeRevisionId,
    checks,
    status: Object.values(checks).every(Boolean) ? "pass" as const : "hold" as const,
  };
  return { ...withoutDigest, lifecycleDigest: digest(withoutDigest) };
}

export function readConnectorIndexLifecycleEvidence() {
  const lifecycle = evaluateConnectorIndexLifecycle({
    activeRevisionId: "corpus-r2",
    indexedDocumentIds: ["doc-a", "doc-c"],
    revisions: [
      { id: "corpus-r1", parentId: null, connectorId: "fixture", parserVersion: "parser-1", documentIds: ["doc-a", "doc-b"], deletedDocumentIds: [], indexVersion: "hybrid-1", state: "staged" },
      { id: "corpus-r2", parentId: "corpus-r1", connectorId: "fixture", parserVersion: "parser-2", documentIds: ["doc-a", "doc-c"], deletedDocumentIds: ["doc-b"], indexVersion: "hybrid-2", state: "active" },
    ],
  });
  return {
    ok: true as const,
    schemaVersion: CONNECTOR_INDEX_LIFECYCLE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    sourceStatus: lifecycle.status,
    localStatus: lifecycle.status,
    productionStatus: "hold" as const,
    lifecycle,
    disclosure:
      "The reference corpus proves revision, parser/index pinning, deletion propagation and rollback semantics. Managed connector credentials and deployed-index reconciliation remain external evidence.",
  };
}
