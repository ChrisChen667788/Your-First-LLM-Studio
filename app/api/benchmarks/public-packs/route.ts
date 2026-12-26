import { measurePublicPhase, packProgress } from "@/features/benchmark/public-cache-progress";
import { assertTrustedOperatorRequest, OperatorAuthorizationError } from "@/features/security/operator-auth";
import { movePublicCache } from "@/features/benchmark/public-cache";
import { publicShards, publicSubjects } from "@/features/benchmark/public-catalog";
import {
  importPublicPack,
  installPublicPack,
  removePublicPack,
  withPublicFiles,
  publicPackStatus,
  packFailure,
} from "@/features/benchmark/public-store";
import { PublicPackError, publicMetadata } from "@/features/benchmark/public-store-http";

import {
  commitPackOperation,
  operationStatus,
  reviewPackOperation,
  type PackAction,
} from "@/features/benchmark/public-operation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "cache-control": "no-store" };

function errorResponse(e: unknown) {
  const problem =
    e instanceof OperatorAuthorizationError ? new PublicPackError("unauthorized") : packFailure(e);
  return Response.json({ code: problem.code, error: problem.message }, { status: problem.status, headers });
}

export async function GET() {
  try {
    return Response.json(await publicPackStatus(publicShards), { headers });
  } catch (e) {
    return errorResponse(e);
  }
}

async function readInput(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new PublicPackError("invalid_request", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new PublicPackError("invalid_request");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        throw new PublicPackError("invalid_request", 413);
      }
      chunks.push(value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new PublicPackError("invalid_request");
    return body;
  } catch (e) {
    throw e instanceof PublicPackError ? e : new PublicPackError("invalid_request");
  } finally {
    reader.releaseLock();
  }
}

function byId(id: unknown) {
  const shard = publicShards.find((s) => s.id === id);
  if (!shard) throw new PublicPackError("unknown_shard");
  return shard;
}

async function actionFor(request: Request) {
  assertTrustedOperatorRequest(request);
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") throw new PublicPackError("unauthorized");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/octet-stream"
  ) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const host = request.headers.get("host") || url.host;
    if (origin !== url.protocol + "//" + host || (site && site !== "same-origin"))
      throw new PublicPackError("unauthorized");
    if (url.searchParams.size !== 1 || !request.body || request.headers.has("content-encoding"))
      throw new PublicPackError("invalid_request");
    const shard = byId(url.searchParams.get("id"));
    const length = request.headers.get("content-length");
    if (length !== null && Number(length) !== shard.bytes)
      throw new PublicPackError("integrity", Number(length) > shard.bytes ? 413 : 422);
    return commitPackOperation(request, "import", shard, () =>
      measurePublicPhase(request, "import", [shard], () => importPublicPack(shard, request.body!)),
    );
  }
  const body = await readInput(request);
  const { action, count, seed, subject, ids, strategy, expectedDraw } = body;
  if (
    action === "migrate" ||
    action === "rollback" ||
    action === "progress" ||
    (action === "review" && (body.operation === "migrate" || body.operation === "rollback"))
  ) {
    const url = new URL(request.url);
    const receiver = request.headers.get("host") || url.host;
    if (request.headers.get("origin") !== url.protocol + "//" + receiver || (site && site !== "same-origin"))
      throw new PublicPackError("unauthorized");
  }
  if (action === "coverage") {
    if (
      Object.keys(body).some((key) => !["action", "ids"].includes(key)) ||
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 2 ||
      new Set(ids).size !== ids.length
    )
      throw new PublicPackError("invalid_request");
    const shards = ids.map(byId);
    if (shards[0].family !== shards.at(-1)?.family) throw new PublicPackError("invalid_request");
    return withPublicFiles(shards, async (files) => {
      const { publicCoverage } = await import("@/features/benchmark/public-adapter");
      try {
        return await publicCoverage(files);
      } catch (e) {
        if (e instanceof Error && "code" in e) throw e;
        throw new PublicPackError("bad_sample");
      }
    });
  }
  const keys =
    action === "sample" || action === "preview"
      ? ["action", "ids", "count", "seed", "subject", "strategy", ...(action === "sample" ? ["expectedDraw"] : [])]
      : action === "review"
        ? ["action", "id", "operation"]
        : ["action", "id"];
  if (Object.keys(body).some((k) => !keys.includes(k))) throw new PublicPackError("invalid_request");
  if (action === "sample" || action === "preview") {
    if (
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 2 ||
      new Set(ids).size !== ids.length ||
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 100 ||
      typeof seed !== "string" ||
      !seed.trim() ||
      seed.length > 80 ||
      (strategy !== undefined && (strategy !== "balanced" || subject !== undefined)) ||
      (expectedDraw !== undefined && (typeof expectedDraw !== "string" || !/^[a-f0-9]{64}$/.test(expectedDraw))) ||
      (subject !== undefined && (typeof subject !== "string" || !publicSubjects.includes(subject)))
    )
      throw new PublicPackError("invalid_request");
    const shards = ids.map(byId);
    if (shards[0].family !== shards.at(-1)?.family) throw new PublicPackError("invalid_request");
    if ((subject || strategy) && shards[0].family !== "mmmlu") throw new PublicPackError("invalid_request");
    return withPublicFiles(shards, async (files) => {
      const { samplePublicPacks, previewPublicDraw, DrawChangedError } = await import("@/features/benchmark/public-adapter");
      const options = { count, seed, subject, strategy, expectedDraw } as const;
      try {
        if (action === "preview") return await previewPublicDraw(files, options, true);
        return {
          pack: await measurePublicPhase(
            request,
            "sample",
            shards,
            () => samplePublicPacks(files, options, true),
            count * shards.length,
          ),
        };
      } catch (e) {
        if (e instanceof DrawChangedError) throw new PublicPackError("draw_changed");
        if (e instanceof Error && "code" in e) throw e;
        throw new PublicPackError("bad_sample");
      }
    });
  }
  if (action === "status") return operationStatus(request, String(body.id));
  const shard = byId(body.id);
  switch (action) {
    case "progress":
      return packProgress(request, shard);
    case "metadata":
      return publicMetadata(shard, request.signal);
    case "review":
      return reviewPackOperation(request, body.operation as PackAction, shard);
    case "migrate":
    case "rollback":
      return commitPackOperation(request, action, shard, () =>
        measurePublicPhase(request, action, [shard], () =>
          movePublicCache(shard, action === "rollback", request.signal),
        ),
      );
    case "install":
      return commitPackOperation(request, "install", shard, () =>
        measurePublicPhase(request, "install", [shard], () => installPublicPack(shard, request.signal)),
      );
    case "remove":
      return commitPackOperation(request, "remove", shard, () => removePublicPack(shard));
    case "verify":
      return measurePublicPhase(request, "verify", [shard], () =>
        withPublicFiles([shard], async () => ({ ok: true, bytes: shard.bytes, sha256: shard.sha256 })),
      );
    default:
      throw new PublicPackError("invalid_request");
  }
}

export async function POST(request: Request) {
  try {
    return Response.json(await actionFor(request), { headers });
  } catch (e) {
    return errorResponse(e);
  }
}
