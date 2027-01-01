import type { Labor } from "./basis-types";

export const activities = ["search", "review", "record", "wait"] as const;
export type Activity = (typeof activities)[number];
// Slots use elapsed milliseconds, never wall-clock times.
export type Slot = { kind: Activity; start: number; end: number };
export const limit = 128;
const day = 86400000;

export function manualSlot(kind: Activity, from: string, to: string) {
  const sec = (v: string) =>
    /^\d{1,5}([.,]\d{1,3})?$/.test(v.trim()) ? Math.round(Number(v.trim().replace(",", ".")) * 1000) : NaN;
  return slot(kind, sec(from), sec(to));
}
export function slot(kind: Activity, start: number, end: number): Slot | undefined {
  if (
    !activities.includes(kind) ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= end ||
    end > day
  )
    return;
  return { kind, start, end };
}

function union(rows: Slot[]) {
  let used = 0,
    last = 0;
  for (const { start, end } of [...rows].sort((a, b) => a.start - b.start)) {
    used += Math.max(0, end - Math.max(start, last));
    last = Math.max(last, end);
  }
  return used;
}

// Each category is diagnostic. Only active + wait contributes to the total.
// Waiting while a human reviews a document is counted as human time alone.
export function laborFor(rows: Slot[]): Labor | undefined {
  if (!rows.length || rows.length > limit || rows.some((x) => !slot(x.kind, x.start, x.end))) return;
  const gross = rows.reduce((ms, x) => ms + x.end - x.start, 0);
  const wall = union(rows),
    active = union(rows.filter((x) => x.kind !== "wait"));
  const spent = (kind: Activity) => union(rows.filter((x) => x.kind === kind)) / 1000;
  return {
    search: spent("search"),
    review: spent("review"),
    record: spent("record"),
    active: active / 1000,
    wait: (wall - active) / 1000,
    overlap: (gross - wall) / 1000,
  };
}

type Anchor = { origin: number; start: number; kind: Activity };
export function begin(rows: Slot[], kind: Activity, at: number, prior?: number): Anchor | undefined {
  if (!Number.isSafeInteger(at) || at < 0 || rows.length >= limit) return;
  const origin = prior ?? at - Math.max(0, ...rows.map((x) => x.end));
  const start = at - origin;
  return slot(kind, start, start + 1) ? { origin, start, kind } : undefined;
}
export function finish(at: number, run: Anchor) {
  return slot(run.kind, run.start, at - run.origin);
}
