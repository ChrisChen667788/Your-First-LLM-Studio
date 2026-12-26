import { createHash, randomUUID } from "node:crypto";
import { closeSync, fstatSync, fsyncSync, openSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { withDurableFileLockSync } from "@/features/persistence/durable-json-store";
import type { StoredBenchmarkLog } from "./log-store";

type Pointer = {
  id: string; runId?: string; generatedAt: string; hasResults: boolean;
  start: number; bytes: number; sha: string;
};
export type LogIndex = { rows: Pointer[]; read(pointer: Pointer): StoredBenchmarkLog };
type Cache = { key: string; rows: Pointer[]; dirty: boolean };
let cache: Cache | undefined;
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

function pointer(row: StoredBenchmarkLog, start: number, raw: Buffer): Pointer {
  return {
    id: row.id, runId: row.runId, generatedAt: row.generatedAt, hasResults: !!row.results?.length,
    start, bytes: raw.length, sha: hash(raw),
  };
}

function chronological(a: Pointer, b: Pointer) {
  return a.generatedAt.localeCompare(b.generatedAt) || a.start - b.start;
}

// Bound cold-start memory to a block plus the largest record. Split before
// decoding UTF-8 so a code point crossing a block boundary stays intact.
function scan(fd: number, size: number) {
  const rows: Pointer[] = [];
  const block = Buffer.allocUnsafe(128 * 1024);
  let parts: Buffer[] = [];
  let start = 0;
  function consume(tail: Buffer) {
    const raw = parts.length ? Buffer.concat([...parts,tail]) : tail;
    parts = [];
    try {
      const row: StoredBenchmarkLog = JSON.parse(raw.toString("utf8"));
      if (typeof row.id === "string" && typeof row.generatedAt === "string")
        rows.push(pointer(row, start, raw));
    } catch {
      // Same handling as the existing JSONL reader for incomplete entries.
    }
    start += raw.length + 1;
  }
  for (let position = 0; position < size;) {
    const length = readSync(fd, block, 0, Math.min(block.length, size - position), position);
    if (!length) throw new Error("评测归档已变化，请重试。");
    position += length;
    const data = block.subarray(0, length);
    let offset = 0;
    for (let i = data.indexOf(10); i >= 0; i = data.indexOf(10, offset)) {
      consume(data.subarray(offset, i));
      offset = i + 1;
    }
    if (offset < length) parts.push(Buffer.from(data.subarray(offset)));
  }
  if (parts.length) consume(Buffer.alloc(0));
  return rows.sort(chronological);
}

function restore(file: string, key: string): Cache | undefined {
  try {
    const value = JSON.parse(readFileSync(file, "utf8"));
    if (value.key !== key || !Array.isArray(value.rows) ||
        value.sha !== hash(JSON.stringify([key, value.rows]))) return;
    return { key, rows: value.rows, dirty: false };
  } catch { return; }
}

// This companion is disposable, contains no questions or answers, and can
// never make an otherwise valid read or append fail (e.g. read-only archive).
function save(file: string, entry: Cache) {
  try {
    // Only serialize publishers of the derived index. The JSONL archive stays
    // readable on contention and is the only recovery source (no .bak copies).
    withDurableFileLockSync(file, () => {
      const { key, rows } = entry;
      const sha = hash(JSON.stringify([key, rows]));
      const temp = file + "." + randomUUID() + ".tmp";
      const fd = openSync(temp, "wx", 0o600);
      try {
        try {
          writeFileSync(fd, JSON.stringify({ key, rows, sha }));
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        renameSync(temp, file);
        entry.dirty = false;
      } finally {
        if (entry.dirty) rmSync(temp, { force: true });
      }
    });
  } catch {
    // A busy lock or read-only volume leaves the in-memory index usable.
    // Retry publication on the next read while the entry is dirty.
  }
}

type Stat = {dev: bigint; ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint};
export const logRevision = (s: Stat) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join("/");

// Increment only for a known append to our exact file revision. Other writers,
// truncation or a partial old line force a fresh cold scan on the next read.
export function indexAppendedLog(before: Stat | undefined, after: Stat, row: StoredBenchmarkLog, raw: Buffer) {
  if (!cache || !before || cache.key !== logRevision(before) || after.dev !== before.dev ||
      after.ino !== before.ino || after.size - before.size !== BigInt(raw.length + 1) ||
      !cache.rows.some(r => r.start + r.bytes + 1 === Number(before.size))) return;
  const next = pointer(row, Number(before.size), raw);
  if (!cache.rows.length || chronological(cache.rows[cache.rows.length - 1], next) <= 0) cache.rows.push(next);
  else { cache.rows.push(next); cache.rows.sort(chronological); }
  cache.key = logRevision(after);
  cache.dirty = true;
}

export function withLogIndex<T>(file: string, fn: (index: LogIndex) => T): T {
  let fd: number;
  try { fd = openSync(file, "r"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    cache = undefined;
    return fn({ rows: [], read: () => { throw new Error("没有评测归档。"); } });
  }
  try {
    const stat = fstatSync(fd, { bigint: true });
    const size = Number(stat.size);
    const key = logRevision(stat);
    const sidecar = file + ".offsets-v1.json";
    if (!cache || cache.key !== key)
      cache = restore(sidecar, key) ?? { key, rows: scan(fd, size), dirty: true };
    if (cache.dirty) save(sidecar, cache);
    const rows = cache.rows;
    return fn({rows, read(entry) {
      const {start,bytes} = entry;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(bytes) || start < 0 || bytes <= 0 || start+bytes > size)
        throw new Error("评测归档位置无效。");
      const buffer = Buffer.allocUnsafe(bytes);
      for (let n=0; n<bytes;) {
        const count = readSync(fd, buffer, n, bytes-n, start+n);
        if (!count) throw new Error("评测归档已变化，请重试。");
        n += count;
      }
      if (hash(buffer) !== entry.sha) throw new Error("评测归档校验失败，请重试。");
      const row: StoredBenchmarkLog = JSON.parse(buffer.toString("utf8"));
      if (row.id !== entry.id || row.runId !== entry.runId) throw new Error("归档编号不匹配。");
      return row;
    }});
  } finally { closeSync(fd); }
}
