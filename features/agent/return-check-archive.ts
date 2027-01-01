import { checkJournal, keyOf, localKey, readJournal, type Journal, type Chance } from "./return-check-ledger";

// The journal contains private pseudonyms and dates. This is a personal backup,
// never a share report. An imported file cannot attest to a user's follow-up.
export function privateCopy(value: Journal) {
  const j = checkJournal(value, value.sample);
  for (const c of j.chances) {
    if (c.visit) c.visit.confirmed = false;
    for (const t of c.tasks) delete t.evidence;
  }
  return JSON.stringify(j);
}
export function planMerge(current: Journal, file: string) {
  const source = readJournal(file, current.sample);
  const next = checkJournal(current, current.sample);
  let added = 0,
    existing = 0,
    visits = 0;
  const conflicts: string[] = [];
  const byChance = new Map<string, Chance>(next.chances.map((c) => [keyOf(c), c]));
  for (const c of source.chances) {
    let target = byChance.get(keyOf(c));
    if (!target) {
      target = { person: c.person, opportunity: c.opportunity, tasks: [] };
      next.chances.push(target);
    }
    if (c.visit) {
      if (!target.visit) {
        target.visit = { kind: c.visit.kind, confirmed: false };
        visits++;
      } else if (target.visit.kind !== c.visit.kind) conflicts.push(keyOf(c));
    }
    const known = new Map(target.tasks.map((t) => [t.number, t]));
    for (const t of c.tasks) {
      // Only an explicitly selected local journal may restore a device link.
      // A copied storage record must not attest to a reselected document.
      if (t.evidence) throw Error("device_link");
      const previous = known.get(t.number);
      if (!previous) {
        target.tasks.push(t);
        added++;
      } else if (JSON.stringify({ ...previous, evidence: undefined }) === JSON.stringify(t)) existing++;
      else conflicts.push(keyOf(c) + "." + t.number);
    }
  }
  const ready = !conflicts.length && !!(added + visits);
  return {
    added,
    existing,
    visits,
    conflicts,
    merged: ready ? checkJournal(next, current.sample) : undefined,
  };
}
export type Merge = ReturnType<typeof planMerge>;
export type Snapshot = { book: Journal; undo?: Journal };
export const commit = (old: Snapshot, book: Journal): Snapshot => ({ book, undo: old.book });
export const undo = (s: Snapshot): Snapshot => (s.undo ? { book: s.undo } : s);
type CheckedStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function writeChecked(store: CheckedStorage, expected: string | null, book: Journal | null) {
  if (book?.sample) throw Error("sample");
  const next = book ? JSON.stringify(checkJournal(book, false)) : null;
  if (store.getItem(localKey) !== expected) return { conflict: true } as const;
  if (next === null) store.removeItem(localKey);
  else store.setItem(localKey, next);
  if (store.getItem(localKey) !== next) throw Error("write");
  return { conflict: false, raw: next } as const;
}
export async function saveChecked(expected: string | null, book: Journal | null) {
  if (!navigator.locks) throw Error("lock");
  return navigator.locks.request(localKey, { mode: "exclusive" }, () =>
    writeChecked(localStorage, expected, book),
  );
}
