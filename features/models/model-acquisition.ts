import { createHash, randomUUID } from "crypto";
import {
  appendFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  linkSync,
  lstatSync,
  unlinkSync,
  writeFileSync,
  statSync,
} from "fs";
import { canonicalDestination, fileStamp, storageIdentity } from "./transfer-integrity";
import { artifactUrl, readArtifactHttp } from "./artifact-http";
import os from "os";
import path from "path";
import {
  readJsonFileDurably,
  updateJsonFileDurably,
} from "@/features/persistence/durable-json-file";
import { withDurableFileLock } from "@/features/persistence/durable-json-store";

export const MODEL_ACQUISITION_SCHEMA_VERSION = "models.acquisition-registry.v1" as const;

export type ModelAcquisitionStatus =
  | "queued"
  | "downloading"
  | "paused"
  | "verifying"
  | "completed"
  | "cancelled"
  | "failed";

export type ModelAcquisitionJob = {
  id: string;
  source: "hugging-face" | "modelscope" | "ollama" | "url";
  modelId: string;
  revision: string;
  destination: string;
  status: ModelAcquisitionStatus;
  bytesDownloaded: number;
  bytesTotal: number | null;
  expectedSha256?: string;
  verifiedSha256?: string;
  pendingInstallSha256?: string;
  artifactUrl?: string;
  partFile?: string;
  completedFile?: string;
  etag?: string;
  lastRange?: string;
  storageId?: string;
  canonicalPath?: string;
  partStamp?: string;
  resumeToken: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
};

type ModelAcquisitionRegistry = {
  schemaVersion: typeof MODEL_ACQUISITION_SCHEMA_VERSION;
  jobs: ModelAcquisitionJob[];
};

const DATA_DIR =
  process.env.LOCAL_AGENT_DATA_DIR ||
  path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");
const REGISTRY_FILE = path.join(DATA_DIR, "model-acquisition-registry.json");

function emptyRegistry(): ModelAcquisitionRegistry {
  return { schemaVersion: MODEL_ACQUISITION_SCHEMA_VERSION, jobs: [] };
}

function isRegistry(value: unknown): value is ModelAcquisitionRegistry {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ModelAcquisitionRegistry>;
  return candidate.schemaVersion === MODEL_ACQUISITION_SCHEMA_VERSION && Array.isArray(candidate.jobs);
}

function readRegistry(): ModelAcquisitionRegistry {
  return readJsonFileDurably(REGISTRY_FILE, emptyRegistry, isRegistry);
}

function requiredText(value: unknown, name: string) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new Error(`${name} is required.`);
  return text;
}

function allowedModelRoots() {
  return [
    process.env.LOCAL_MODEL_DIR,
    path.join(os.homedir(), ".lmstudio", "models"),
    path.join(DATA_DIR, "model-downloads"),
    "/Volumes",
    ...(process.env.FIRST_LLM_MODEL_ALLOWED_ROOTS || "").split(path.delimiter),
    ...(process.env.NODE_ENV === "production" ? [] : [os.tmpdir()]),
  ]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => path.resolve(value));
}

function assertAllowedDestination(destination: string) {
  const resolved = path.resolve(destination);
  const allowed = allowedModelRoots().some(
    (root) => resolved === root || resolved.startsWith(`${root}${path.sep}`),
  );
  if (!allowed) {
    throw new Error("destination is outside the allowed model storage roots.");
  }
  return resolved;
}


function replaceJob(next: ModelAcquisitionJob) {
  updateJsonFileDurably(
    REGISTRY_FILE,
    emptyRegistry,
    (latest) => ({
      ...latest,
      jobs: latest.jobs.map((job) => (job.id === next.id ? next : job)),
    }),
    isRegistry,
  );
}

export async function sha256File(filePath: string) {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}


export function readModelAcquisitionRegistry() {
  const registry = readRegistry();
  return {
    ok: true as const,
    schemaVersion: MODEL_ACQUISITION_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    capabilities: [
      "pause-resume-contract",
      "checksum-verification",
      "external-disk-destination",
      "idempotent-job-identity",
      "bounded-range-transfer",
      "sha256-materialization",
    ],
    jobs: registry.jobs,
    totals: {
      jobs: registry.jobs.length,
      active: registry.jobs.filter((job) => ["queued", "downloading", "verifying"].includes(job.status)).length,
      paused: registry.jobs.filter((job) => job.status === "paused").length,
      completed: registry.jobs.filter((job) => job.status === "completed").length,
      failed: registry.jobs.filter((job) => job.status === "failed").length,
    },
    paths: { registry: REGISTRY_FILE },
  };
}

export function createModelAcquisitionJob(input: {
  source?: ModelAcquisitionJob["source"];
  modelId?: string;
  revision?: string;
  destination?: string;
  expectedSha256?: string;
  bytesTotal?: number;
  artifactUrl?: string;
}) {
  const modelId = requiredText(input.modelId, "modelId");
  const destination = assertAllowedDestination(requiredText(input.destination, "destination"));
  const revision = input.revision?.trim() || "main";
  const source = input.source || "hugging-face";
  const expected = input.expectedSha256?.trim().toLowerCase() || undefined;
  if (expected && !/^[a-f0-9]{64}$/.test(expected)) throw Error("请核对来源提供的 SHA-256 摘要。");
  const storageId = storageIdentity(destination);
  const canonicalPath = canonicalDestination(destination);
  if (canonicalPath !== destination) {
    // Permit system aliases such as /tmp only when the real directory is also allowed.
    const roots = allowedModelRoots().map(root => canonicalDestination(path.join(root, "file")));
    if (!roots.some(root => canonicalPath.startsWith(path.dirname(root) + path.sep)))
      throw Error("下载目录不在允许范围内。");
  }
  const identity = createHash("sha256")
    .update(`${source}:${modelId}:${revision}:${destination}`)
    .digest("hex")
    .slice(0, 20);
  const outcome: { job?: ModelAcquisitionJob } = {};
  updateJsonFileDurably(
    REGISTRY_FILE,
    emptyRegistry,
    (registry) => {
      const existing = registry.jobs.find(
        (job) => job.id === identity && job.status !== "cancelled",
      );
      if (existing) {
        if (existing.storageId !== storageId || existing.canonicalPath !== canonicalPath)
          throw Error("原下载磁盘或目录已更换，请接回原磁盘或选择新目录。");
        if ((expected && existing.expectedSha256?.toLowerCase() !== expected) ||
            (input.bytesTotal && existing.bytesTotal && existing.bytesTotal !== input.bytesTotal) ||
            (input.artifactUrl && existing.artifactUrl !== artifactUrl(input.artifactUrl).href))
          throw Error("下载来源、文件大小或 SHA-256 与原记录不符。请改用新目录下载。");
        outcome.job = existing;
        return registry;
      }
      const now = new Date().toISOString();
      outcome.job = {
        id: identity,
        source,
        modelId,
        revision,
        destination,
        storageId,
        canonicalPath,
        status: "queued",
        bytesDownloaded: 0,
        bytesTotal:
          typeof input.bytesTotal === "number" && input.bytesTotal > 0
            ? Math.round(input.bytesTotal)
            : null,
        expectedSha256: expected,
        artifactUrl: input.artifactUrl ? artifactUrl(input.artifactUrl).href : undefined,
        partFile: `${destination}.part`,
        resumeToken: randomUUID(),
        createdAt: now,
        updatedAt: now,
      };
      return { ...registry, jobs: [outcome.job, ...registry.jobs.filter(j => j.id !== identity)].slice(0, 4000) };
    },
    isRegistry,
  );
  return outcome.job!;
}

export function updateModelAcquisitionJob(input: {
  jobId?: string;
  action: "start" | "pause" | "resume" | "cancel";
}) {
  const jobId = requiredText(input.jobId, "jobId");
  const allowed: Record<typeof input.action, ModelAcquisitionStatus[]> = {
    start: ["queued", "paused", "failed"],
    pause: ["downloading"],
    resume: ["paused", "failed"],
    cancel: ["queued", "downloading", "paused", "verifying"],
  };
  const outcome: { job?: ModelAcquisitionJob } = {};
  updateJsonFileDurably(
    REGISTRY_FILE,
    emptyRegistry,
    (registry) => {
      const target = registry.jobs.find((job) => job.id === jobId);
      if (!target) throw new Error("Model acquisition job was not found.");
      if (!allowed[input.action].includes(target.status)) {
        throw new Error(`Cannot ${input.action} a ${target.status} acquisition job.`);
      }
      const status: ModelAcquisitionStatus =
        input.action === "pause"
          ? "paused"
          : input.action === "cancel"
            ? "cancelled"
            : "downloading";
      outcome.job = { ...target, status, error: undefined, updatedAt: new Date().toISOString() };
      return {
        ...registry,
        jobs: registry.jobs.map((job) => (job.id === jobId ? outcome.job! : job)),
      };
    },
    isRegistry,
  );
  return outcome.job!;
}

type ModelAcquisitionTransferInput = {
  jobId?: string;
  chunkBytes?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
};

async function runModelAcquisitionTransferStepUnlocked(input: ModelAcquisitionTransferInput) {
  const jobId = requiredText(input.jobId, "jobId");
  const registry = readRegistry();
  const target = registry.jobs.find((job) => job.id === jobId);
  if (!target) throw new Error("Model acquisition job was not found.");
  if (target.status === "paused") throw new Error("Resume the acquisition job before transferring bytes.");
  if (!target.artifactUrl) throw new Error("Model acquisition job has no artifactUrl.");
  const allBytesPresent = target.bytesDownloaded > 0 && target.bytesDownloaded === target.bytesTotal;
  if (!["queued", "downloading"].includes(target.status) && !(target.status === "verifying" && allBytesPresent)) {
    throw new Error(`Cannot transfer bytes for a ${target.status} acquisition job.`);
  }
  const chunkBytes = Math.round(Math.max(64 * 1024, Math.min(input.chunkBytes || 8 * 1024 * 1024, 64 * 1024 * 1024)));
  const destination = assertAllowedDestination(target.destination);
  const partFile = target.partFile || `${destination}.part`;
  const storageId = target.storageId ?? storageIdentity(destination);
  const canonicalPath = target.canonicalPath ?? canonicalDestination(destination);
  const {bytesDownloaded:start,storageId:originalStorage,partStamp:originalStamp,resumeToken}=target;
  function checkLocation(installing = false) {
    if (storageIdentity(destination) !== storageId || canonicalDestination(destination) !== canonicalPath)
      throw Error("下载磁盘或目录已更换。请接回原磁盘再继续。");
    if (!installing && existsSync(destination)) throw Error("目标文件已存在。请使用新目录，原文件已保留。");
  }
  function checkPartial() {
    checkLocation();
    if (partFile !== destination + ".part" || (!start && existsSync(partFile)) ||
        (start && (!originalStorage || !originalStamp || !existsSync(partFile) ||
          originalStamp !== fileStamp(partFile) || statSync(partFile).size !== start)))
      throw Error("临时文件和下载记录不一致。请保留原文件，改用新目录下载。");
  }
  function checkActive() {
    const latest = readRegistry().jobs.find(j=>j.id===jobId);
    if (!latest || latest.resumeToken!==resumeToken || !["verifying","queued","downloading"].includes(latest.status))
      throw Error("下载已暂停或取消。");
  }
  async function verifyAndInstall(progress: ModelAcquisitionJob) {
    input.signal?.throwIfAborted();
    checkActive();
    const verifying: ModelAcquisitionJob = {
      ...progress, status: "verifying", updatedAt: new Date().toISOString(), error: undefined,
    };
    replaceJob(verifying);
    const verifiedSha256 = await sha256File(partFile);
    input.signal?.throwIfAborted();
    checkActive();
    checkLocation();
    if (progress.partStamp !== fileStamp(partFile) || statSync(partFile).size !== progress.bytesTotal)
      throw Error("文件在校验期间发生变化。");
    if (progress.expectedSha256 && progress.expectedSha256.toLowerCase() !== verifiedSha256) {
      const error = "SHA-256 校验不符，未安装。请保留临时文件，改用新目录重新下载。";
      replaceJob({ ...verifying, status: "failed", verifiedSha256, error, updatedAt: new Date().toISOString() });
      throw Error(error);
    }
    // A competing transfer must never replace an installed model at commit time.
    replaceJob({ ...verifying, pendingInstallSha256: verifiedSha256 });
    linkSync(partFile, destination);
    unlinkSync(partFile);
    const completed: ModelAcquisitionJob = {
      ...verifying, status: "completed", verifiedSha256, completedFile: destination,
      partFile: undefined, pendingInstallSha256: undefined, updatedAt: new Date().toISOString(),
    };
    replaceJob(completed);
    return completed;
  }
  // Recover the two crash windows around link -> unlink -> persist. Both
  // names must still refer to the exact verified file before removing .part.
  if (allBytesPresent && target.pendingInstallSha256 && existsSync(destination)) {
    const pending = target.pendingInstallSha256;
    const inspect = () => {
      input.signal?.throwIfAborted();
      checkActive();
      checkLocation(true);
      const part = lstatSync(partFile, { bigint: true, throwIfNoEntry: false });
      const file = lstatSync(destination, { bigint: true });
      // Hard linking updates ctime, while inode, size and mtime are preserved.
      if (!originalStorage || !target.canonicalPath || partFile !== destination + ".part" ||
          !file.isFile() || file.nlink !== BigInt(part ? 2 : 1) ||
          originalStamp?.split(":").slice(0, 3).join(":") !== [file.ino, file.size, file.mtimeNs].join(":") ||
          Number(file.size) !== start ||
          (part && (!part.isFile() || part.ino !== file.ino || part.dev !== file.dev)) ||
          (target.expectedSha256 && target.expectedSha256.toLowerCase() !== pending))
        throw Error("安装中断后文件身份有变。请保留现有文件，改用新目录下载。");
      return part;
    };
    inspect();
    if (await sha256File(destination) !== pending)
      throw Error("安装中断后文件摘要不符。请保留现有文件，改用新目录下载。");
    if (inspect()) unlinkSync(partFile);
    const completed: ModelAcquisitionJob = {
      ...target, status: "completed", completedFile: destination, verifiedSha256: pending,
      pendingInstallSha256: undefined, partFile: undefined, error: undefined, updatedAt: new Date().toISOString(),
    };
    replaceJob(completed);
    return completed;
  }
  checkPartial();
  mkdirSync(path.dirname(destination), { recursive: true });
  // Detect volumes without no-clobber hard links before fetching large weights.
  if (!start) {
    const probe = path.join(path.dirname(destination),".studio-probe-"+randomUUID());
    writeFileSync(probe,"",{flag:"wx"});
    try {
      linkSync(probe,probe+".link");
      unlinkSync(probe+".link");
    } catch {
      throw Error("此目录不支持安全安装。请改用支持硬链接的可写磁盘。");
    } finally {
      unlinkSync(probe);
    }
  }
  const end = start + chunkBytes - 1;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1_000, Math.min(input.timeoutMs || 60_000, 300_000)));
  try {
    // A stopped checksum pass already has the entire file. Never request a range past EOF.
    if (allBytesPresent) return await verifyAndInstall(target);
    // Never splice ranges from a mutable URL without a stable revision.
    // A locally calculated digest alone cannot detect a changed remote file.
    const strongTag = (tag?: string) => !!tag && /^"[^"\r\n]+"$/.test(tag);
    const pinned = !!target.expectedSha256;
    if (start && !pinned && !strongTag(target.etag))
      throw Error("旧分片缺少来源摘要和稳定的 ETag，请使用固定版本与新目录重新下载。");
    const authorizationToken = target.source === "hugging-face"
      ? process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN
      : target.source === "modelscope" ? process.env.MODELSCOPE_API_TOKEN : undefined;
    const { status, headers, bytes } = await readArtifactHttp(target.artifactUrl, {
      source: target.source, token: authorizationToken, maxBytes: chunkBytes,
      range: `bytes=${start}-${end}`, ifRange: start && strongTag(target.etag) ? target.etag : undefined,
      signal: input.signal ? AbortSignal.any([controller.signal, input.signal]) : controller.signal,
    });
    const bytesDownloaded = start + bytes.length;
    const contentRange = headers["content-range"];
    const match = contentRange?.match(/^bytes (\d+)-(\d+)\/(\d+)$/iu);
    const bytesTotal = status === 206 ? Number(match?.[3]) : bytes.length;
    if (!bytes.length || (status === 200 && (start !== 0 || contentRange)) ||
        (status === 206 && (!match || Number(match[1]) !== start || Number(match[2]) !== bytesDownloaded - 1 ||
          !Number.isSafeInteger(bytesTotal) || bytesDownloaded > bytesTotal)) ||
        (target.bytesTotal !== null && target.bytesTotal !== bytesTotal) ||
        (start && target.etag && headers.etag !== target.etag)) {
      throw new Error("Artifact range, length or revision does not match the transfer.");
    }
    const etag = headers.etag || target.etag;
    if (bytesDownloaded < bytesTotal && !pinned && !strongTag(etag))
      throw Error("无法确认各分片来自同一版本。请提供上游 SHA-256 或使用支持稳定 ETag 的来源。");
    input.signal?.throwIfAborted();
    checkActive();
    checkPartial();
    appendFileSync(partFile, bytes, {flag: start ? "a" : "wx"});
    const partStamp = fileStamp(partFile);
    const next: ModelAcquisitionJob = {
      ...target,
      status: "downloading",
      storageId, canonicalPath, partStamp,
      bytesDownloaded,
      bytesTotal,
      partFile,
      etag,
      lastRange: contentRange || `bytes ${start}-${bytesDownloaded - 1}/${bytesTotal || "*"}`,
      updatedAt: new Date().toISOString(),
      error: undefined,
    };
    if (bytesDownloaded === bytesTotal) return await verifyAndInstall(next);
    replaceJob(next);
    return next;
  } catch (error) {
    const current = readRegistry().jobs.find((job) => job.id === jobId) || target;
    if (current.resumeToken !== target.resumeToken || ["cancelled","paused"].includes(current.status)) throw error;
    const failed: ModelAcquisitionJob = {
      ...current,
      status: current.status === "completed" ? "completed" : "failed",
      error: error instanceof Error ? error.message : "Model transfer failed.",
      updatedAt: new Date().toISOString(),
    };
    if (failed.status !== "completed") replaceJob(failed);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function runModelAcquisitionTransferStep(
  input: ModelAcquisitionTransferInput,
) {
  const jobId = requiredText(input.jobId, "jobId");
  const destination = readRegistry().jobs.find(j => j.id === jobId)?.destination;
  if (!destination) throw Error("Model acquisition job was not found.");
  const lockId = createHash("sha256").update(canonicalDestination(destination)).digest("hex");
  return withDurableFileLock(
    REGISTRY_FILE + "." + lockId + ".transfer",
    () => runModelAcquisitionTransferStepUnlocked({ ...input, jobId }),
  );
}
