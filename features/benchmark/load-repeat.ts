import { failedLoad, type LoadBatch, type LoadRow } from "./local-load";

// v2 schedules four tasks in a fixed order, in waves of up to batch.width.
// Always compare with the original task in this level, never with warm-up
// or the previous round. The rows have already passed parseLocalLoad.
export function loadRepeats(batch: LoadBatch, rounds: number, deadline: number) {
  const planned = rounds * 4;
  const waveSize = (index: number) => Math.min(batch.width, planned - (index - index % batch.width));
  const lookup = new Map(batch.rows.map(row => [row.index, row]));
  function pair(index: number) {
    const slot = index % 4;
    const first = lookup.get(slot), later = lookup.get(index);
    const common = { slot, first, later, index, differentWidth: false, end: null, visible: null };
    if (!first || !later) return { ...common, kind: "missing" as const };
    if (failedLoad(first) || failedLoad(later)) return { ...common, kind: "failure" as const };
    const a = first.outcome === "correct", b = later.outcome === "correct";
    const kind: RepeatKind = a !== b ? (b ? "fixed" : "lost")
      : !a ? "wrong"
      : waveSize(index) !== waveSize(slot) ? "unequal"
      : first.ms > deadline && later.ms <= deadline ? "earlier"
      : first.ms <= deadline && later.ms > deadline ? "later" : "steady";
    const timed = a && b && waveSize(index) === waveSize(slot);
    return {
      ...common, kind, differentWidth: waveSize(index) !== waveSize(slot),
      end: timed ? later.ms - first.ms : null,
      visible: timed && later.visibleMs !== null && first.visibleMs !== null ? later.visibleMs - first.visibleMs : null,
    };
  }
  const pairs = Array.from({ length: planned - 4 }, (_, i) => pair(i + 4));
  const count = (kind: typeof pairs[number]["kind"]) => pairs.filter(p => p.kind === kind).length;
  const missing = count("missing"), failure = count("failure");
  const unstable = new Set(pairs.filter(p => p.kind === "fixed" || p.kind === "lost").map(p => p.slot)).size;
  const delta = (key: "end" | "visible") => {
    const sorted = pairs.flatMap(p => typeof p[key] === "number" ? [p[key]] : []).sort((a,b) => a-b);
    const n = sorted.length;
    return { n, median: n ? (sorted[Math.floor((n-1)/2)] + sorted[Math.floor(n/2)]) / 2 : null };
  };
  return {
    pairs, missing, failure, unstable, compared: pairs.length - missing - failure,
    differentWidth: pairs.filter(p => p.differentWidth).length,
    fixed: count("fixed"), lost: count("lost"), earlier: count("earlier"), later: count("later"),
    end: delta("end"), visible: delta("visible"),
  };
}

export type RepeatKind = "unequal" | "fixed" | "lost" | "earlier" | "later" | "wrong" | "steady" | "missing" | "failure";
export function lateCorrect(row: LoadRow, deadline: number) {
  return row.outcome === "correct" && row.ms > deadline;
}
