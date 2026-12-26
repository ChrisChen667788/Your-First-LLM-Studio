#!/usr/bin/env node
// Offline recovery of the local comparison database only. No model access,
// network calls or modification of existing primary, backup or legacy records.
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, constants, copyFileSync, existsSync, fsyncSync, linkSync, lstatSync, openSync, rmSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { resolveLocalDataRoot, supportsLocalNode } from "../lib/agent/local-data-root.mjs";
import { parseArgs } from "node:util";

function verify(file) {
  if (!lstatSync(file).isFile()) throw new Error();
  const {DatabaseSync} = process.getBuiltinModule("node:sqlite");
  const db = new DatabaseSync(file, {readOnly:true});
  try {
    if (db.prepare("PRAGMA user_version").get().user_version !== 2 ||
        db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
        db.prepare("PRAGMA foreign_key_check").get() ||
        !db.prepare("SELECT token FROM history_revision").get()?.token ||
        !db.prepare("SELECT 1 FROM history_source").get()) throw new Error();
    let count = 0;
    for (const item of db.prepare(`SELECT s.id,s.jobs,s.project,s.total,d.payload,d.sha
      FROM summaries s LEFT JOIN details d ON s.id=d.id`).iterate()) {
      if (createHash("sha256").update(item.payload).digest("hex") !== item.sha) throw new Error();
      const row=JSON.parse(item.payload);
      if (row.id !== item.id || JSON.stringify(row.jobs) !== item.jobs ||
          row.plan.totalCalls !== item.total || (row.plan.input.pack.scope?.projectId ?? null) !== item.project) throw new Error();
      count++;
    }
    return count;
  } finally { db.close(); }
}

function restore(file,backup) {
  // Same lock used by v1 and v2 writers. Never replace a live or damaged primary.
  const lock=join(file,"..","benchmark-upgrades-v1.json.lock");
  const fd=openSync(lock,"wx",0o600);
  const temp=file+"."+randomUUID()+".recovery";
  try {
    writeFileSync(fd,JSON.stringify({pid:process.pid,acquiredAt:new Date().toISOString()}));
    if (existsSync(file) || ["-journal","-wal","-shm"].some(s=>existsSync(file+s))) throw new Error();
    copyFileSync(backup,temp,constants.COPYFILE_EXCL);
    const count=verify(temp);
    const copied=openSync(temp,"r");
    try { fsyncSync(copied); } finally { closeSync(copied); }
    // Same-volume, atomic, no-clobber publish. Unsupported filesystems fail closed.
    linkSync(temp,file);
    return count;
  } finally {
    closeSync(fd);
    rmSync(lock,{force:true});
    rmSync(temp,{force:true});
  }
}

try {
  const {values}=parseArgs({options:{"data-dir":{type:"string"},restore:{type:"boolean"}}});
  if (!supportsLocalNode()) throw new Error();
  const {dir,source}=resolveLocalDataRoot(values["data-dir"]);
  if (source==="legacy") console.error("Using the previous data directory. No files were moved.");
  const file=join(dir,"benchmark-upgrades-v2.sqlite");
  const backup=file+".bak";
  if (["-journal","-wal","-shm"].some(s=>existsSync(backup+s))) throw new Error();
  const count=values.restore ? restore(file,backup) : verify(backup);
  console.log(JSON.stringify({ok:true,restored:!!values.restore,comparisons:count}));
} catch (error) {
  if (!supportsLocalNode()) console.error("Recovery requires Node 22.13 or later in the 22.x line.");
  else if (error.code==="ambiguous_history") console.error(error.message);
  else console.error("Recovery stopped. Close Studio, check the data directory and backup, keep any existing database and journals. Use --restore only when the primary is absent on a drive supporting hard links.");
  process.exitCode=1;
}
