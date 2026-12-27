import { validateFilters, type HistoryCriteria, type HistoryPhase } from "./history-filters";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { getLocalAgentDataDir, getLocalAgentDataPath } from "@/lib/agent/data-dir";
import { DurableJsonStoreError, withDurableFileLockSync } from "@/features/persistence/durable-json-store";
import { materialDigest } from "./upgrade-exposure";
import { probeRecoveryDisk } from "./upgrade-recovery";
import type { UpgradeSession } from "./upgrade-session";
import type { SeenGroup } from "./upgrade-planner";

// Use the same runtime as workspace-acl-database. TypeScript's Node declarations
// here predate node:sqlite. Never bundle a native addon into the desktop package.
type Arg = string | number | null;
type Statement = {
  run(...args: Arg[]): void;
  iterate?(...args: Arg[]): Iterable<Record<string, unknown>>;
  all(...args: Arg[]): Record<string, unknown>[];
  get(...args: Arg[]): Record<string, unknown> | undefined;
};
type Database = {
  prepare(sql: string): Statement;
  exec(sql: string): void;
  close(): void;
  function(name: string, options: { deterministic: boolean; directOnly: boolean }, fn: (value: string | null) => string | null): void;
};
const runtimeRequire = createRequire(import.meta.url);
const legacyPath = () => getLocalAgentDataPath("benchmark-upgrades-v1.json");
const dbPath = () => getLocalAgentDataPath("benchmark-upgrades-v2.sqlite");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export type HistoryStatus = "all" | "pending" | "draft" | "done" | "reuse";
type Summary = {
  id: string; label: string; createdAt: string;
  // Only requested by the local history picker. Keep the original API compact.
  state?: Exclude<HistoryStatus, "all">;
  phase?: Exclude<HistoryPhase, "any"> | null;
  planned?: number;
  parent?: string | null;
  project?: string | null;
  lineage?: string | null;
  baseline?: string | null;
  candidate?: string | null;
};
export type RecentComparison = Summary & {
  project: string; lineage: string; runId: string; baseline: string; candidate: string;
};
export type HistoryTotals = { matches: number; projects: number; planned: number; reusable: number; pending: number; drafts: number };
export type HistoryPage = { stats?: HistoryTotals; interrupted?: Summary[]; recent?: RecentComparison[]; sessions: Summary[]; nextCursor: string | null };
type Options = HistoryCriteria & { model?: string; state?: string; recent?: boolean; limit?: number; cursor?: string; projectId?: string; seriesOf?: string; query?: string };

// Fold user-facing text only. Project and lineage ownership must remain exact.
const searchable = (text: string | null) => text?.normalize("NFKC").toLowerCase() ?? null;

function invalid(): never {
  throw new DurableJsonStoreError("store_corrupt", dbPath(), "换模历史记录不完整，请检查备份。");
}

const schema = `
  CREATE TABLE history_revision (token TEXT NOT NULL);
  CREATE TABLE history_source (stamp TEXT, sha TEXT, dirty INTEGER NOT NULL);
  CREATE TABLE summaries (
    seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
    createdAt TEXT NOT NULL, project TEXT, parent TEXT, total INTEGER NOT NULL,
    jobs TEXT NOT NULL, active INTEGER NOT NULL);
  CREATE INDEX by_project ON summaries(project, seq);
  CREATE INDEX by_parent ON summaries(parent);
  CREATE INDEX by_active ON summaries(active) WHERE active=1;
  CREATE TABLE details (id TEXT PRIMARY KEY REFERENCES summaries(id), payload TEXT NOT NULL, sha TEXT NOT NULL);
  CREATE TABLE seen (
    project TEXT, lineage TEXT, source TEXT, digest TEXT,
    PRIMARY KEY(project,lineage,source,digest)) WITHOUT ROWID;
`;

// Material exposure is monotone for a frozen comparison, including failed
// requests. Never treat a retry or a renamed material as independent evidence.
export function exposedGroups(rows: UpgradeSession[]): SeenGroup[] {
  const seen = new Map<string, SeenGroup>();
  for (const { plan, jobs } of rows) {
    const scope = plan.input.pack.scope;
    if (!scope) continue;
    const trial = jobs.pilot && plan.input.judgement;
    const exposed = trial ? plan.input.pack.cases.filter(c => trial.groups.includes(c.sourceGroupId)) : [];
    // Keep the whole material group in development, even after a failed pilot
    // or an abandoned draft. Synthetic timing probes expose no private material.
    if (jobs.evaluation) exposed.push(...plan.selected);
    for (const {sourceGroupId, prompt} of exposed) {
      const hash = materialDigest(scope.projectId, prompt);
      seen.set(JSON.stringify([scope.projectId, scope.lineageId, sourceGroupId, hash]), {
        scope, sourceGroupId, materialDigest: hash,
      });
    }
  }
  return [...seen.values()];
}

// The picker suggests a draft only. The persisted run, answer log and model
// identities still have to pass returnDraft and the dispatch checks.
const completed = "c.pending=0 AND json_extract(s.jobs,'$.evaluation.status')='completed'";
const reusable = `${completed} AND s.parent IS NULL AND s.project > '' AND c.lineage > ''
  AND c.baseline > '' AND c.candidate > '' AND json_extract(s.jobs,'$.evaluation.runId') > ''`;
const cardStatus = `CASE WHEN c.pending=1 THEN 'pending' WHEN ${reusable} THEN 'reuse'
  WHEN ${completed} THEN 'done' ELSE 'draft' END`;

// This is the last recorded state, not a process liveness check. Never
// return raw job messages or IDs in the picker.
const phaseSql = `CASE
  WHEN s.active=1 THEN 'running'
  WHEN coalesce(json_extract(s.jobs,'$.evaluation.retryable'),json_extract(s.jobs,'$.pilot.retryable')) THEN 'retry'
  WHEN coalesce(json_extract(s.jobs,'$.evaluation.status'),json_extract(s.jobs,'$.pilot.status')) IN ('stopped','failed')
    THEN coalesce(json_extract(s.jobs,'$.evaluation.status'),json_extract(s.jobs,'$.pilot.status'))
  WHEN json_extract(s.jobs,'$.evaluation.status') IS NOT NULL THEN NULL
  WHEN json_extract(s.jobs,'$.pilot.status')='completed' THEN 'pilot'
  ELSE 'unstarted' END`;

// Do not add a local directory, endpoint, query string or credentials to the
// picker. Only the leaf of an absolute model path is useful for identification.
function displayModel(value: string | null | undefined) {
  if (!value || /:\/\/|[?@#\x00-\x1F]/.test(value)) return null;
  return (/^(?:[~./]|[A-Za-z]:|\\)/.test(value) ? value.split(/[\\/]/).pop() : value) || null;
}

export class History {
  constructor(readonly db: Database) {}

  // Called inside a transaction spanning the primary and its sibling backup.
  // Mirror only the changed comparison, never a full file copy per vote.

  put(row: UpgradeSession) {
    const { id, plan, createdAt, jobs } = row;
    const pack = plan?.input?.pack;
    if (!pack || typeof id !== "string" || !id || typeof pack.label !== "string" ||
        !jobs || !Array.isArray(plan.selected) || !Number.isSafeInteger(plan.totalCalls)) invalid();
    const active = Object.values(jobs).some(j => j.status === "running");
    this.db.prepare(`INSERT INTO summaries(id,label,createdAt,project,parent,total,jobs,active)
      VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET jobs=excluded.jobs, active=excluded.active`)
      .run(id, pack.label, createdAt, pack.scope?.projectId ?? null, plan.input.supplementOf ?? null,
        plan.totalCalls, JSON.stringify(jobs), Number(active));
    const payload = JSON.stringify(row);
    this.db.prepare("INSERT OR REPLACE INTO details(id,payload,sha) VALUES (?,?,?)").run(id, payload, digest(payload));
    this.db.prepare("INSERT OR REPLACE INTO backup.summaries SELECT * FROM main.summaries WHERE id=?").run(id);
    this.db.prepare("INSERT OR REPLACE INTO backup.details SELECT * FROM main.details WHERE id=?").run(id);
    // Lightweight cards keep the landing page independent of potentially
    // large case text and signed report revisions.
    const job = jobs.evaluation ?? jobs.pilot;
    const pending = active || !!job?.retryable || job?.status === "stopped" || job?.status === "failed";
    this.db.prepare("INSERT OR REPLACE INTO cards (id, lineage, baseline, candidate, pending) VALUES (?,?,?,?,?)")
      .run(id, plan.manifestDigest ? pack.scope?.lineageId ?? null : null,
        row.identities?.[0]?.requestedModel ?? null, row.identities?.[1]?.requestedModel ?? null, +pending);
    this.db.prepare("INSERT OR REPLACE INTO backup.cards SELECT * FROM main.cards WHERE id=?").run(id);
    const marks = ["main", "backup"].map(schema =>
      this.db.prepare("INSERT OR IGNORE INTO " + schema + ".seen VALUES(?,?,?,?)"));
    for (const g of exposedGroups([row]))
      for (const mark of marks) mark.run(g.scope.projectId, g.scope.lineageId, g.sourceGroupId, g.materialDigest!);
    return row;
  }

  has(id: string) {
    return !!this.db.prepare("SELECT 1 FROM summaries WHERE id=?").get(id);
  }

  get(id: string) {
    const row = this.db.prepare("SELECT payload,sha FROM details WHERE id=?").get(id);
    if (!row) {
      if (this.has(id)) invalid();
      throw new Error("找不到这次比较记录。");
    }
    if (typeof row.payload !== "string" || digest(row.payload) !== row.sha) invalid();
    const session: UpgradeSession = JSON.parse(row.payload);
    if (session.id !== id) invalid();
    return session;
  }

  progress(id: string) {
    const row = this.db.prepare("SELECT jobs,total FROM summaries WHERE id=?").get(id);
    if (!row) throw new Error("找不到这次比较记录。");
    return { jobs: JSON.parse(String(row.jobs)) as UpgradeSession["jobs"], total: Number(row.total) };
  }

  active() {
    return this.db.prepare("SELECT id FROM summaries WHERE active=1").all().map(row => String(row.id));
  }

  publicReferences(shardId: string) {
    // Only the count leaves the history store. No report labels or task text.
    const row = this.db.prepare(`SELECT count(*) AS n FROM details
      WHERE EXISTS (SELECT 1 FROM json_each(details.payload, '$.plan.selected') AS task
        WHERE json_extract(task.value, '$.choiceRule.shardId') = ?)`).get(shardId);
    return Number(row?.n ?? 0);
  }

  children(parent: string) {
    return this.db.prepare("SELECT id FROM summaries WHERE parent=? ORDER BY seq").all(parent)
      .map(row => this.get(String(row.id)));
  }

  seen(project?: string) {
    const records = project
      ? this.db.prepare("SELECT * FROM seen WHERE project=?").all(project)
      : this.db.prepare("SELECT * FROM seen").all();
    return records.map(r => ({
      scope: { projectId: String(r.project), lineageId: String(r.lineage) },
      sourceGroupId: String(r.source), materialDigest: String(r.digest),
    }));
  }

  list() {
    return this.db.prepare("SELECT id,createdAt,label FROM summaries ORDER BY seq DESC").all() as Summary[];
  }

  // Project only a few labels from the latest completed runs. Never read the
  // answer store or send a worksheet to the history list.
  private recent() {
    // Stop at three distinct series rather than discarding older projects
    // when the latest eight comparisons all belong to the same series.
    const statement = this.db.prepare(`SELECT s.id, s.label, s.createdAt, s.project,
      json_extract(s.jobs,'$.evaluation.runId') AS runId, c.lineage, c.baseline, c.candidate
      FROM summaries s JOIN cards c ON c.id=s.id WHERE ${reusable} ORDER BY s.seq DESC`);
    const scopes = new Set<string>();
    const recent: RecentComparison[] = [];
    for (const value of statement.iterate?.() ?? statement.all()) {
      const row = value as RecentComparison;
      const key = JSON.stringify([row.project, row.lineage]);
      const baseline = displayModel(row.baseline), candidate = displayModel(row.candidate);
      if (scopes.has(key) || !baseline || !candidate) continue;
      scopes.add(key);
      recent.push({ ...row, baseline, candidate });
      if (recent.length === 3) break;
    }
    return recent;
  }

  page({limit = 5, cursor, projectId, query, recent, state, model, seriesOf, ...filters}: Options): HistoryPage {
    validateFilters(filters);
    const { order, role, kind, phase, startDay, endDay, pins, low, high, metadata, stats } = filters;
    const advanced = !!(order || role || kind || phase || startDay || endDay || pins || low || high);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("每页可读取 1 至 50 条。");
    if (state !== undefined && !["all", "draft", "pending", "done", "reuse"].includes(state))
      throw new Error("请核对评测状态。");
    const detailed = advanced || stats || metadata || state !== undefined || !!model || seriesOf !== undefined;
    const from = (detailed ? "summaries s JOIN cards c ON c.id=s.id" : "summaries s") +
      (pins ? " JOIN json_each(?) pinned ON s.id=pinned.value" : "");
    const clauses = ["1=1"];
    const args: Arg[] = pins ? [JSON.stringify(pins)] : [];
    if (kind === "primary") clauses.push("s.parent IS NULL");
    if (kind === "supplement") clauses.push("s.parent IS NOT NULL");
    if (phase && phase !== "any") {
      clauses.push(phaseSql + "=?");
      args.push(phase);
    }
    if (startDay) { clauses.push("date(s.createdAt)>=?"); args.push(startDay); }
    if (endDay) { clauses.push("date(s.createdAt)<=?"); args.push(endDay); }
    if (low) { clauses.push("s.total>=?"); args.push(Number(low)); }
    if (high) { clauses.push("s.total<=?"); args.push(Number(high)); }
    if (seriesOf !== undefined) {
      // Use the summary index only. A series nickname by itself is not an
      // owner, and two legacy rows with no lineage must never match each other.
      const owner = this.db.prepare(`SELECT s.project,c.lineage FROM summaries s JOIN cards c ON s.id=c.id
        WHERE s.id=? AND s.project > '' AND c.lineage > ''`).get(seriesOf);
      if (!owner) throw new Error("无法确定原评测所属的项目和题包系列。");
      clauses.push("s.project=? AND c.lineage=?");
      args.push(String(owner.project), String(owner.lineage));
    }
    if (projectId !== undefined) {
      if (!projectId.trim() || projectId.length > 256) throw new Error("请核对项目编号。");
      clauses.push("s.project=?");
      args.push(projectId);
    }
    if (query || model || order === "label") this.db.function("picker_text", { deterministic: true, directOnly: true }, searchable);
    if (query) {
      if (query.length > 200) throw new Error("搜索内容过长。");
      clauses.push("instr(picker_text(s.label),?)>0");
      args.push(searchable(query));
    }
    if (state === "pending") clauses.push("c.pending=1");
    if (state === "done") clauses.push(completed);
    if (state === "reuse") clauses.push(reusable);
    if (state === "draft") clauses.push(cardStatus + "='draft'");
    if (model) {
      if (model.length > 200) throw new Error("搜索内容过长。");
      // Search only what is displayed. Guessing a directory name must not
      // identify a project that used a model stored below that directory.
      this.db.function("picker_model", { deterministic: true, directOnly: true }, value =>
        searchable(displayModel(value)));
      const needle = searchable(model);
      const choices = [
        ["baseline", "picker_model(c.baseline)"],
        ["candidate", "picker_model(c.candidate)"],
        ["lineage", "picker_text(c.lineage)"],
      ].filter(([key]) => !role || role === "any" || role === key);
      clauses.push("(" + choices.map(([,text]) => "instr(" + text + ",?)>0").join(" OR ") + ")");
      args.push(...choices.map(() => needle));
    }
    // Aggregates are opt-in. Do not scan every row when opening the workspace.
    // Count from the full scope, before applying the cursor.
    const totals = stats ? this.db.prepare(`SELECT count(*) AS matches, count(DISTINCT s.project) AS projects,
      coalesce(sum(s.total),0) AS planned, count(*) FILTER (WHERE ${reusable}) AS reusable,
      count(*) FILTER (WHERE c.pending=1) AS pending, count(*) FILTER (WHERE ${cardStatus}='draft') AS drafts
      FROM ${from} WHERE ` + clauses.join(" AND ")).get(...args) as HistoryTotals : undefined;
    // Stable keyset pagination. Both parts of the sort key are immutable.
    const key = order === "largest" || order === "fewest" ? "s.total" :
      order === "label" ? "picker_text(s.label)" : order === "pinned" ? "pinned.key" : null;
    const ascending = order !== undefined && !["largest", "newest"].includes(order);
    const op = ascending ? ">" : "<";
    const direction = ascending ? " ASC" : " DESC";
    if (cursor !== undefined) {
      const anchor = this.db.prepare(`SELECT s.seq${key ? ", " + key + " AS rankValue" : ""} FROM ${from} WHERE ` +
        clauses.join(" AND ") + " AND s.id=?").get(...args, cursor);
      if (!anchor) throw new Error("历史位置已失效，请重新读取第一页。");
      if (key) {
        clauses.push(`(${key}, s.seq)${op}(?,?)`);
        args.push(anchor.rankValue as Arg, Number(anchor.seq));
      } else {
        clauses.push("s.seq" + op + "?");
        args.push(Number(anchor.seq));
      }
    }
    const extra = detailed ? `,s.project,c.lineage,c.baseline,c.candidate,${cardStatus} AS state` : "";
    const meta = metadata ? `,s.total AS planned, s.parent, ${phaseSql} AS phase` : "";
    const sorting = (key ? key + direction + ", " : "") + "s.seq" + direction;
    const sessions = this.db.prepare(`SELECT s.id,s.createdAt,s.label${extra}${meta} FROM ${from} WHERE ` +
      clauses.join(" AND ") + " ORDER BY " + sorting + " LIMIT ?").all(...args, limit + 1) as Summary[];
    const more = sessions.length > limit;
    if (more) sessions.pop();
    if (detailed) for (const row of sessions) {
      row.baseline = displayModel(row.baseline);
      row.candidate = displayModel(row.candidate);
    }
    const page: HistoryPage = { sessions, nextCursor: more ? sessions[limit - 1].id : null };
    if (totals) page.stats = totals;
    if (!advanced && recent && !cursor && !projectId && !seriesOf && !query && !model && (!state || state === "all")) {
      page.recent = this.recent();
      const unfinished = this.db.prepare(`SELECT s.id,s.label,s.createdAt FROM cards c JOIN summaries s
        ON s.id=c.id WHERE c.pending=1 ORDER BY s.seq DESC LIMIT 3`).all() as Summary[];
      if (unfinished.length) page.interrupted=unfinished;
    }
    return page;
  }
}

function stamp() {
  const s = statSync(legacyPath(), { bigint: true, throwIfNoEntry: false });
  return s ? [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join("/") : "";
}

// v1 is never edited or deleted. An existing read-only mirror may follow a v1
// writer. Once v2 has edits, a second writer on v1 must never overwrite them.
function syncLegacy(history: History) {
  const {db} = history;
  const current = stamp();
  const source = db.prepare("SELECT stamp,sha,dirty FROM history_source").get();
  if (source && (source.stamp === current || !current)) return;
  const raw = current ? readFileSync(legacyPath(), "utf8") : "[]";
  if (current !== stamp()) throw new DurableJsonStoreError("store_locked", legacyPath(), "历史正在更新。");
  const sha = digest(raw);
  if (source?.sha === sha) {
    db.prepare("UPDATE history_source SET stamp=?").run(current);
    return;
  }
  if (source?.dirty) invalid();
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) invalid();
  for (const schema of ["main", "backup"])
    db.exec(`DELETE FROM ${schema}.cards; DELETE FROM ${schema}.seen; DELETE FROM ${schema}.details; DELETE FROM ${schema}.summaries;`);
  db.exec("DELETE FROM history_source");
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || history.has(row.id)) invalid();
    history.put(row);
  }
  db.prepare("INSERT INTO history_source VALUES(?,?,0)").run(current,sha);
}

const setupNeeded = Symbol("history-migration");
const fileSize = (file: string) => statSync(file, { throwIfNoEntry: false })?.size ?? 0;

function ensureRollbackJournal(db: Database, name: "main" | "backup") {
  const mode = db.prepare(`PRAGMA ${name}.journal_mode`).get()?.journal_mode;
  // Multi-database commits need rollback journaling, not WAL or in-memory logging.
  if (mode !== "delete") invalid();
  db.exec(`PRAGMA ${name}.synchronous=FULL`);
}

function prepareMirror(db: Database, version: unknown, initialized: boolean) {
  const other = db.prepare("PRAGMA backup.user_version").get()?.user_version;
  if (version === 0) {
    if (initialized || other !== 0) invalid();
    db.exec(schema + "PRAGMA main.user_version=2");
  } else if (version === 1) {
    if (initialized || other !== 0) invalid();
    db.exec("CREATE TABLE history_revision(token TEXT NOT NULL); PRAGMA main.user_version=2");
  } else if (version !== 2) invalid();

  if (other === 0) {
    const backupSchema = schema.replaceAll("CREATE TABLE ", "CREATE TABLE backup.")
      .replaceAll("CREATE INDEX ", "CREATE INDEX backup.");
    db.exec(backupSchema + "PRAGMA backup.user_version=2");
    for (const table of ["summaries", "details", "seen"])
      db.exec(`INSERT INTO backup.${table} SELECT * FROM main.${table}`);
  } else if (other === 2) {
    const prior = db.prepare("SELECT token FROM main.history_revision").get()?.token;
    if (!prior || prior !== db.prepare("SELECT token FROM backup.history_revision").get()?.token) invalid();
  } else invalid();
}

function hasCards(db: Database, schema = "main") {
  return db.prepare(`SELECT 1 FROM ${schema}.sqlite_schema WHERE name='cards' AND type='table'`).get();
}

// Compatibility projection, reconstructed entirely from the v2 originals.
// No previously recorded identifier, source, or vote changes.
function ensureCards(db: Database, schema: string) {
  if (hasCards(db, schema)) return;
  db.exec(`CREATE TABLE ${schema}.cards (
    id TEXT PRIMARY KEY, lineage TEXT, baseline TEXT, candidate TEXT, pending INTEGER NOT NULL);
    CREATE INDEX ${schema}.by_pending ON cards(pending) WHERE pending=1;
    INSERT INTO ${schema}.cards
    SELECT s.id,
      CASE WHEN json_extract(payload,'$.plan.manifestDigest') IS NOT NULL
        THEN json_extract(payload,'$.plan.input.pack.scope.lineageId') END,
      json_extract(payload,'$.identities[0].requestedModel'),
      json_extract(payload,'$.identities[1].requestedModel'),
      CASE WHEN active OR COALESCE(json_extract(jobs,'$.evaluation.retryable'), json_extract(jobs,'$.pilot.retryable'),0)
        OR COALESCE(json_extract(jobs,'$.evaluation.status'),json_extract(jobs,'$.pilot.status')) IN ('failed','stopped')
        THEN 1 ELSE 0 END
    FROM ${schema}.summaries s JOIN ${schema}.details d ON d.id=s.id`);
}

function openHistory<T>(mode: "read" | "write" | "setup", fn: (history: History) => T): T {
  const file = dbPath(), mirror = file + ".bak", marker = file + ".initialized";
  const size = fileSize(file);
  const initialized = existsSync(marker);
  // A missing or truncated primary after migration must not resurrect an old
  // v1 snapshot. Preserve all files for explicit recovery, even if v1 exists.
  if (!size && (initialized || fileSize(mirror))) invalid();
  const { DatabaseSync } = runtimeRequire("node:sqlite") as { DatabaseSync: new (file: string) => Database };
  const writable = mode !== "read";
  const memory = !writable && !size && !existsSync(legacyPath());
  if (!memory && !writable && !size) throw setupNeeded;
  if (writable) {
    mkdirSync(getLocalAgentDataDir(), { recursive: true });
    for (const name of [file,mirror]) if (!existsSync(name)) closeSync(openSync(name, "a", 0o600));
  }
  const db = new DatabaseSync(memory ? ":memory:" : file);
  try {
    const history = new History(db);
    if (memory) {
      db.exec(schema);
      ensureCards(db,"main");
      return fn(history);
    }
    db.exec("PRAGMA busy_timeout=250");
    if (writable) {
      db.prepare("ATTACH DATABASE ? AS backup").run(mirror);
      ensureRollbackJournal(db,"main");
      ensureRollbackJournal(db,"backup");
    }
    db.exec(writable ? "BEGIN IMMEDIATE" : "BEGIN");
    const version = db.prepare("PRAGMA main.user_version").get()?.user_version;
    if (writable) {
      prepareMirror(db,version,initialized);
      ensureCards(db,"main");
      ensureCards(db,"backup");
      syncLegacy(history);
    } else {
      if (version !== 2 || !hasCards(db)) throw setupNeeded;
      const current = stamp();
      if (current && current !== db.prepare("SELECT stamp FROM history_source").get()?.stamp) throw setupNeeded;
    }
    const value = fn(history);
    if (writable) {
      if (mode === "write") db.exec("UPDATE history_source SET dirty=1");
      db.exec("DELETE FROM backup.history_source; INSERT INTO backup.history_source SELECT * FROM main.history_source");
      const revision = randomUUID();
      for (const name of ["main","backup"]) {
        db.exec(`DELETE FROM ${name}.history_revision`);
        db.prepare(`INSERT INTO ${name}.history_revision VALUES(?)`).run(revision);
      }
    }
    db.exec("COMMIT");
    if (writable && !initialized) {
      // An extra deletion guard. The committed mirror alone is sufficient if
      // a user loses power here, so never signal a failed mutation post-commit.
      try { writeFileSync(marker, "2\n", {mode:0o600, flag:"wx", flush:true}); } catch { /* retry on next write */ }
    }
    return value;
  } finally {
    db.close();
  }
}

export function withHistory<T>(mode: "read" | "write", fn: (history: History) => T): T {
  try {
    if (mode === "read") {
      try { return openHistory("read", fn); }
      catch (error) { if (error !== setupNeeded) throw error; }
    }
    if (getLocalAgentDataDir().startsWith("/Volumes/")) probeRecoveryDisk(getLocalAgentDataDir());
    return withDurableFileLockSync(legacyPath(), () => openHistory(mode === "write" ? "write" : "setup", fn));
  } catch (error) {
    if (error instanceof DurableJsonStoreError) throw error;
    const e = error as { code?: string; errcode?: number };
    if (e?.code?.startsWith("ERR_SQLITE") || e?.code?.startsWith("E") && "path" in e || error instanceof SyntaxError) {
      if (e.errcode === 5 || e.errcode === 6) throw new DurableJsonStoreError("store_locked", dbPath(), "历史正忙。");
      invalid();
    }
    throw error;
  }
}


export function publicReportCount(shardId: string) {
  if (!existsSync(dbPath()) && !existsSync(legacyPath())) return 0;
  return withHistory("read", history => history.publicReferences(shardId));
}
