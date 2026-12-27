import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import {
  failedLoad, loadDifferences, localLoadSchema,
  type LocalLoad, type LoadOutcome, type LoadRow, type Workload,
} from "./local-load";

const ids = [1, 2, 3, 4] as const;
export type PublicId = typeof ids[number];
const correct = (r: LoadRow) => r.outcome === "correct";

// v2 fixes both the four public tasks and their order. The version lock test
// checks every prompt and key against the CLI, including the JSON variant.
export const taskRevision = (work: Workload) => "studio.local-load.v2/" + work + "/r1";

export function loadLevel(report: LocalLoad, width: number) {
  const scheduled = report.plan.widths.includes(width);
  const batch = scheduled ? report.batches.find(b => b.width === width) : undefined;
  const planned = scheduled ? report.plan.rounds * 4 : 0;
  const records = new Map(batch?.rows.map(row => [row.index, row]));
  const ordered = Array.from({length:planned}, (_, i) => records.get(i));
  const sent = ordered.filter((r): r is LoadRow => !!r);
  const scored = sent.filter(row => !failedLoad(row));
  const complete = !!batch && scored.length === planned && batch.rows.length === planned;
  const classified = (outcome: LoadOutcome) => scored.filter(r => r.outcome === outcome).length;
  const byTask = ids.map(task => {
    const rows = scored.filter(r => r.index % 4 === task - 1);
    // Do not infer a reversal across a missing or failed call.
    const flips = rows.filter((r,i) => i > 0 && rows[i-1].index + 4 === r.index &&
      correct(rows[i-1]) !== correct(r)).length;
    return { task, rows, flips, wrong: rows.filter(r => !correct(r)).length };
  });
  return {
    batch, scheduled, planned, complete, sent, scored, classified, byTask,
    failures: sent.length - scored.length, unsent: planned - sent.length,
    // Only "empty" establishes that no answer text was observed. A filtered
    // or truncated stream with no clock is inconclusive.
    empty: classified("empty"),
    firstMissing: scored.filter(r=>r.firstMs===null).length,
    visibleMissing: scored.filter(r=>r.visibleMs===null && r.outcome!=="empty").length,
  };
}

export const clocks = ["first","visible","tail","end"] as const;
export type PairClock = typeof clocks[number];

export function loadClocks(row: LoadRow) {
  const visible = row.outcome === "empty" ? null : row.visibleMs;
  return {
    first: row.firstMs,
    visible,
    tail: visible === null ? null : row.ms - visible,
    end: row.ms,
  };
}

function stats(changes: number[]) {
  const n = changes.length;
  const sorted = changes.sort((a,b) => a - b);
  return { n, median: n ? (sorted[Math.floor((n-1)/2)] + sorted[Math.floor(n/2)]) / 2 : null };
}

export type PairKind = "both" | "same" | "changed" | "fixed" | "lost";
function compareResponses(a: LoadRow, b: LoadRow, limit: number) {
  const kind: PairKind = correct(a) ? (correct(b) ? "both" : "lost") :
    correct(b) ? "fixed" : a.outcome === b.outcome ? "same" : "changed";
  const x = loadClocks(a), y = loadClocks(b);
  const delta = (key: PairClock) => {
    const before = x[key], after = y[key];
    return kind === "both" && before !== null && after !== null ? after - before : null;
  };
  return {
    a, b, task:ids[a.index % 4], round:1 + Math.floor(a.index / 4), kind, delta,
    newLate:kind === "both" && x.end <= limit && y.end > limit,
    newTimely:kind === "both" && x.end > limit && y.end <= limit,
  };
}

type Level = ReturnType<typeof loadLevel>;

// A completed early level remains inspectable after a later level stops.
// Preserve full schedule identity (including the earlier warm-up order).
function selected(report:LocalLoad, level:Level): LocalLoad {
  return {...report, status:level.complete ? "complete" : "failed", batches:level.batch ? [level.batch] : []};
}

export function checkLoadPairs(first:LocalLoad, second:LocalLoad|undefined, width:number, deadline:number|null) {
  const left = loadLevel(first,width);
  const right = second && loadLevel(second,width);
  const limit = deadline ?? first.plan.deadlineMs;
  const unplanned = !left.scheduled || (!!right && !right.scheduled);
  const reasons = unplanned ? ["plan"] : second && right ? loadDifferences(selected(first,left),selected(second,right)) :
    first.schema !== localLoadSchema ? ["legacy"] : !left.complete ? ["partial"] : [];
  const ready = !reasons.length;
  const paired = ready && !!right;
  // Both sides must have a full ordered [0 .. rounds * 4) domain.
  const rows = ready && right ? left.scored.map((row,i) => compareResponses(row,right.scored[i],limit)) : [];
  const persistent = ready ? left.byTask.filter((t,i) => {
    const other = right?.byTask[i];
    return t.wrong === t.rows.length && (other ? other.wrong === other.rows.length : t.rows.length >= 2);
  }).map(t=>t.task) : [];
  const both = rows.filter(r=>r.kind==="both");
  const counts = (kind: PairKind) => rows.filter(r=>r.kind===kind).length;
  const clockStats = (key:PairClock) => stats(both.map(r=>r.delta(key)).filter((d):d is number=>d!==null));
  const reversals = ids.filter(id=>rows.some(r=>r.task===id && r.kind==="lost") &&
    rows.some(r=>r.task===id && r.kind==="fixed"));
  return {
    ready, paired, reasons, unplanned, left, right, limit, rows, persistent, reversals, counts, clockStats,
    timelyA:both.filter(r=>r.a.ms<=limit).length, timelyB:both.filter(r=>r.b.ms<=limit).length,
    newLate:both.filter(r=>r.newLate).length, newTimely:both.filter(r=>r.newTimely).length,
  };
}

const cardSchema = "studio.load-review.v1";
export const maxReviewBytes = 1024;

export function makeReviewCard(check: ReturnType<typeof checkLoadPairs>, work:Workload) {
  if (!check.ready || !check.persistent.length) return null;
  return {schema:cardSchema, revision:taskRevision(work), tasks:[...check.persistent]};
}

export function readReviewCard(source:string, work:Workload) {
  if (new TextEncoder().encode(source).length > maxReviewBytes) throw Error("invalid");
  const card:unknown = JSON.parse(source);
  if (!card || typeof card!=="object" || Array.isArray(card) || countJsonMembers(source,true)!==3 ||
      Object.keys(card).length!==3 || !("schema" in card) || card.schema!==cardSchema ||
      !("revision" in card) || typeof card.revision!=="string" ||
      !("tasks" in card) || !Array.isArray(card.tasks) || card.tasks.length<1 || card.tasks.length>4 ||
      card.tasks.some(id=>!ids.includes(id)) || new Set(card.tasks).size!==card.tasks.length ||
      !/"tasks"\s*:\s*\[\s*[1-4](?:\s*,\s*[1-4])*\s*\]/.test(source)) throw Error("invalid");
  if (card.revision!==taskRevision(work)) throw Error("revision");
  return [...card.tasks].sort((a,b)=>a-b) as PublicId[];
}
