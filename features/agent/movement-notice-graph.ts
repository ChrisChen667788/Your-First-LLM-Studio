import type { Change, Period } from "./movement-types";
import type { NoticeRow } from "./movement-notice-columns";
import { safeNoticeText } from "./movement-notice-columns";
import { withinPeriod } from "./movement-notice-time";

export type NoticeChoice = { id: string; content: string; reason: string };
export type Conflict = { id: string; versions: NoticeRow[]; chosen?: NoticeChoice; confirmed: boolean };
export type NoticeReasons = Record<
  | "conflict"
  | "references"
  | "sequence"
  | "ambiguous"
  | "cycle"
  | "precision"
  | "unknown"
  | "dates"
  | "dependency"
  | "detached",
  string
>;

function variants(input: NoticeRow[], choices: NoticeChoice[], words: NoticeReasons) {
  const byId = new Map<string, Map<string, NoticeRow>>();
  let copies = 0;
  for (const row of input) {
    const revisions = byId.get(row.event.id) ?? new Map<string, NoticeRow>();
    const prior = revisions.get(row.content);
    if (prior) copies++;
    // Keep the earliest attested receipt for an identical revision, independent of import order.
    if (!prior || (row.event.received ?? Infinity) < (prior.event.received ?? Infinity))
      revisions.set(row.content, row);
    byId.set(row.event.id, revisions);
  }
  const conflicts: Conflict[] = [];
  const rows: NoticeRow[] = [];
  for (const [id, revisions] of byId) {
    const versions = Array.from(revisions.values());
    if (versions.length === 1) {
      rows.push(versions[0]);
      continue;
    }
    const chosen = choices.find((c) => c.id === id && revisions.has(c.content));
    const confirmed = !!(chosen?.reason.trim() && safeNoticeText(chosen.reason));
    conflicts.push({ id, versions, chosen, confirmed });
    if (chosen && confirmed) {
      const r = revisions.get(chosen.content)!;
      rows.push({
        ...r,
        // Selecting a revision cannot vouch for a rename or for the order of tied events.
        event: { ...r.event, choiceReason: chosen.reason.trim() },
      });
    } else {
      const r = versions.slice().sort((a, b) => a.range.first - b.range.first || a.line - b.line)[0];
      rows.push({ ...r, event: { ...r.event, pending: words.conflict } });
    }
  }
  return { rows, copies, conflicts };
}
const lower = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const refs = (e: Change) =>
  [e.prev, e.op === "withdraw" ? e.target : undefined].filter((v): v is string => !!v && v !== "T0");
const shares = (x: Change, y: Change) => {
  const a = [x.key, x.newKey, x.otherKey];
  if (![y.key, y.newKey, y.otherKey].some((k) => !!k && a.includes(k))) return false;
  if (x.order && y.order && x.order !== y.order && !x.newOrder && !y.newOrder) return false;
  if (x.group && y.group && x.group !== y.group && !x.newGroup && !y.newGroup) return false;
  return true;
};
const depends = (e: Change) => !["ship", "delete", "revoke"].includes(e.op);

// Never infer true membership or silently apply one of these scenarios.
function scenario(a: Change, b: Change, rows: Change[], reverse: boolean) {
  const order = reverse ? [b, a] : [a, b];
  const model = order.map((e, i) => ({ ...e, prev: e.prev || (i ? order[0].id : "T0") }));
  let cursor = 0;
  return rows.map((x) => (x.id === a.id || x.id === b.id ? model[cursor++] : x));
}

export function arrangeNotices(
  input: NoticeRow[],
  period: Period,
  choices: NoticeChoice[],
  words: NoticeReasons,
) {
  const { rows, conflicts, copies } = variants(input, choices, words);
  const active = rows
    .filter((r) => r.range.first <= period.end)
    .map((r) => ({ ...r, event: { ...r.event } }))
    .sort((x, y) => x.range.first - y.range.first || lower(x.event.id, y.event.id));
  const future = rows.length - active.length;
  const map = new Map(active.map((r) => [r.event.id, r]));
  const needs = new Map<string, Set<string>>();
  const unresolved = (row: NoticeRow, why: string) => {
    row.event.pending ??= why;
  };
  for (const row of active) {
    const e = row.event;
    if (withinPeriod(row.range, period.start, period.end) === "uncertain") unresolved(row, words.precision);
    if (e.op === "unknown") unresolved(row, words.unknown);
    if (
      e.published !== undefined &&
      e.received !== undefined &&
      e.received < (e.publishedFrom ?? e.published)
    )
      unresolved(row, words.dates);
    if (e.op === "withdraw" && (!e.target || e.target === "T0")) unresolved(row, words.references);
    const parents = new Set<string>();
    for (const id of refs(e)) {
      const parent = map.get(id);
      if (!parent) unresolved(row, words.detached);
      else {
        parents.add(id);
        if (parent.range.first > row.range.last) unresolved(row, words.sequence);
      }
    }
    needs.set(e.id, parents);
  }
  const overlaps: [NoticeRow, NoticeRow][] = [];
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j];
      if (b.range.first > a.range.last) break;
      if (!shares(a.event, b.event)) continue;
      if (
        a.event.proof &&
        b.event.proof &&
        a.sequence !== undefined &&
        b.sequence !== undefined &&
        a.sequence !== b.sequence
      ) {
        const [head, tail] = a.sequence < b.sequence ? [a, b] : [b, a];
        needs.get(tail.event.id)!.add(head.event.id);
      } else overlaps.push([a, b]);
    }
  }
  const path = new Set<string>(),
    ancestors = new Map<string, Set<string>>(),
    sorted: NoticeRow[] = [];
  function visit(row: NoticeRow): Set<string> {
    const id = row.event.id;
    if (path.has(id)) {
      let loop = false;
      for (const key of path) {
        if (key === id) loop = true;
        if (loop) unresolved(map.get(key)!, words.cycle);
      }
      return new Set();
    }
    if (ancestors.has(id)) return ancestors.get(id)!;
    path.add(id);
    const prior = new Set<string>();
    for (const parent of needs.get(id)!) {
      prior.add(parent);
      for (const key of visit(map.get(parent)!)) prior.add(key);
    }
    path.delete(id);
    ancestors.set(id, prior);
    sorted.push(row);
    return prior;
  }
  active.forEach(visit);
  const ties = overlaps.filter(
    ([a, b]) =>
      !ancestors.get(a.event.id)!.has(b.event.id) &&
      !ancestors.get(b.event.id)!.has(a.event.id) &&
      !a.event.pending &&
      !b.event.pending,
  );
  const ambiguous = new Set(ties.flatMap((pair) => pair.map((x) => x.event.id)));
  const events = sorted.map(({ event }) => {
    if (ambiguous.has(event.id)) event.pending = words.ambiguous;
    if (!event.pending && depends(event) && !event.prev) event.pending = words.references;
    if (!event.pending && [...needs.get(event.id)!].some((id) => map.get(id)!.event.pending))
      event.pending = words.dependency;
    return event;
  });
  let alternatives: [Change[], Change[]] | undefined;
  if (ties.length) {
    const [a, b] = ties[0].map((row) => ({ ...row.event, pending: undefined }));
    if (a.key === b.key && !refs(a).length && !refs(b).length) {
      alternatives = [scenario(a, b, events, false), scenario(a, b, events, true)];
    }
  }
  return { events, alternatives, orderAmbiguous: ties.length > 0, conflicts, copies, future };
}
