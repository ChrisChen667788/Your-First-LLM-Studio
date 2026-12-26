import { assertOriginalWritable, cacheRoutes, resolveReplica } from "./public-cache";
import { lstatSync, unlinkSync } from "node:fs";
import { rename, unlink } from "node:fs/promises";
import path from "node:path";
import {
  directory,
  location,
  regular,
  stamp,
  verified,
  directoryIdentity,
  requireSpace,
  writeFrom,
  matches,
} from "./public-store-files";
export { packDestination } from "./public-store-files";
import { DurableJsonStoreError, withDurableFileLock } from "@/features/persistence/durable-json-store";
import { checkPin, openPublicDownload, PublicPackError } from "./public-store-http";
import type { PublicShard } from "./public-catalog";

const transfers = new Map<string, Promise<{ ok: true; cached: boolean; resumedBytes: number }>>();

export function packFailure(error: unknown) {
  if (error instanceof PublicPackError) return error;
  if (error instanceof DurableJsonStoreError && error.code === "store_locked")
    return new PublicPackError("busy");
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return new PublicPackError(code === "ENOSPC" || code === "EDQUOT" ? "no_space" : "storage_unavailable");
}

// If a drive disappears, the lock release cannot unlink its file. On reconnection,
// recover only the exact lock already released by this process, never an active
// lock, a replacement file at the same path, or another worker's lock.
const completedLocks = new Map<string, string>();
async function withPackLock<T>(file: string, action: () => Promise<T>) {
  const lock = file + ".lock";
  const previous = completedLocks.get(lock);
  if (previous && regular(lock) && stamp(lock) === previous) unlinkSync(lock);
  let acquired: string | undefined;
  try {
    return await withDurableFileLock(file, async () => {
      acquired = stamp(lock);
      return action();
    });
  } finally {
    if (acquired) {
      if (completedLocks.size >= 256) completedLocks.clear();
      completedLocks.set(lock, acquired);
    }
  }
}

export async function publicPackStatus(shards: PublicShard[]) {
  const route = cacheRoutes();
  const migrated: string[] = [],
    fallback: string[] = [];
  const installed: string[] = [],
    damaged: string[] = [],
    busy: string[] = [];
  const partial: Record<string, number> = {};
  for (const s of shards) {
    const { original: root, moved, folder } = route(s);
    if (moved) {
      migrated.push(s.id);
      if (await resolveReplica(folder, s, false)) {
        installed.push(s.id);
        continue;
      }
      fallback.push(s.id);
    }
    if (!root) continue;
    const file = location(root, s);
    if (transfers.has(file)) busy.push(s.id);
    const size = regular(file + ".part")?.size;
    if (size && size <= s.bytes) partial[s.id] = size;
    try {
      if (regular(file)) ((await matches(file, s)) ? installed : damaged).push(s.id);
    } catch (error) {
      // A concurrent operator may have finished removing this subset.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return {
    installed,
    damaged,
    busy,
    partial,
    ...(migrated.length && { migrated, fallback }),
    ...(process.env.FIRST_LLM_PUBLIC_PACKS_TARGET?.trim() && { canMigrate: true }),
  };
}

async function discard(file: string) {
  verified.delete(file);
  if (regular(file)) await unlink(file);
}

async function publish(work: string, file: string, s: PublicShard, initial: string) {
  if (initial !== directoryIdentity(path.dirname(file))) throw new PublicPackError("storage_unavailable");
  if (!(await matches(work, s, true))) throw new PublicPackError("integrity");
  if (await matches(file, s)) return true;
  await rename(work, file);
  verified.delete(work);
  if (!(await matches(file, s, true))) throw new PublicPackError("damaged");
  return false;
}

async function transfer(file: string, s: PublicShard, signal: AbortSignal) {
  const parent = path.dirname(file);
  const initial = directoryIdentity(parent);
  if (await matches(file, s)) return { ok: true as const, cached: true, resumedBytes: 0 };
  const work = file + ".part";
  let offset = regular(work)?.size ?? 0;
  if (offset > s.bytes || (offset === s.bytes && !(await matches(work, s, true)))) {
    await discard(work);
    offset = 0;
  }
  // Some mirrors ignore Range. Preserve the old partial until the complete
  // response passes verification, even when the replacement disconnects sooner.
  // The import staging path is protected by the same per-shard lock.
  let staging = work;
  try {
    if (offset < s.bytes) {
      requireSpace(parent, s.bytes - offset);
      const stream = await openPublicDownload(s, offset, signal);
      try {
        if (directoryIdentity(parent) !== initial) throw new PublicPackError("storage_unavailable");
        if (offset && !stream.resumedBytes) staging = file + ".import";
        offset = stream.resumedBytes;
        requireSpace(parent, s.bytes - offset);
        if ((await writeFrom(staging, offset, stream.chunks, s.bytes)) !== s.bytes)
          throw new PublicPackError("upstream");
      } finally {
        await stream.cancel();
      }
    }
    const cached = await publish(staging, file, s, initial);
    if (staging !== work) await discard(work);
    return { ok: true as const, cached, resumedBytes: offset };
  } catch (error) {
    // Keep a bounded prefix on disconnect or ENOSPC. A wrong hash or invalid range cannot be resumed.
    if (
      staging === work &&
      error instanceof PublicPackError &&
      ["integrity", "resume_mismatch"].includes(error.code) &&
      directoryIdentity(parent) === initial
    )
      await discard(work);
    throw error;
  } finally {
    if (staging !== work && directoryIdentity(parent) === initial) await discard(staging);
  }
}

async function* uploadChunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } catch {
    throw new PublicPackError("integrity");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Treat a user-provided copy exactly as an untrusted download. A failed import must not
// truncate a resumable network transfer, even when it targets the same revision.
export async function importPublicPack(s: PublicShard, body: ReadableStream<Uint8Array>) {
  checkPin(s);
  assertOriginalWritable(s);
  const root = directory(true);
  if (!root) throw new PublicPackError("storage_unavailable");
  const file = location(root, s);
  return withPackLock(file, async () => {
    const initial = directoryIdentity(root);
    const work = file + ".import";
    requireSpace(root, s.bytes);
    try {
      if ((await writeFrom(work, 0, uploadChunks(body), s.bytes)) !== s.bytes)
        throw new PublicPackError("integrity");
      const cached = await publish(work, file, s, initial);
      await discard(file + ".part");
      return { ok: true, cached, resumedBytes: 0 };
    } finally {
      if (initial === directoryIdentity(root)) await discard(work);
    }
  });
}

export async function installPublicPack(s: PublicShard, signal: AbortSignal) {
  checkPin(s);
  assertOriginalWritable(s);
  const root = directory(true);
  if (!root) throw new PublicPackError("storage_unavailable");
  const file = location(root, s);
  let flight = transfers.get(file);
  if (!flight) {
    flight = withPackLock(file, () => transfer(file, s, signal)).finally(() => transfers.delete(file));
    transfers.set(file, flight);
  }
  return flight;
}

export async function removePublicPack(s: PublicShard) {
  assertOriginalWritable(s);
  const root = directory();
  if (root) {
    const file = location(root, s);
    await withPackLock(file, async () => {
      assertOriginalWritable(s);
      await discard(file + ".part");
      await discard(file + ".import");
      await discard(file);
    });
  }
  return { ok: true };
}

export async function withPublicFiles<T>(
  shards: PublicShard[],
  read: (files: { shard: PublicShard; path: string }[]) => Promise<T>,
) {
  const route = cacheRoutes();
  const files: { shard: PublicShard; path: string }[] = [];
  async function withNext(index: number): Promise<T> {
    if (index === shards.length) return read(files);
    const shard = shards[index];
    const { original, moved, folder } = route(shard);
    const replica = moved && (await resolveReplica(folder, shard, true));
    if (!replica && !original) throw new PublicPackError(moved ? "storage_unavailable" : "not_installed");
    const file = replica || location(original!, shard);
    files.push({ shard, path: file });
    if (!regular(file)) throw new PublicPackError("not_installed");
    // Switched shards are immutable. Keep the source readable even if it is
    // mounted read-only and reject a replacement while parsing.
    if (moved || !(lstatSync(path.dirname(file)).mode & 0o222)) {
      const before = stamp(file);
      if (!replica && !(await matches(file, shard, true))) throw new PublicPackError("damaged");
      const result = await withNext(index + 1);
      if (before !== stamp(file)) throw new PublicPackError("damaged");
      return result;
    }
    return withPackLock(file, async () => {
      const before = stamp(file);
      if (!(await matches(file, shard, true))) throw new PublicPackError("damaged");
      const result = await withNext(index + 1);
      if (before !== stamp(file)) throw new PublicPackError("damaged");
      return result;
    });
  }
  return withNext(0);
}

// Removal is approved for a particular local copy, including unfinished work.
export function packCopyStamp(shard: PublicShard) {
  const root = directory();
  if (!root) return [];
  const file = location(root, shard);
  return [file, file + ".part", file + ".import"].map((p) => (regular(p) ? stamp(p) : null));
}
