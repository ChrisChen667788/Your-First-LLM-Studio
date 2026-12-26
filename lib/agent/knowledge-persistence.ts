import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync,
  renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { DurableJsonStoreError } from "@/features/persistence/durable-json-store";

// Knowledge upgrades must fail closed, including malformed JSON: unlike the
// generic recovery store, this reader never quarantines or replaces source bytes.
export function readKnowledgeJson<T>(file: string, initial: () => T): T {
  if (!existsSync(file)) return initial();
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    throw new DurableJsonStoreError("store_invalid", file, "Knowledge JSON is unreadable; original file retained.");
  }
}

function stage(file: string, content: string) {
  const descriptor = openSync(file, "wx", 0o600);
  try {
    writeFileSync(descriptor, content, "utf8");
    fsyncSync(descriptor);
  } finally { closeSync(descriptor); }
}

function acquireKnowledgeLock(file: string) {
  const lockFile = `${file}.lock`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try { return openSync(lockFile, "wx", 0o600); } catch (error) {
      if (!error || typeof error !== "object" || !("code" in error) || error.code !== "EEXIST") throw error;
      let abandoned = false;
      try {
        const { pid } = JSON.parse(readFileSync(lockFile, "utf8"));
        if (Number.isSafeInteger(pid) && pid > 0 && Date.now() - statSync(lockFile).mtimeMs > 30_000) {
          try { process.kill(pid, 0); } catch (reason) {
            abandoned = Boolean(reason && typeof reason === "object" && "code" in reason && reason.code === "ESRCH");
          }
        }
      } catch { /* Unknown owners require operator inspection, not automatic lock removal. */ }
      if (abandoned && attempt === 0) { rmSync(lockFile); continue; }
      throw new DurableJsonStoreError("store_locked", file, "Knowledge index is locked; retry after the writer finishes.");
    }
  }
  throw new DurableJsonStoreError("store_locked", file, "Knowledge index is locked.");
}

export function updateKnowledgeJson<T>(file: string, initial: () => T,
  mutate: (current: T) => T, validate: (value: T) => void): T {
  mkdirSync(path.dirname(file), { recursive: true });
  const lockFile = `${file}.lock`;
  const lock = acquireKnowledgeLock(file);
  const nonce = `${process.pid}.${randomUUID()}`;
  const candidateFile = `${file}.${nonce}.tmp`;
  const backupFile = `${file}.bak`;
  const backupCandidate = `${backupFile}.${nonce}.tmp`;
  try {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() }));
    fsyncSync(lock);
    const current = readKnowledgeJson(file, initial);
    validate(current);
    const next = mutate(current);
    validate(next);
    if (next === current) return current;
    const previousBytes = existsSync(file) ? readFileSync(file, "utf8") : null;
    // Prepare all writes before the single corpus commit. Failed parsing,
    // indexing, locking or staging leaves both primary and backup untouched.
    if (existsSync(backupFile) && !statSync(backupFile).isFile()) {
      throw new Error("Knowledge backup destination is not a file; corpus retained.");
    }
    stage(candidateFile, `${JSON.stringify(next, null, 2)}\n`);
    if (previousBytes !== null) stage(backupCandidate, previousBytes);
    renameSync(candidateFile, file);
    // The primary is now committed. Backup rotation is secondary; a failure
    // must not report an aborted transaction or destroy the prior valid backup.
    if (previousBytes !== null) {
      try { renameSync(backupCandidate, backupFile); } catch {
        console.warn("Knowledge corpus committed; previous backup retained because backup rotation failed.");
      }
    }
    try {
      const directory = openSync(path.dirname(file), "r");
      try { fsyncSync(directory); } finally { closeSync(directory); }
    } catch { /* Directory fsync is not available on every filesystem. */ }
    return next;
  } finally {
    closeSync(lock);
    rmSync(candidateFile, { force: true });
    rmSync(backupCandidate, { force: true });
    rmSync(lockFile, { force: true });
  }
}
