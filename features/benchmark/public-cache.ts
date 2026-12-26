import { createHash } from "node:crypto";
import { constants, lstatSync, realpathSync, statfsSync } from "node:fs";
import { mkdtemp, open, rename, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { getLocalAgentDataDir, getLocalAgentDataPath } from "@/lib/agent/data-dir";
import { outsideWebOutput, resolveLocalDataRoot } from "@/lib/agent/local-data-root.mjs";
import { storageIdentity } from "@/features/models/transfer-integrity";
import {
  readDurableJsonStore,
  updateDurableJsonStore,
  withDurableFileLock,
} from "@/features/persistence/durable-json-store";
import type { PublicShard } from "./public-catalog";
import { PublicPackError } from "./public-store-http";
import {
  directory,
  directoryIdentity,
  location,
  matches,
  noFollow,
  regular,
  requireSpace,
  stamp,
  writeFrom,
} from "./public-store-files";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const fingerprint = z.string().regex(/^[\da-f]{64}$/);
const routes = z
  .array(
    z
      .object({
        key: fingerprint,
        original: fingerprint,
        destination: fingerprint,
        folder: fingerprint,
      })
      .strict(),
  )
  .max(512);
type Routes = z.infer<typeof routes>;

// No persisted or browser-supplied path is followed. Only an operator-provided,
// pre-existing parent is eligible. Each immutable revision has a separate copy.
const originalRoot = () =>
  path.resolve(process.env.FIRST_LLM_PUBLIC_PACKS_DIR?.trim() || getLocalAgentDataDir(), "public-packs-v1");
const targetRoot = () => process.env.FIRST_LLM_PUBLIC_PACKS_TARGET?.trim();
const routeKey = (s: PublicShard) => digest(location(originalRoot(), s));
const store = () => ({
  filePath: getLocalAgentDataPath("public-pack-locations.json"),
  initial: (): Routes => [],
  validate: (v: unknown): v is Routes => routes.safeParse(v).success,
});

function identify(dir: string) {
  const stat = lstatSync(dir);
  if (!stat.isDirectory()) throw new PublicPackError("storage_unavailable");
  // A macOS volume can be assigned a different dev number on remount.
  return digest([dir, storageIdentity(path.join(dir, "pack")), stat.ino].join("\n"));
}

function replicaIdentity(folder: string) {
  const inode = lstatSync(folder);
  if (!inode.isDirectory() || inode.dev !== lstatSync(path.dirname(folder)).dev)
    throw new PublicPackError("storage_unavailable");
  return digest(String(inode.ino));
}

function target() {
  const root = targetRoot();
  if (
    !root ||
    !path.isAbsolute(root) ||
    path.resolve(root) === path.parse(root).root ||
    !outsideWebOutput(root, process.cwd())
  )
    throw new PublicPackError("storage_unavailable");
  const base = resolveLocalDataRoot(root).dir;
  if (!lstatSync(base).isDirectory()) throw new PublicPackError("storage_unavailable");
  const dest = realpathSync(base);
  const baseSource = originalRoot();
  const source = lstatSync(baseSource, { throwIfNoEntry: false }) ? realpathSync(baseSource) : baseSource;
  if (dest === source || dest.startsWith(source + path.sep)) throw new PublicPackError("storage_unavailable");
  const fs = statfsSync(dest);
  return { dest, identity: identify(dest), freeBytes: fs.bavail * fs.bsize };
}

function replica(base: string, s: PublicShard) {
  return path.join(base, "first-llm-" + path.parse(location(base, s)).name);
}

export function cacheRoutes() {
  const rows = readDurableJsonStore(store());
  const active = new Map(rows.map((row) => [row.key, row]));
  let disk: ReturnType<typeof target> | null = null;
  if (rows.length)
    try {
      disk = target();
    } catch {
      /* Use the pinned original when disconnected. */
    }
  let original: string | null;
  try {
    original = directory();
  } catch (e) {
    if (!rows.length) throw e;
    original = null;
  }
  let originalIdentity: string | undefined;
  return (s: PublicShard) => {
    const row = active.get(routeKey(s));
    if (!row) return { original, moved: false };
    if (original && !originalIdentity) originalIdentity = identify(original);
    const fallback = originalIdentity === row.original ? original : null;
    if (disk && disk.identity === row.destination) {
      const folder = replica(disk.dest, s);
      try {
        if (replicaIdentity(folder) === row.folder) return { original: fallback, moved: true, folder };
      } catch {
        /* No read from a different drive or a replaced folder. */
      }
    }
    return { original: fallback, moved: true };
  };
}

export function assertOriginalWritable(s: PublicShard) {
  const key = routeKey(s);
  if (lstatSync(getLocalAgentDataPath("public-pack-switch-" + key + ".lock"), { throwIfNoEntry: false }))
    throw new PublicPackError("busy");
  if (readDurableJsonStore(store()).some((row) => row.key === key)) throw new PublicPackError("switched");
}

export async function resolveReplica(folder: string | undefined, s: PublicShard, force: boolean) {
  if (folder) {
    const file = location(folder, s);
    try {
      if (await matches(file, s, force)) return file;
    } catch {
      /* Missing, replaced or unplugged. Verify the original instead. */
    }
  }
}

export function migrationScope(s: PublicShard, rollback: boolean) {
  const root = directory();
  if (!root) throw new PublicPackError("not_installed");
  const original = identify(root);
  const file = location(root, s);
  if (!regular(file)) throw new PublicPackError("not_installed");
  if (regular(file + ".lock")) throw new PublicPackError("busy");
  const key = routeKey(s);
  const row = readDurableJsonStore(store()).find((item) => item.key === key);
  if (row && row.original !== original) throw new PublicPackError("storage_unavailable");
  const disk = rollback ? null : target();
  const dest = disk ? replica(disk.dest, s) : root;
  const folder = disk && lstatSync(dest, { throwIfNoEntry: false }) ? directoryIdentity(dest) : null;
  if (folder) replicaIdentity(dest);
  const copy = folder ? location(dest, s) : null;
  const fileStamp = copy && regular(copy) ? stamp(copy) : null;
  const fs = statfsSync(root);
  const freeBytes = disk?.freeBytes ?? fs.bavail * fs.bsize;
  return {
    dest,
    freeBytes,
    originalRoot: root,
    original,
    disk,
    file,
    row,
    identity: [original, disk?.identity, folder, fileStamp, row, stamp(file)],
    required: !disk || fileStamp ? 0 : s.bytes,
    sameDevice: disk ? lstatSync(root).dev === lstatSync(disk.dest).dev : null,
  };
}

async function stageCopy(scope: ReturnType<typeof migrationScope>, s: PublicShard, signal: AbortSignal) {
  const { disk, dest, file } = scope;
  if (!disk) throw new PublicPackError("review");
  if (lstatSync(dest, { throwIfNoEntry: false })) {
    if (!(await matches(location(dest, s), s, true))) throw new PublicPackError("damaged");
    return;
  }
  requireSpace(disk.dest, s.bytes);
  const staging = await mkdtemp(path.join(disk.dest, ".first-llm-copy-"));
  const temporary = location(staging, s);
  const identity = directoryIdentity(staging);
  const check = () => {
    if (signal.aborted) throw new PublicPackError("timeout");
    if (disk.identity !== target().identity || directoryIdentity(staging) !== identity)
      throw new PublicPackError("storage_unavailable");
  };
  try {
    check();
    const source = await open(file, constants.O_RDONLY | noFollow);
    try {
      const chunks = source.createReadStream({ autoClose: false, end: s.bytes - 1 });
      await writeFrom(temporary, 0, chunks, s.bytes, true);
    } finally {
      await source.close();
    }
    check();
    if (!(await matches(temporary, s, true))) throw new PublicPackError("integrity");
    check();
    if (lstatSync(dest, { throwIfNoEntry: false })) throw new PublicPackError("review");
    await rename(staging, dest);
  } catch (error) {
    try {
      if (disk.identity === target().identity && directoryIdentity(staging) === identity) {
        if (regular(temporary)) await unlink(temporary);
        await rmdir(staging);
      }
    } catch {
      /* Do not touch a replacement drive or unknown files. */
    }
    throw error;
  }
}

// A verified directory becomes live only when the corresponding local pointer
// is committed. A crash after rename leaves a reusable but inactive copy.
export async function movePublicCache(s: PublicShard, rollback: boolean, signal: AbortSignal) {
  const first = migrationScope(s, rollback);
  const key = routeKey(s);
  return withDurableFileLock(getLocalAgentDataPath("public-pack-switch-" + key), async () => {
    const { original, file, disk, dest } = first;
    if (rollback !== !!first.row) throw new PublicPackError("review");
    if (!(await matches(file, s, true))) throw new PublicPackError("damaged");
    if (disk) await stageCopy(first, s, signal);
    const folder = disk ? replicaIdentity(dest) : "";
    if (disk && !(await matches(location(dest, s), s, true))) throw new PublicPackError("damaged");
    const last = migrationScope(s, rollback);
    if (
      signal.aborted ||
      last.original !== original ||
      last.disk?.identity !== disk?.identity ||
      last.file !== file ||
      last.identity.at(-1) !== first.identity.at(-1) ||
      (disk && folder !== replicaIdentity(dest))
    )
      throw new PublicPackError("review");
    updateDurableJsonStore(store(), (rows) => {
      if (JSON.stringify(rows.find((r) => r.key === key)) !== JSON.stringify(first.row))
        throw new PublicPackError("review");
      return disk
        ? [...rows, { key, original, destination: disk.identity, folder }]
        : rows.filter((row) => row.key !== key);
    });
    return { ok: true, reused: first.required === 0 };
  });
}
