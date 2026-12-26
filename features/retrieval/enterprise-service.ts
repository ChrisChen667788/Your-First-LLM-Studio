import { Pool, type PoolClient } from "pg";
import { withTelemetrySpan } from "@/features/telemetry/trace-adapter";
import {
  createEmbeddingSpaceDescriptor,
  summarizeEmbeddingMigration,
} from "@/features/retrieval/embedding-space-contract";
import type {
  EnterpriseDocumentContract,
  EnterpriseRetrievalPrincipal,
} from "@/features/retrieval/contracts";

export const ENTERPRISE_RETRIEVAL_SCHEMA_VERSION =
  "retrieval.enterprise-pgvector.v2" as const;

type EnterpriseDocumentInput = EnterpriseDocumentContract;

let pool: Pool | null = null;
let poolConnectionString = "";

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function resolveEnterpriseRetrievalConfig() {
  const databaseUrl = process.env.ENTERPRISE_RAG_DATABASE_URL?.trim() || "";
  const embeddingBaseUrl =
    process.env.ENTERPRISE_RAG_EMBEDDING_BASE_URL?.trim() || "";
  const embeddingModel =
    process.env.ENTERPRISE_RAG_EMBEDDING_MODEL?.trim() || "";
  const embeddingRevision =
    process.env.ENTERPRISE_RAG_EMBEDDING_REVISION?.trim() || "default-v1";
  const configuredDimensions = process.env.ENTERPRISE_RAG_EMBEDDING_DIMENSIONS?.trim();
  const parsedDimensions = configuredDimensions ? Number(configuredDimensions) : 1024;
  const embeddingDimensions = Number.isSafeInteger(parsedDimensions) && parsedDimensions >= 1 && parsedDimensions <= 65_536
    ? parsedDimensions
    : 1024;
  const rerankerUrl = process.env.ENTERPRISE_RAG_RERANKER_URL?.trim() || "";
  const rerankerModel =
    process.env.ENTERPRISE_RAG_RERANKER_MODEL?.trim() || "";
  const blockers = [
    ...(!databaseUrl ? ["ENTERPRISE_RAG_DATABASE_URL is not configured."] : []),
    ...(!embeddingBaseUrl
      ? ["ENTERPRISE_RAG_EMBEDDING_BASE_URL is not configured."]
      : []),
    ...(!embeddingModel
      ? ["ENTERPRISE_RAG_EMBEDDING_MODEL is not configured."]
      : []),
    ...(configuredDimensions && embeddingDimensions !== parsedDimensions
      ? ["ENTERPRISE_RAG_EMBEDDING_DIMENSIONS must be an integer from 1 to 65536."]
      : []),
    ...(!rerankerUrl
      ? ["ENTERPRISE_RAG_RERANKER_URL is not configured."]
      : []),
    ...(!rerankerModel
      ? ["ENTERPRISE_RAG_RERANKER_MODEL is not configured."]
      : []),
  ];
  let embeddingSpace: ReturnType<typeof createEmbeddingSpaceDescriptor> | null = null;
  if (embeddingBaseUrl && embeddingModel) {
    try {
      embeddingSpace = createEmbeddingSpaceDescriptor({
        endpoint: embeddingBaseUrl,
        model: embeddingModel,
        dimensions: embeddingDimensions,
        revision: embeddingRevision,
      });
    } catch (error) {
      blockers.push(error instanceof Error ? error.message : "Embedding-space identity is invalid.");
    }
  }
  return {
    databaseUrl,
    embeddingBaseUrl,
    embeddingApiKey:
      process.env.ENTERPRISE_RAG_EMBEDDING_API_KEY?.trim() || "",
    embeddingModel,
    embeddingRevision,
    embeddingSpace,
    embeddingDimensions,
    rerankerUrl,
    rerankerApiKey:
      process.env.ENTERPRISE_RAG_RERANKER_API_KEY?.trim() || "",
    rerankerModel,
    blockers,
    ready: blockers.length === 0,
  };
}

function requireConfig() {
  const config = resolveEnterpriseRetrievalConfig();
  if (!config.ready) {
    throw Object.assign(
      new Error(`Enterprise Retrieval is not ready: ${config.blockers.join(" ")}`),
      { status: 503 },
    );
  }
  return config;
}

function requirePrincipal(principal: Partial<EnterpriseRetrievalPrincipal>) {
  const workspaceId = principal.workspaceId?.trim();
  const subjectId = principal.subjectId?.trim();
  if (!workspaceId || !subjectId) {
    throw Object.assign(
      new Error("Enterprise Retrieval requires workspace and subject identity."),
      { status: 401 },
    );
  }
  return {
    workspaceId,
    subjectId,
    groupIds: Array.from(
      new Set((principal.groupIds || []).map((value) => value.trim()).filter(Boolean)),
    ),
  };
}

function getPool(connectionString: string) {
  if (!pool || poolConnectionString !== connectionString) {
    void pool?.end();
    pool = new Pool({
      connectionString,
      max: positiveInteger(process.env.ENTERPRISE_RAG_DATABASE_POOL_SIZE, 6),
      application_name: "first-llm-enterprise-rag",
    });
    poolConnectionString = connectionString;
  }
  return pool;
}

async function withWorkspaceClient<T>(
  principalInput: Partial<EnterpriseRetrievalPrincipal>,
  runner: (client: PoolClient, principal: EnterpriseRetrievalPrincipal) => Promise<T>,
) {
  const config = requireConfig();
  const principal = requirePrincipal(principalInput);
  const client = await getPool(config.databaseUrl).connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('first_llm.workspace_id', $1, true)", [
      principal.workspaceId,
    ]);
    await client.query("SELECT set_config('first_llm.subject_id', $1, true)", [
      principal.subjectId,
    ]);
    await client.query("SELECT set_config('first_llm.group_ids', $1, true)", [
      principal.groupIds.join(","),
    ]);
    const result = await runner(client, principal);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function embeddingsUrl(baseUrl: string) {
  const normalized = baseUrl.replace(/\/$/, "");
  return normalized.endsWith("/embeddings")
    ? normalized
    : `${normalized}/embeddings`;
}

const MAX_SERVICE_REQUEST_BYTES = 2 * 1024 * 1024;
const MAX_SERVICE_RESPONSE_BYTES = 8 * 1024 * 1024;
const SERVICE_REQUEST_TIMEOUT_MS = 60_000;

function configuredServiceUrl(value: string, label: string) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} URL must be an absolute HTTP(S) URL.`);
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      `${label} URL must use HTTP(S) without embedded credentials, query, or fragment.`,
    );
  }
  return parsed.toString();
}

async function readBoundedResponseText(
  response: Response,
  label: string,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";

  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_SERVICE_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new Error(
        `${label} response exceeded ${MAX_SERVICE_RESPONSE_BYTES} bytes.`,
      );
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function requestConfiguredServiceJson<T>(input: {
  url: string;
  label: string;
  apiKey?: string;
  body: Record<string, unknown>;
}): Promise<T> {
  const url = configuredServiceUrl(input.url, input.label);
  const body = JSON.stringify(input.body);
  if (Buffer.byteLength(body, "utf8") > MAX_SERVICE_REQUEST_BYTES) {
    throw new Error(
      `${input.label} request exceeded ${MAX_SERVICE_REQUEST_BYTES} bytes.`,
    );
  }

  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(SERVICE_REQUEST_TIMEOUT_MS),
    headers: {
      "Content-Type": "application/json",
      ...(input.apiKey ? { Authorization: `Bearer ${input.apiKey}` } : {}),
    },
    body,
  });
  const text = await readBoundedResponseText(response, input.label);
  if (!response.ok) {
    throw new Error(
      `${input.label} failed (${response.status}): ${text.slice(0, 512)}`,
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${input.label} returned invalid JSON.`);
  }
}

async function embedTexts(texts: string[]) {
  const config = requireConfig();
  const payload = await requestConfiguredServiceJson<{
    data?: Array<{ index?: number; embedding?: unknown }>;
  }>({
    url: embeddingsUrl(config.embeddingBaseUrl),
    label: "Embedding provider",
    apiKey: config.embeddingApiKey,
    body: { model: config.embeddingModel, input: texts },
  });
  const vectors = (payload.data || [])
    .sort((left, right) => (left.index || 0) - (right.index || 0))
    .map((entry) =>
      Array.isArray(entry.embedding)
        ? entry.embedding.map((value) => Number(value))
        : [],
    );
  if (
    vectors.length !== texts.length ||
    vectors.some(
      (vector) =>
        vector.length !== config.embeddingDimensions ||
        vector.some((value) => !Number.isFinite(value)),
    )
  ) {
    throw new Error(
      `Embedding provider did not return ${texts.length} vectors with ${config.embeddingDimensions} dimensions.`,
    );
  }
  return vectors;
}

function vectorLiteral(vector: number[]) {
  return `[${vector.join(",")}]`;
}

export function chunkEnterpriseDocument(content: string) {
  const paragraphs = content
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((value) => value.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const paragraph of paragraphs) {
    if (current && current.length + paragraph.length + 2 > 1_200) {
      chunks.push(current);
      current = current.slice(-160);
    }
    current = [current, paragraph].filter(Boolean).join("\n\n");
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function migrateEnterpriseRetrieval() {
  const config = requireConfig();
  const client = await getPool(config.databaseUrl).connect();
  try {
    await client.query("CREATE EXTENSION IF NOT EXISTS vector");
    await client.query("CREATE SCHEMA IF NOT EXISTS first_llm_rag");
    await client.query(`
      CREATE TABLE IF NOT EXISTS first_llm_rag.chunks (
        id text PRIMARY KEY,
        workspace_id text NOT NULL,
        document_id text NOT NULL,
        title text NOT NULL,
        source text,
        content text NOT NULL,
        embedding vector NOT NULL,
        embedding_space_digest text,
        allowed_subjects text[] NOT NULL DEFAULT '{}',
        allowed_groups text[] NOT NULL DEFAULT '{}',
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query("ALTER TABLE first_llm_rag.chunks ALTER COLUMN embedding TYPE vector USING embedding::vector");
    await client.query("ALTER TABLE first_llm_rag.chunks ADD COLUMN IF NOT EXISTS embedding_space_digest text");
    await client.query("DROP INDEX IF EXISTS first_llm_rag_chunks_embedding_hnsw_idx");
    const activeDigest = config.embeddingSpace!.digest;
    const activeIndexName = config.embeddingDimensions <= 2_000
      ? `first_llm_rag_chunks_embedding_${activeDigest.slice(0, 12)}_hnsw_idx`
      : null;
    if (activeIndexName) {
      await client.query(
        `CREATE INDEX IF NOT EXISTS ${activeIndexName} ON first_llm_rag.chunks USING hnsw (embedding vector_cosine_ops) WHERE embedding_space_digest = '${activeDigest}'`,
      );
    }
    await client.query(
      "CREATE INDEX IF NOT EXISTS first_llm_rag_chunks_workspace_idx ON first_llm_rag.chunks(workspace_id, document_id)",
    );
    await client.query(
      "CREATE INDEX IF NOT EXISTS first_llm_rag_chunks_lexical_gin_idx ON first_llm_rag.chunks USING gin (to_tsvector('simple', content))",
    );
    await client.query(
      "ALTER TABLE first_llm_rag.chunks ENABLE ROW LEVEL SECURITY",
    );
    await client.query(
      "ALTER TABLE first_llm_rag.chunks FORCE ROW LEVEL SECURITY",
    );
    await client.query("DROP POLICY IF EXISTS first_llm_rag_acl ON first_llm_rag.chunks");
    await client.query(`
      CREATE POLICY first_llm_rag_acl ON first_llm_rag.chunks
      USING (
        workspace_id = current_setting('first_llm.workspace_id', true)
        AND (
          cardinality(allowed_subjects) = 0
          OR current_setting('first_llm.subject_id', true) = ANY(allowed_subjects)
          OR allowed_groups && string_to_array(current_setting('first_llm.group_ids', true), ',')
        )
      )
      WITH CHECK (
        workspace_id = current_setting('first_llm.workspace_id', true)
      )
    `);
    return {
      ok: true as const,
      schemaVersion: ENTERPRISE_RETRIEVAL_SCHEMA_VERSION,
      vectorDimensions: config.embeddingDimensions,
      embeddingSpaceDigest: activeDigest,
      activeSpaceIndex: activeIndexName || "exact-scan",
      rls: true,
    };
  } finally {
    client.release();
  }
}

export async function indexEnterpriseDocument(input: {
  principal: Partial<EnterpriseRetrievalPrincipal>;
  document: EnterpriseDocumentInput;
}) {
  const chunks = chunkEnterpriseDocument(input.document.content);
  if (!input.document.id.trim() || !input.document.title.trim() || !chunks.length) {
    throw Object.assign(new Error("Document id, title, and content are required."), {
      status: 400,
    });
  }
  return withTelemetrySpan(
    "retrieval.enterprise.index",
    {
      "retrieval.workspace.id": input.principal.workspaceId || "missing",
      "retrieval.document.id": input.document.id,
      "retrieval.chunk.count": chunks.length,
    },
    async () => {
      const config = requireConfig();
      const vectors = await embedTexts(chunks);
      return withWorkspaceClient(input.principal, async (client, principal) => {
        await client.query(
          "DELETE FROM first_llm_rag.chunks WHERE workspace_id = $1 AND document_id = $2",
          [principal.workspaceId, input.document.id],
        );
        for (let index = 0; index < chunks.length; index += 1) {
          await client.query(
            `INSERT INTO first_llm_rag.chunks (
              id, workspace_id, document_id, title, source, content, embedding,
              embedding_space_digest, allowed_subjects, allowed_groups, metadata
            ) VALUES ($1,$2,$3,$4,$5,$6,$7::vector,$8,$9,$10,$11::jsonb)`,
            [
              `${input.document.id}:chunk:${index + 1}`,
              principal.workspaceId,
              input.document.id,
              input.document.title,
              input.document.source || null,
              chunks[index],
              vectorLiteral(vectors[index]),
              config.embeddingSpace!.digest,
              input.document.allowedSubjects || [],
              input.document.allowedGroups || [],
              JSON.stringify(input.document.metadata || {}),
            ],
          );
        }
        const migrationResult = await client.query<{ total: string; active: string }>(
          `SELECT count(*)::text AS total,
                  count(*) FILTER (WHERE embedding_space_digest = $1)::text AS active
           FROM first_llm_rag.chunks
           WHERE workspace_id = current_setting('first_llm.workspace_id', true)`,
          [config.embeddingSpace!.digest],
        );
        const migration = summarizeEmbeddingMigration({
          activeDigest: config.embeddingSpace!.digest,
          totalRows: Number(migrationResult.rows[0]?.total || 0),
          activeRows: Number(migrationResult.rows[0]?.active || 0),
        });
        return {
          ok: true as const,
          documentId: input.document.id,
          workspaceId: principal.workspaceId,
          chunks: chunks.length,
          migration,
        };
      });
    },
  );
}

async function rerank(query: string, documents: string[]) {
  const config = requireConfig();
  const payload = await requestConfiguredServiceJson<{
    results?: Array<{ index?: number; relevance_score?: number; score?: number }>;
    scores?: number[];
  }>({
    url: config.rerankerUrl,
    label: "Cross-encoder reranker",
    apiKey: config.rerankerApiKey,
    body: {
      model: config.rerankerModel,
      query,
      documents,
      top_n: documents.length,
    },
  });
  if (Array.isArray(payload.results)) {
    return payload.results.map((entry) => ({
      index: Number(entry.index),
      score: Number(entry.relevance_score ?? entry.score ?? 0),
    }));
  }
  if (Array.isArray(payload.scores)) {
    return payload.scores.map((score, index) => ({ index, score }));
  }
  throw new Error("Cross-encoder reranker returned an unsupported response shape.");
}

export async function searchEnterpriseRetrieval(input: {
  principal: Partial<EnterpriseRetrievalPrincipal>;
  query: string;
  topK?: number;
}) {
  const query = input.query.trim();
  if (!query) throw Object.assign(new Error("query is required."), { status: 400 });
  const topK = Math.max(1, Math.min(input.topK || 6, 20));
  const config = requireConfig();
  const principal = requirePrincipal(input.principal);
  return withTelemetrySpan(
    "retrieval.enterprise.query",
    {
      "retrieval.workspace.id": input.principal.workspaceId || "missing",
      "retrieval.top_k": topK,
      "retrieval.acl.enabled": true,
    },
    async () => {
      const migration = await withWorkspaceClient(principal, async (client) => {
        const result = await client.query<{ total: string; active: string }>(
          `SELECT count(*)::text AS total,
                  count(*) FILTER (WHERE embedding_space_digest = $1)::text AS active
           FROM first_llm_rag.chunks
           WHERE workspace_id = current_setting('first_llm.workspace_id', true)`,
          [config.embeddingSpace!.digest],
        );
        return summarizeEmbeddingMigration({
          activeDigest: config.embeddingSpace!.digest,
          totalRows: Number(result.rows[0]?.total || 0),
          activeRows: Number(result.rows[0]?.active || 0),
        });
      });
      if (migration.staleRows > 0) {
        throw Object.assign(
          new Error(`Embedding space changed; reindex ${migration.staleRows} stale chunks in this workspace before querying.`),
          { status: 409, code: "EMBEDDING_SPACE_MIGRATION_REQUIRED", migration },
        );
      }
      const [queryVector] = await embedTexts([query]);
      const candidates = await withWorkspaceClient(
        principal,
        async (client) => {
          const result = await client.query<{
            id: string;
            documentId: string;
            title: string;
            source: string | null;
            content: string;
            vectorScore: number;
            lexicalScore: number;
          }>(
            `SELECT id, document_id AS "documentId", title, source, content,
                    1 - (embedding <=> $1::vector) AS "vectorScore",
                    ts_rank_cd(to_tsvector('simple', content), plainto_tsquery('simple', $3)) AS "lexicalScore"
             FROM first_llm_rag.chunks
             WHERE workspace_id = current_setting('first_llm.workspace_id', true)
               AND embedding_space_digest = $2
             ORDER BY ((1 - (embedding <=> $1::vector)) * 0.75 +
                       ts_rank_cd(to_tsvector('simple', content), plainto_tsquery('simple', $3)) * 0.25) DESC
             LIMIT $4`,
            [vectorLiteral(queryVector), config.embeddingSpace!.digest, query, Math.max(topK * 4, 20)],
          );
          return result.rows;
        },
      );
      if (!candidates.length) {
        return { ok: true as const, query, results: [], citations: [] };
      }
      const scores = await rerank(
        query,
        candidates.map((candidate) => candidate.content),
      );
      const ranked = scores
        .filter(
          (entry) =>
            Number.isInteger(entry.index) && candidates[entry.index] && Number.isFinite(entry.score),
        )
        .sort((left, right) => right.score - left.score)
        .slice(0, topK)
        .map((entry, index) => {
          const candidate = candidates[entry.index];
          return {
            ...candidate,
            citation: `ER${index + 1}`,
            rerankScore: entry.score,
          };
        });
      return {
        ok: true as const,
        schemaVersion: ENTERPRISE_RETRIEVAL_SCHEMA_VERSION,
        query,
        strategy: "pgvector-hybrid-cross-encoder" as const,
        aclEnforced: true,
        results: ranked,
        citations: ranked.map((result) => ({
          label: result.citation,
          documentId: result.documentId,
          title: result.title,
          source: result.source,
        })),
      };
    },
  );
}

export function readEnterpriseRetrievalReadModel() {
  const config = resolveEnterpriseRetrievalConfig();
  return {
    ok: true as const,
    schemaVersion: ENTERPRISE_RETRIEVAL_SCHEMA_VERSION,
    status: config.ready ? ("configured" as const) : ("blocked" as const),
    capabilities: {
      vectorStore: "pgvector",
      embeddings: config.embeddingModel || null,
      embeddingSpace: config.embeddingSpace ? {
        digest: config.embeddingSpace.digest,
        model: config.embeddingSpace.model,
        dimensions: config.embeddingSpace.dimensions,
        revision: config.embeddingSpace.revision,
      } : null,
      hybridSearch: true,
      reranker: config.rerankerModel || null,
      citations: true,
      acl: "postgres-rls-subject-groups",
    },
    checks: {
      databaseConfigured: Boolean(config.databaseUrl),
      embeddingConfigured: Boolean(
        config.embeddingBaseUrl && config.embeddingModel,
      ),
      rerankerConfigured: Boolean(config.rerankerUrl && config.rerankerModel),
    },
    blockers: config.blockers,
  };
}

export async function readEnterpriseRetrievalMigrationStatus(
  principalInput: Partial<EnterpriseRetrievalPrincipal>,
) {
  const config = requireConfig();
  const migration = await withWorkspaceClient(principalInput, async (client) => {
    const result = await client.query<{ total: string; active: string }>(
      `SELECT count(*)::text AS total,
              count(*) FILTER (WHERE embedding_space_digest = $1)::text AS active
       FROM first_llm_rag.chunks
       WHERE workspace_id = current_setting('first_llm.workspace_id', true)`,
      [config.embeddingSpace!.digest],
    );
    return summarizeEmbeddingMigration({
      activeDigest: config.embeddingSpace!.digest,
      totalRows: Number(result.rows[0]?.total || 0),
      activeRows: Number(result.rows[0]?.active || 0),
    });
  });
  return { ok: true as const, schemaVersion: ENTERPRISE_RETRIEVAL_SCHEMA_VERSION, migration };
}
