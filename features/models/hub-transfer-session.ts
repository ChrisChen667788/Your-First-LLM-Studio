import { createHash, randomUUID } from "crypto";
import { readArtifactHttp } from "./artifact-http";
import os from "os";
import { statSync } from "node:fs";
import { assertModelFilesReady, canonicalDestination, fileStamp, storageIdentity } from "./transfer-integrity";
import path from "path";
import {
  readJsonFileDurably,
  updateJsonFileDurably,
} from "@/features/persistence/durable-json-file";
import { withDurableFileLock } from "@/features/persistence/durable-json-store";
import {
  createModelAcquisitionJob,
  sha256File,
  readModelAcquisitionRegistry,
  runModelAcquisitionTransferStep,
  updateModelAcquisitionJob,
} from "@/features/models/model-acquisition";

export const HUB_TRANSFER_SESSION_SCHEMA_VERSION = "models.hub-transfer-session.v2" as const;
export const HUB_TRANSFER_RECEIPT_SCHEMA_VERSION = "models.hub-transfer-receipt.v1" as const;

type HubProvider = "hugging-face" | "modelscope";
type HubAuthentication = {
  mode: "anonymous" | "bearer";
  tokenConfigured: boolean;
  verified: boolean;
  endpoint?: string;
  subjectDigest?: string;
};
type HubFile = {
  path: string;
  size: number | null;
  oid?: string;
  expectedSha256?: string;
  url: string;
  jobId?: string;
  attempts?: number;
  lastError?: string;
  nextRetryAt?: string;
};
type HubSession = {
  id: string;
  provider: HubProvider;
  repository: string;
  revision: string;
  requestedRevision?: string;
  resolvedRevision?: string;
  destination: string;
  include: string[];
  exclude: string[];
  files: HubFile[];
  authentication?: HubAuthentication;
  manifestDigest?: string;
  createdAt: string;
  updatedAt: string;
};
type HubTransferReceipt = {
  schemaVersion: typeof HUB_TRANSFER_RECEIPT_SCHEMA_VERSION;
  id: string;
  sessionId: string;
  generatedAt: string;
  status: "pass" | "hold";
  provider: HubProvider;
  repository: string;
  requestedRevision: string;
  resolvedRevision: string;
  destination: string;
  authentication: HubAuthentication;
  manifestDigest: string;
  checks: Record<string, boolean>;
  inventoryError?: string;
  totals: { files: number; completed: number; bytes: number; verifiedChecksums: number; upstreamMatches?: number };
  files: Array<{
    path: string;
    bytes: number;
    expectedSha256?: string;
    verifiedSha256?: string;
    checksumMatched: boolean;
    integrity?: "matched" | "local" | "changed" | "unavailable";
    localSha256?: string;
    completedFile?: string;
  }>;
  blockers: string[];
};
export function upstreamDigest(entry: { lfs?: {oid?:string;sha256?:string}; oid?:string }) {
  for (const digest of [entry.lfs?.sha256,entry.lfs?.oid,entry.oid]) {
    if (digest && /^[a-f0-9]{64}$/iu.test(digest)) return digest.toLowerCase();
  }
}

type ResolvedManifest = {
  requestedRevision: string;
  resolvedRevision: string;
  files: Array<{ path: string; size: number | null; oid?: string; expectedSha256?: string; url: string }>;
};

const DATA_DIR = process.env.LOCAL_AGENT_DATA_DIR || path.join(
  os.homedir(), "Library", "Application Support", "local-agent-lab", "observability",
);
const STORE_FILE = path.join(DATA_DIR, "hub-transfer-sessions.json");
const RECEIPT_FILE = path.join(DATA_DIR, "hub-transfer-receipts.json");
type SessionStore = { schemaVersion: typeof HUB_TRANSFER_SESSION_SCHEMA_VERSION; sessions: HubSession[] };
type ReceiptStore = { schemaVersion: typeof HUB_TRANSFER_RECEIPT_SCHEMA_VERSION; receipts: HubTransferReceipt[] };

function emptySessionStore(): SessionStore { return { schemaVersion: HUB_TRANSFER_SESSION_SCHEMA_VERSION, sessions: [] }; }
function isSessionStore(value: unknown): value is SessionStore { if (!value || typeof value !== "object") return false; const candidate = value as Partial<SessionStore>; return candidate.schemaVersion === HUB_TRANSFER_SESSION_SCHEMA_VERSION && Array.isArray(candidate.sessions); }
function emptyReceiptStore(): ReceiptStore { return { schemaVersion: HUB_TRANSFER_RECEIPT_SCHEMA_VERSION, receipts: [] }; }
function isReceiptStore(value: unknown): value is ReceiptStore { if (!value || typeof value !== "object") return false; const candidate = value as Partial<ReceiptStore>; return candidate.schemaVersion === HUB_TRANSFER_RECEIPT_SCHEMA_VERSION && Array.isArray(candidate.receipts); }

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function readSessions(): HubSession[] {
  return readJsonFileDurably(STORE_FILE, emptySessionStore, isSessionStore).sessions;
}

function readReceipts(): HubTransferReceipt[] {
  return readJsonFileDurably(RECEIPT_FILE, emptyReceiptStore, isReceiptStore).receipts;
}

function persistReceipt(receipt: HubTransferReceipt) {
  updateJsonFileDurably(RECEIPT_FILE, emptyReceiptStore, (store) => ({
    ...store,
    receipts: [receipt, ...store.receipts.filter((entry) => entry.sessionId !== receipt.sessionId)].slice(0, 100),
  }), isReceiptStore);
}

function updateSessionFile(sessionId: string, jobId: string, update: Partial<HubFile>) {
  updateJsonFileDurably(STORE_FILE, emptySessionStore, (store) => ({
    ...store,
    sessions: store.sessions.map((session) => session.id === sessionId ? {
      ...session,
      updatedAt: new Date().toISOString(),
      files: session.files.map((file) => file.jobId === jobId ? { ...file, ...update } : file),
    } : session),
  }), isSessionStore);
}

function required(value: unknown, name: string) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new Error(`${name} is required.`);
  return text;
}

function safeRepository(value: unknown) {
  const repository = required(value, "repository");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("repository must use owner/name format.");
  }
  return repository;
}

function safeRemotePath(value: string) {
  return Boolean(value) && !path.isAbsolute(value) && !value.split(/[\\/]/u).includes("..");
}

function encodeRemotePath(value: string) {
  return value.split("/").map(encodeURIComponent).join("/");
}

function globMatch(file: string, pattern: string) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\0/g, ".*");
  return new RegExp(`^${escaped}$`).test(file);
}

function selected(file: string, include: string[], exclude: string[]) {
  return (!include.length || include.some((pattern) => globMatch(file, pattern))) &&
    !exclude.some((pattern) => globMatch(file, pattern));
}

async function fetchJson<T>(url: string, token: string | undefined, label: string): Promise<T> {
  const { bytes, status } = await readArtifactHttp(url, {
    source: new URL(url).origin === "https://huggingface.co" ? "hugging-face" : "modelscope",
    token, maxBytes: 30 * 1024 * 1024, signal: AbortSignal.timeout(30_000),
  });
  if (status !== 200) throw new Error(`${label} returned a partial response.`);
  try { return JSON.parse(bytes.toString("utf8")) as T; }
  catch { throw new Error(`${label} returned invalid JSON.`); }
}

function authenticationSubject(payload: unknown) {
  const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const nested = [record.data, record.Data, record.user].find((value) => value && typeof value === "object") as Record<string, unknown> | undefined;
  const candidates = [
    record.id, record.username, record.userName, record.name,
    nested?.id, nested?.username, nested?.userName, nested?.name,
  ];
  return candidates.find((value) => typeof value === "string" || typeof value === "number") || JSON.stringify(payload);
}

async function verifyHubAuthentication(provider: HubProvider): Promise<HubAuthentication> {
  const token = provider === "hugging-face"
    ? process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN
    : process.env.MODELSCOPE_API_TOKEN || process.env.MODELSCOPE_TOKEN;
  if (!token?.trim()) return { mode: "anonymous", tokenConfigured: false, verified: false };
  const endpoint = provider === "hugging-face"
    ? "https://huggingface.co/api/whoami-v2"
    : "https://modelscope.cn/openapi/v1/users/me";
  const payload = await fetchJson<unknown>(endpoint, token, `${provider} identity verification`);
  return {
    mode: "bearer",
    tokenConfigured: true,
    verified: true,
    endpoint,
    subjectDigest: sha256(String(authenticationSubject(payload))),
  };
}

async function resolveHuggingFaceFiles(repository: string, requestedRevision: string): Promise<ResolvedManifest> {
  const token = process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN;
  const info = await fetchJson<{ sha?: string }>(
    `https://huggingface.co/api/models/${repository}/revision/${encodeURIComponent(requestedRevision)}`,
    token,
    "Hugging Face revision",
  );
  const resolvedRevision = required(info.sha, "Hugging Face immutable revision");
  const entries = await fetchJson<Array<{ type?: string; path?: string; size?: number; oid?: string; lfs?:{oid?:string;sha256?:string} }>>(
    `https://huggingface.co/api/models/${repository}/tree/${encodeURIComponent(resolvedRevision)}?recursive=true&expand=false`,
    token,
    "Hugging Face manifest",
  );
  return {
    requestedRevision,
    resolvedRevision,
    files: entries
      .filter((entry) => entry.type === "file" && entry.path && safeRemotePath(entry.path))
      .map((entry) => ({
        path: entry.path as string,
        size: typeof entry.size === "number" ? entry.size : null,
        oid: entry.oid,
        expectedSha256: upstreamDigest(entry),
        url: `https://huggingface.co/${repository}/resolve/${encodeURIComponent(resolvedRevision)}/${encodeRemotePath(entry.path as string)}`,
      })),
  };
}

async function resolveModelScopeFiles(repository: string, requestedRevision: string): Promise<ResolvedManifest> {
  const token = process.env.MODELSCOPE_API_TOKEN || process.env.MODELSCOPE_TOKEN;
  const payload = await fetchJson<{
    Code?: number;
    Data?: { Files?: Array<{ Type?: string; Path?: string; Size?: number; Sha256?: string; Revision?: string }> };
  }>(
    `https://modelscope.cn/api/v1/models/${repository}/repo/files?Revision=${encodeURIComponent(requestedRevision)}&Recursive=true`,
    token,
    "ModelScope manifest",
  );
  if (payload.Code !== 200) throw new Error(`ModelScope manifest returned code ${payload.Code || "unknown"}.`);
  const entries = (payload.Data?.Files || []).filter(
    (entry) => entry.Type === "blob" && entry.Path && safeRemotePath(entry.Path),
  );
  const revisions = [...new Set(entries.map((entry) => entry.Revision).filter(Boolean))] as string[];
  if (revisions.length !== 1 || !/^[a-f0-9]{40}$/iu.test(revisions[0])) {
    throw new Error("ModelScope manifest did not resolve to one immutable commit.");
  }
  const resolvedRevision = revisions[0];
  return {
    requestedRevision,
    resolvedRevision,
    files: entries.map((entry) => ({
      path: entry.Path as string,
      size: typeof entry.Size === "number" ? entry.Size : null,
      expectedSha256: /^[a-f0-9]{64}$/iu.test(entry.Sha256 || "") ? entry.Sha256?.toLowerCase() : undefined,
      url: `https://www.modelscope.cn/models/${repository}/resolve/${resolvedRevision}/${encodeRemotePath(entry.Path as string)}`,
    })),
  };
}

export async function createHubTransferSession(input: {
  provider?: HubProvider;
  repository?: string;
  revision?: string;
  destination?: string;
  include?: string[];
  exclude?: string[];
  files?: string[];
}) {
  const provider = input.provider === "modelscope" ? "modelscope" : "hugging-face";
  const repository = safeRepository(input.repository);
  const requestedRevision = input.revision?.trim() || (provider === "modelscope" ? "master" : "main");
  const destination = path.resolve(required(input.destination, "destination"));
  const include = (input.include || []).filter(Boolean);
  const exclude = (input.exclude || []).filter(Boolean);
  const authentication = await verifyHubAuthentication(provider);
  const manifest = provider === "hugging-face"
    ? await resolveHuggingFaceFiles(repository, requestedRevision)
    : await resolveModelScopeFiles(repository, requestedRevision);
  const explicitFiles = new Set((input.files || []).map((value) => value.replace(/^\/+/, "")));
  const chosen = manifest.files.filter((file) =>
    (!explicitFiles.size || explicitFiles.has(file.path)) && selected(file.path, include, exclude),
  );
  if ([...explicitFiles].some(key => !chosen.some(file => file.path === key)))
    throw Error("所选分片缺失或被过滤，请重新核对文件列表。");
  if (new Set(chosen.map(f=>path.normalize(f.path).normalize("NFC").toLowerCase())).size !== chosen.length)
    throw Error("下载清单包含重复文件名。");
  if (!chosen.length) throw new Error("No repository files matched the transfer selection.");
  if (chosen.length > 2_000) throw new Error("Transfer selection exceeds the 2,000-file safety limit.");
  const files = chosen.map((file) => {
    const job = createModelAcquisitionJob({
      source: provider,
      modelId: `${repository}:${file.path}`,
      revision: manifest.resolvedRevision,
      destination: path.join(destination, file.path),
      bytesTotal: file.size || undefined,
      expectedSha256: file.expectedSha256,
      artifactUrl: file.url,
    });
    return { ...file, jobId: job.id };
  });
  const now = new Date().toISOString();
  const manifestDigest = sha256(JSON.stringify({
    provider,
    repository,
    requestedRevision,
    resolvedRevision: manifest.resolvedRevision,
    authentication: { verified: authentication.verified, subjectDigest: authentication.subjectDigest },
    files: chosen,
  }));
  const session: HubSession = {
    id: `hub-${sha256(`${provider}:${repository}:${manifest.resolvedRevision}:${destination}:${randomUUID()}`).slice(0, 20)}`,
    provider,
    repository,
    revision: manifest.resolvedRevision,
    requestedRevision,
    resolvedRevision: manifest.resolvedRevision,
    destination,
    include,
    exclude,
    files,
    authentication,
    manifestDigest,
    createdAt: now,
    updatedAt: now,
  };
  updateJsonFileDurably(
    STORE_FILE,
    emptySessionStore,
    (store) => ({ ...store, sessions: [session, ...store.sessions].slice(0, 50) }),
    isSessionStore,
  );
  return session;
}

export function readHubTransferSessions() {
  const jobs = new Map(readModelAcquisitionRegistry().jobs.map((job) => [job.id, job]));
  const sessions = readSessions().map((session) => ({
    ...session,
    files: session.files.map((file) => ({ ...file, job: file.jobId ? jobs.get(file.jobId) || null : null })),
  }));
  // A historical local-only checksum must never count as upstream verification.
  const receipts = readReceipts().map(receipt => {
    if (typeof receipt.totals.upstreamMatches === "number" && typeof receipt.checks?.inventoryComplete === "boolean") return receipt;
    return { ...receipt, status: "hold" as const,
      files: receipt.files.map(file=>({...file,checksumMatched:false})),
      blockers: [...receipt.blockers, "请重新校验旧记录中的文件和来源摘要。"] };
  });
  return {
    ok: true as const,
    schemaVersion: HUB_TRANSFER_SESSION_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    capabilities: [
      "immutable-revision-resolution",
      "authenticated-identity-proof",
      "automatic-multi-file-manifest",
      "include-exclude",
      "range-resume",
      "private-token-redaction",
      "persistent-retry-backoff",
      "bounded-attempts",
      "final-checksum-provenance-receipt",
    ],
    providers: {
      huggingFace: { automaticManifest: true, tokenConfigured: Boolean(process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN) },
      modelScope: { automaticManifest: true, tokenConfigured: Boolean(process.env.MODELSCOPE_API_TOKEN || process.env.MODELSCOPE_TOKEN) },
    },
    sessions,
    receipts,
    latestPassing: receipts.find((entry) => entry.status === "pass") || null,
    paths: { sessions: STORE_FILE, receipts: RECEIPT_FILE },
  };
}

async function runHubTransferSessionStepUnlocked(sessionId: string, chunkBytes?: number) {
  const session = readSessions().find((candidate) => candidate.id === sessionId);
  if (!session) throw new Error("Hub transfer session was not found.");
  const registry = readModelAcquisitionRegistry();
  const nextFile = session.files.find((file) => {
    const job = registry.jobs.find((candidate) => candidate.id === file.jobId);
    return job && !["completed", "cancelled"].includes(job.status);
  });
  if (!nextFile?.jobId) {
    if (session.files.some(file => registry.jobs.find(job=>job.id===file.jobId)?.status!=="completed"))
      throw Error("有分片已取消或缺少下载记录。");
    return { completed: true, session: readHubTransferSessions().sessions.find((entry) => entry.id === sessionId) };
  }
  const currentJob = registry.jobs.find((candidate) => candidate.id === nextFile.jobId);
  const attempts = nextFile.attempts || 0;
  if (attempts >= 5) throw new Error(`Hub file ${nextFile.path} exhausted its retry budget.`);
  if (nextFile.nextRetryAt && Date.parse(nextFile.nextRetryAt) > Date.now()) {
    throw new Error(`Hub file ${nextFile.path} is waiting for retry backoff until ${nextFile.nextRetryAt}.`);
  }
  if (currentJob?.status === "failed" || currentJob?.status === "paused") {
    updateModelAcquisitionJob({ jobId: nextFile.jobId, action: "resume" });
  }
  try {
    const job = await runModelAcquisitionTransferStep({ jobId: nextFile.jobId, chunkBytes });
    updateSessionFile(sessionId, nextFile.jobId, { attempts, lastError: undefined, nextRetryAt: undefined });
    return { completed: false, job, session: readHubTransferSessions().sessions.find((entry) => entry.id === sessionId) };
  } catch (error) {
    const nextAttempts = attempts + 1;
    const delayMs = Math.min(60_000, 1_000 * 2 ** Math.max(0, nextAttempts - 1));
    updateSessionFile(sessionId, nextFile.jobId, {
      attempts: nextAttempts,
      lastError: error instanceof Error ? error.message : "Hub transfer failed.",
      nextRetryAt: new Date(Date.now() + delayMs).toISOString(),
    });
    throw error;
  }
}

export async function runHubTransferSessionStep(sessionId: string, chunkBytes?: number) {
  return withDurableFileLock(
    `${STORE_FILE}.${sessionId}.transfer`,
    () => runHubTransferSessionStepUnlocked(sessionId, chunkBytes),
  );
}

export async function finalizeHubTransferSession(sessionId: string, requireAuthentication = true) {
  const session = readSessions().find((candidate) => candidate.id === sessionId);
  if (!session) throw new Error("Hub transfer session was not found.");
  const jobs = new Map(readModelAcquisitionRegistry().jobs.map((job) => [job.id, job]));
  const resolvedRevision = session.resolvedRevision || session.revision;
  const authentication = session.authentication || { mode: "anonymous", tokenConfigured: false, verified: false };
  const files: HubTransferReceipt["files"] = [];
  // Stream one shard at a time. The job digest alone says nothing about the current disk.

  for (const file of session.files) {
    const job = file.jobId ? jobs.get(file.jobId) : undefined;
    const expectedSha256 = file.expectedSha256?.toLowerCase();
    const verifiedSha256 = job?.verifiedSha256;
    let localSha256: string | undefined;
    const destination = path.resolve(session.destination, file.path);
    if (job?.status === "completed" && job.completedFile === destination &&
        destination.startsWith(path.resolve(session.destination)+path.sep) &&
        job.revision === resolvedRevision && job.source === session.provider &&
        job.modelId === session.repository+":"+file.path) {
      try {
        const stamp=fileStamp(destination);
        if (job.storageId === storageIdentity(destination) && job.canonicalPath === canonicalDestination(destination) &&
            job.bytesDownloaded===statSync(destination).size && (job.bytesTotal == null || job.bytesDownloaded === job.bytesTotal) &&
            (file.size===null || job.bytesDownloaded===file.size)) {
          const digest=await sha256File(destination);
          if (fileStamp(destination)===stamp) localSha256=digest;
        }
      } catch { /* A missing or disconnected file cannot be credited. */ }
    }
    const checksumMatched=!!localSha256 && localSha256===verifiedSha256 && localSha256===expectedSha256;
    files.push({path:file.path,bytes:job?.bytesDownloaded||0,expectedSha256,verifiedSha256,
      completedFile:job?.completedFile,checksumMatched,localSha256,
      integrity:!localSha256?"unavailable":checksumMatched?"matched":!expectedSha256 && verifiedSha256===localSha256?"local":"changed"});
  }
  const upstreamMatches = files.filter(file=>file.checksumMatched).length;
  const allCompleted = files.length > 0 && files.every((file) => Boolean(file.localSha256));
  let inventoryError: string | undefined;
  if (allCompleted) {
    try {
      assertModelFilesReady(session.destination, files.map(file => ({ relative: file.path, bytes: file.bytes })));
    } catch (error) {
      inventoryError = error instanceof Error ? error.message : "无法核对分片清单。";
    }
  }
  const checks = {
    immutableRevision: /^[a-f0-9]{40}$/iu.test(resolvedRevision),
    multiFile: files.length >= 2,
    authenticationVerified: !requireAuthentication || authentication.verified,
    allCompleted,
    inventoryComplete: allCompleted && !inventoryError,
    checksumsMaterialized: files.every(file => !!file.localSha256 && file.localSha256 === file.verifiedSha256),
    expectedChecksumsMatched: files.every((file) => file.checksumMatched),
    destinationBound: files.every((file) => file.completedFile && path.resolve(file.completedFile).startsWith(`${path.resolve(session.destination)}${path.sep}`)),
    manifestBound: session.manifestDigest === sha256(JSON.stringify({
      provider:session.provider,repository:session.repository,requestedRevision:session.requestedRevision,
      resolvedRevision,authentication:{verified:authentication.verified,subjectDigest:authentication.subjectDigest},
      files:session.files.map(({path,size,oid,expectedSha256,url})=>({path,size,oid,expectedSha256,url})),
    })),
  };
  const blockers = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => `Hub receipt check failed: ${name}.`);
  const receipt: HubTransferReceipt = {
    schemaVersion: HUB_TRANSFER_RECEIPT_SCHEMA_VERSION,
    id: `hub-receipt-${randomUUID()}`,
    sessionId,
    generatedAt: new Date().toISOString(),
    status: blockers.length ? "hold" : "pass",
    provider: session.provider,
    repository: session.repository,
    requestedRevision: session.requestedRevision || session.revision,
    resolvedRevision,
    destination: session.destination,
    authentication,
    manifestDigest: session.manifestDigest || "",
    checks,
    inventoryError,
    totals: {
      files: files.length,
      completed: files.filter(file => file.localSha256).length,
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
      verifiedChecksums: files.filter(file => !!file.localSha256).length,
      upstreamMatches,
    },
    files,
    blockers,
  };
  persistReceipt(receipt);
  return receipt;
}

export function resetHubTransferFileRetry(sessionId: string, jobId: string) {
  const session = readSessions().find((candidate) => candidate.id === sessionId);
  if (!session?.files.some((file) => file.jobId === jobId)) throw new Error("Hub transfer file was not found.");
  updateSessionFile(sessionId, jobId, { attempts: 0, lastError: undefined, nextRetryAt: undefined });
  return readHubTransferSessions().sessions.find((entry) => entry.id === sessionId);
}
