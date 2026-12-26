import { setTimeout as delay } from "node:timers/promises";
import type { PublicShard } from "./public-catalog";
import { artifactUrl } from "@/features/models/artifact-http";

const HUB = "https://huggingface.co";
export const downloadOrigins = [HUB, "https://cas-bridge.xethub.hf.co",
  "https://cdn-lfs.hf.co", "https://cdn-lfs-us-1.hf.co", "https://cdn-lfs-eu-1.hf.co"];
const DOWNLOAD_ORIGINS = new Set(downloadOrigins);
const METADATA_LIMIT = 1024 * 1024;
const failures = {
  review: [409, "Check the destination and approve this operation again."],
  switched: [409, "Return this subset to its original folder before changing it."],
  unknown: [409, "Operation outcome unknown. Check local files before any new operation."],
  unauthorized: [401, "Use the local workspace or authenticate as an operator."],
  invalid_request: [400, "Invalid public pack request."],
  unknown_shard: [404, "Select a registered language subset."],
  not_installed: [404, "Download this subset before selecting it."],
  busy: [409, "Another operation is using this subset. Try again shortly."],
  no_space: [507, "Free up space on the selected disk, then retry."],
  storage_unavailable: [503, "Check the pack directory, permissions and mounted disk."],
  damaged: [409, "The installed file no longer matches. Download it again."],
  denied: [403, "The source denied access to this file."],
  rate_limited: [429, "The source is busy. Try again later."],
  timeout: [504, "The transfer timed out. Retry to resume."],
  upstream: [502, "The source is unavailable or the transfer stopped. Retry to resume."],
  metadata_mismatch: [409, "The source or license differs from the catalog. Review the dataset."],
  integrity: [422, "The file did not match the pinned copy. Check the source and retry."],
  resume_mismatch: [409, "The source returned an unexpected range. Retry from the beginning."],
  draw_changed: [409, "Sample differs from preview. Preview the draw again."],
  bad_sample: [422, "Cannot form this sample. Check the subset, subject and question count."],
} as const;

export class PublicPackError extends Error {
  constructor(readonly code: keyof typeof failures, readonly status: number = failures[code][0]) {
    super(failures[code][1]);
  }
}

// Only registered immutable snapshots are eligible. Never accept a URL or path from the client.
export function checkPin(s: PublicShard) {
  const known = (s.repo === "facebook/belebele" && /^data\/[a-zA-Z_]+\.jsonl$/.test(s.file)) ||
    (s.repo === "openai/MMMLU" && /^test\/mmlu_[A-Z-]+\.csv$/.test(s.file));
  if (!known || !/^[a-f0-9]{40}$/.test(s.revision) || !/^[a-f0-9]{64}$/.test(s.sha256) ||
      !Number.isSafeInteger(s.bytes) || s.bytes < 1 || s.bytes > 32 * 1024 * 1024 || !s.license)
    throw new PublicPackError("unknown_shard");
}

function failStatus(status: number): never {
  if (status === 403 || status === 401) throw new PublicPackError("denied");
  if (status === 429) throw new PublicPackError("rate_limited");
  if (status === 404) throw new PublicPackError("metadata_mismatch");
  if (status === 416) throw new PublicPackError("resume_mismatch");
  throw new PublicPackError("upstream");
}

async function open(s: PublicShard, signal: AbortSignal, offset?: number) {
  // Retry only a connection failure or temporary server response. A body interrupted
  // mid-transfer remains resumable, and access denials or throttling are never retried.
  try { return await connect(s, signal, offset); }
  catch (e) {
    if (!(e instanceof PublicPackError) || e.code !== "upstream" || signal.aborted) throw e;
    try { await delay(400, undefined, { signal }); }
    catch { throw new PublicPackError("timeout"); }
    return connect(s, signal, offset);
  }
}

async function connect(s: PublicShard, signal: AbortSignal, offset?: number) {
  checkPin(s);
  const metadata = offset === undefined;
  const filePath = `/datasets/${s.repo}/resolve/${s.revision}/${s.file}`;
  const cachePath = `/api/resolve-cache/datasets/${s.repo}/${s.revision}/${s.file}`;
  let url = new URL(metadata ? `/api/datasets/${s.repo}/revision/${s.revision}?blobs=true` : filePath, HUB);
  for (let hop = 0; hop <= 4; hop++) {
    let res: Response;
    try {
      res = await fetch(url, {
        signal, redirect: "manual", cache: "no-store", credentials: "omit",
        headers: { "accept-encoding": "identity", ...(offset ? { range: `bytes=${offset}-` } : {}) },
      });
    } catch { throw new PublicPackError(signal.aborted ? "timeout" : "upstream"); }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const target = res.headers.get("location");
      await res.body?.cancel();
      try {
        if (!target || metadata) throw Error();
        const next = artifactUrl(target, url);
        if (!DOWNLOAD_ORIGINS.has(next.origin) ||
            (next.origin === HUB && ![filePath, cachePath].includes(decodeURIComponent(next.pathname))))
          throw Error();
        url = next;
      } catch { throw new PublicPackError("denied"); }
      continue;
    }
    if (!res.body || (res.status !== 200 && (metadata || res.status !== 206))) {
      await res.body?.cancel();
      failStatus(res.status);
    }
    const commit = res.headers.get("x-repo-commit");
    if (commit && commit !== s.revision) {
      await res.body.cancel();
      throw new PublicPackError("metadata_mismatch");
    }
    return res;
  }
  throw new PublicPackError("denied");
}

async function* boundedChunks(res: Response, limit: number, signal: AbortSignal) {
  const reader = res.body!.getReader();
  let count = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > limit) throw new PublicPackError("integrity");
      yield value;
    }
  } catch (e) {
    if (e instanceof PublicPackError) throw e;
    throw new PublicPackError(signal.aborted ? "timeout" : "upstream");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function publicMetadata(s: PublicShard, requestSignal: AbortSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(30_000)]);
  const res = await open(s, signal);
  const parts: Uint8Array[] = [];
  for await (const chunk of boundedChunks(res, METADATA_LIMIT, signal)) parts.push(chunk);
  const { repo, revision, file, license, bytes } = s;
  try {
    const meta = JSON.parse(Buffer.concat(parts).toString("utf8"));
    const item = meta.siblings.find((entry: {rfilename: string}) => entry.rfilename === file);
    if (meta.id !== repo || meta.sha !== revision || meta.gated !== false || item?.size !== bytes ||
        meta.cardData?.license?.toLowerCase() !== license.toLowerCase()) throw Error();
  } catch { throw new PublicPackError("metadata_mismatch"); }
  return { ok: true, repo, revision, file, license, bytes };
}

// An origin ignoring Range may return 200. In that case the sink must restart rather than append.
export async function openPublicDownload(s: PublicShard, offset: number, requestSignal: AbortSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(120_000)]);
  const res = await open(s, signal, offset);
  const range = res.headers.get("content-range");
  const resumedBytes = res.status === 206 ? offset : 0;
  const expectedRange = `bytes ${offset}-${s.bytes - 1}/${s.bytes}`;
  const length = res.headers.get("content-length");
  const remaining = s.bytes - resumedBytes;
  if ((res.status === 206 ? range !== expectedRange : range !== null) ||
      (length !== null && Number(length) !== remaining) ||
      !["identity", null].includes(res.headers.get("content-encoding"))) {
    await res.body!.cancel();
    throw new PublicPackError(offset ? "resume_mismatch" : "integrity");
  }
  return { resumedBytes, chunks: boundedChunks(res, remaining, signal), cancel: () => res.body?.cancel().catch(() => {}) };
}
