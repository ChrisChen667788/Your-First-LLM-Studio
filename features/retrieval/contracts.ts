import { z } from "zod";
import type {
  AgentKnowledgeDocument,
  AgentRetrievalSummary,
} from "@/lib/agent/types";

export const ENTERPRISE_RETRIEVAL_ROUTE = {
  route: "/api/retrieval/enterprise",
  owner: "features/retrieval/enterprise-service",
  methods: ["GET", "POST"] as const,
  authority: "trusted-operator" as const,
  schemaVersion: "retrieval.enterprise-pgvector.v2",
  principal: "workspace-subject-groups" as const,
} as const;

export type EnterpriseRetrievalPrincipal = {
  workspaceId: string;
  subjectId: string;
  groupIds: string[];
};

export type EnterpriseDocumentContract = {
  id: string;
  title: string;
  content: string;
  source?: string;
  allowedSubjects?: string[];
  allowedGroups?: string[];
  metadata?: Record<string, unknown>;
};

export type EnterpriseEmbeddingSpaceIdentity = {
  endpoint: string;
  model: string;
  dimensions: number;
  revision: string;
  digest: string;
};

export type EnterpriseRetrievalMigrationSummary = {
  status: "ready" | "reindex-required";
  activeDigest: string;
  totalRows: number;
  activeRows: number;
  staleRows: number;
};

const retrievalIdentityField = z.string().trim().min(1).max(256)
  .refine((value) => !/[\u0000-\u001f\u007f]/u.test(value));

export const enterpriseRetrievalPrincipalSchema = z.object({
  workspaceId: retrievalIdentityField,
  subjectId: retrievalIdentityField,
  groupIds: z.array(retrievalIdentityField).max(256),
}).strict();

const enterpriseDocumentSchema = z.object({
  id: retrievalIdentityField.max(200),
  title: z.string().trim().min(1).max(512),
  content: z.string().min(1).max(1_900_000),
  source: z.string().max(2048).optional(),
  allowedSubjects: z.array(retrievalIdentityField).max(256).optional(),
  allowedGroups: z.array(retrievalIdentityField).max(256).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const enterpriseRetrievalRouteRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("migrate") }).strict(),
  z.object({ action: z.literal("migration-status") }).strict(),
  z.object({ action: z.literal("index"), document: enterpriseDocumentSchema }).strict(),
  z.object({
    action: z.literal("query"),
    query: z.string().trim().min(1).max(16_000),
    topK: z.number().int().min(1).max(20).optional(),
  }).strict(),
]);

export type EnterpriseRetrievalRouteRequest = z.infer<typeof enterpriseRetrievalRouteRequestSchema>;

export type RetrievalChunk = {
  id: string;
  documentId: string;
  title: string;
  source?: string;
  sectionPath: string[];
  order: number;
  content: string;
  charCount: number;
  tokenEstimate: number;
};

export type RetrievalSnapshot = {
  datasetId?: string;
  indexState?: RetrievalIndexState;
  documents: AgentKnowledgeDocument[];
  chunks: RetrievalChunk[];
  stats: {
    documentCount: number;
    chunkCount: number;
    avgChunkChars: number;
    avgChunkTokens: number;
  };
  workspaceRoot?: string;
  recommendedImportPaths?: string[];
};

export type RetrievalAccess = { datasetId: string; datasetKey?: string };
export type RetrievalIndexState = {
  datasetId: string;
  revision: number;
  stateDigest: string;
  parserRevisions: string[];
  indexRevision: string;
  rollbackId: string | null;
};
export type RetrievalIndexPreview = RetrievalIndexState & {
  targetParserRevisions: string[];
  targetIndexRevision: string;
  previewDigest: string;
  documentCount: number;
  chunkCount: number;
  changed: boolean;
};

export type RetrievalPathInspection = {
  path: string;
  kind: "file" | "directory" | "other";
  recursive: boolean;
  totalFiles: number;
  importableCount: number;
  skippedCount: number;
  previewFiles: string[];
  supportedExtensions?: string[];
};

export type RetrievalEditor = {
  id?: string;
  title: string;
  source: string;
  tagsText: string;
  content: string;
};

export type RetrievalQueryResponse = {
  ok: true;
  retrieval: AgentRetrievalSummary;
  replay: RetrievalQueryReplayEntry;
};

export type RetrievalCitationDiagnosticSeverity = "ok" | "watch" | "fail";

export type RetrievalCitationDiagnostic = {
  id: string;
  label: string;
  severity: RetrievalCitationDiagnosticSeverity;
  scope: "query" | "citation";
  citationLabel?: string;
  chunkId?: string;
  reason: string;
  detail: string;
};

export type RetrievalQueryReplayResult = {
  chunkId: string;
  documentId: string;
  title: string;
  source?: string;
  citationLabel: string;
  score: number;
  confidence: number;
  sectionPath: string[];
  matchedTerms?: string[];
  evidencePreview?: string;
};

export type RetrievalQueryReplayEntry = {
  id: string;
  datasetId?: string;
  createdAt: string;
  query: string;
  scope?: AgentRetrievalSummary["scope"];
  sourcePreference?: AgentRetrievalSummary["sourcePreference"];
  evidenceMode?: AgentRetrievalSummary["evidenceMode"];
  hitCount: number;
  lowConfidence: boolean;
  topScore: number;
  strategy?: AgentRetrievalSummary["strategy"];
  candidateCount?: number;
  vectorCandidateCount?: number;
  reranked?: boolean;
  embeddingModel?: string;
  indexGeneratedAt?: string;
  sourceBreakdown?: AgentRetrievalSummary["sourceBreakdown"];
  stageNotes?: string[];
  diagnostics: RetrievalCitationDiagnostic[];
  results: RetrievalQueryReplayResult[];
  retrieval: AgentRetrievalSummary;
};

export type RetrievalQueryReplaySummary = {
  ok: true;
  schemaVersion: "retrieval.query-replay.v1";
  generatedAt: string;
  path: string;
  entries: RetrievalQueryReplayEntry[];
  totals: {
    entryCount: number;
    replayableCount: number;
    diagnosticLabelCount: number;
    okLabelCount: number;
    watchLabelCount: number;
    failLabelCount: number;
    latestEntryId: string | null;
    latestQuery: string | null;
  };
};
