import { createHash } from "node:crypto";
import { constants, lstatSync, mkdirSync, realpathSync, statfsSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { getLocalAgentDataDir } from "@/lib/agent/data-dir";
import { fileStamp, storageIdentity } from "@/features/models/transfer-integrity";
import { checkPin, PublicPackError } from "./public-store-http";
import type { PublicShard } from "./public-catalog";

export const noFollow = constants.O_NOFOLLOW || 0;
export const verified = new Map<string, string>();

export function directory(create = false) {
  const custom = process.env.FIRST_LLM_PUBLIC_PACKS_DIR?.trim();
  const base = custom || path.resolve(getLocalAgentDataDir());
  if (!path.isAbsolute(base)) throw new PublicPackError("storage_unavailable");
  const dest = path.join(base, "public-packs-v1");
  // Never recreate an operator-selected directory when removable storage is absent.
  if (custom && !statSync(base).isDirectory()) throw new PublicPackError("storage_unavailable");
  if (process.platform === "darwin" && dest.startsWith("/Volumes/")) storageIdentity(dest);
  if (create && !lstatSync(dest, { throwIfNoEntry: false })) {
    try {
      mkdirSync(dest, { mode: 0o700, recursive: !custom });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  const stat = lstatSync(dest, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isDirectory()) throw new PublicPackError("storage_unavailable");
  return realpathSync(dest);
}

export function location(root: string, s: PublicShard) {
  checkPin(s);
  // Different revisions and checksums can coexist. Do not overwrite the previous snapshot.
  const key = createHash("sha256").update([s.repo, s.revision, s.file, s.sha256].join("/")).digest("hex");
  return path.join(root, key + path.extname(s.file));
}

export function regular(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new PublicPackError("storage_unavailable");
  return stat;
}

export function stamp(file: string) {
  return statSync(file).dev + ":" + fileStamp(file);
}

export async function matches(file: string, s: PublicShard, force = false) {
  if (regular(file)?.size !== s.bytes) return false;
  const before = stamp(file);
  if (!force && verified.get(file) === before) return true;
  const hash = createHash("sha256");
  const source = await open(file, constants.O_RDONLY | noFollow);
  try {
    for await (const chunk of source.createReadStream({ end: s.bytes - 1, autoClose: false }))
      hash.update(chunk);
  } finally {
    await source.close();
  }
  if (stamp(file) !== before || hash.digest("hex") !== s.sha256) return false;
  if (verified.size >= 256) verified.clear();
  verified.set(file, before);
  return true;
}

export function directoryIdentity(parent: string) {
  const stat = lstatSync(parent);
  if (!stat.isDirectory()) throw new PublicPackError("storage_unavailable");
  return [stat.dev, stat.ino].join(":");
}

export function requireSpace(parent: string, bytes: number) {
  const fs = statfsSync(parent);
  if (fs.bavail * fs.bsize < bytes + fs.bsize) throw new PublicPackError("no_space");
}

export async function writeFrom(
  work: string,
  offset: number,
  chunks: AsyncIterable<Uint8Array>,
  size: number,
  exclusive = false,
) {
  const flags =
    constants.O_WRONLY | noFollow | (!exclusive && regular(work) ? 0 : constants.O_CREAT | constants.O_EXCL);
  const handle = await open(work, flags, 0o600);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || (offset && stat.size !== offset))
      throw new PublicPackError("storage_unavailable");
    if (!offset) await handle.truncate(0);
    let position = offset;
    for await (const chunk of chunks) {
      if (position + chunk.byteLength > size) throw new PublicPackError("integrity", 413);
      let written = 0;
      while (written < chunk.byteLength) {
        const result = await handle.write(chunk, written, chunk.byteLength - written, position);
        if (!result.bytesWritten) throw new PublicPackError("storage_unavailable");
        written += result.bytesWritten;
        position += result.bytesWritten;
      }
    }
    await handle.sync();
    return position;
  } finally {
    await handle.close();
  }
}

// A preview must not create directories, locks or partial files. Bind an
// approval to the storage root, including the volume actually mounted there.
export function packDestination() {
  const base = process.env.FIRST_LLM_PUBLIC_PACKS_DIR?.trim() || path.resolve(getLocalAgentDataDir());
  const root = directory();
  let ancestor = base;
  while (!lstatSync(ancestor, { throwIfNoEntry: false }) && ancestor !== path.dirname(ancestor))
    ancestor = path.dirname(ancestor);
  const real = realpathSync(ancestor);
  const dest = root ?? path.resolve(real, path.relative(ancestor, base), "public-packs-v1");
  const disk = statfsSync(root ?? real);
  const identity = [dest, directoryIdentity(real), root ? directoryIdentity(root) : null];
  return { dest, identity, freeBytes: disk.bavail * disk.bsize };
}
