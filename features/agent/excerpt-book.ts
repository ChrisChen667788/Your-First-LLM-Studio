import { z } from "zod";
import type { Side } from "./finding-types";
import { bookKey } from "./locate-memory";
import { selected, fresh } from "./locate-review";
import { sides, type Lane, type Lanes, type Options, type Report } from "./excerpt-scope";
export const slotKey = "studio.excerpt.place.v1";
export const pulseKey = "studio.excerpt.clear.v1";
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
const indices = z.array(z.int().min(0).max(2999)).max(3000);
const record = z.strictObject({ source: fingerprint, scope: fingerprint, yes: indices, no: indices });
const book = z.strictObject({
  version: z.literal(1),
  a: record.optional(),
  b: record.optional(),
  relation: z.enum(["unknown", "copies", "distinct"]),
});
export type Book = z.infer<typeof book>;
export function readSlot(raw: string | null) {
  if (!raw) return;
  if (raw.length > 90000) throw Error("limit");
  return book.parse(JSON.parse(raw));
}
export function updateSlot(
  store: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  base: string | null,
  next: Book | undefined,
) {
  if (store.getItem(slotKey) !== base) return false;
  if (next) store.setItem(slotKey, JSON.stringify(book.parse(next)));
  else store.removeItem(slotKey);
  return true;
}
export function exclusiveSlot<T>(run: () => T) {
  if (typeof navigator === "undefined" || !navigator.locks) throw Error("locks");
  return navigator.locks.request(slotKey, run);
}
export async function snapshot(lanes: Lanes, options: Options, report: Report) {
  const out: Book = { version: 1, relation: options.relation };
  for (const s of sides) {
    const l = lanes[s],
      check = report.bySide[s];
    if (!l || !check) continue;
    const { source, index, phase, alias, model, adopted, clipped, pieces, kind, replacement } = l.selection;
    const scope = await bookKey(
      JSON.stringify([
        "excerpt1",
        s,
        source.hash,
        source.originalIndex ?? index,
        phase,
        alias,
        model,
        adopted,
        clipped,
        kind,
        pieces.answer,
        pieces.header,
        pieces.reason,
        replacement,
        options.issue,
        options.paired,
        (["key", "group", "qualifier", "phrase"] as const).map((k) => options.clues[k] || ""),
        Object.entries(l.mapping ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        check.result.items.map((i) => [i.id, i.role, i.path]),
      ]),
    );
    const yes: number[] = [],
      no: number[] = [];
    check.result.items.forEach((i, n) => {
      const spot = l.work.spots[i.id];
      if (spot && spot.method !== "manual" && spot.start === i.start && spot.end === i.end)
        (spot.method === "skip" ? no : yes).push(n);
    });
    out[s] = { source: source.hash, scope, yes, no };
  }
  return book.parse(out);
}
export function restoreSlot(previous: Book, current: Book, lanes: Lanes, report: Report) {
  if (previous.relation !== current.relation) return;
  const restored: Lanes = {};
  for (const side of sides) {
    const old = previous[side],
      lane = lanes[side],
      items = report.bySide[side]?.result.items;
    if (old?.scope !== current[side]?.scope || old?.source !== current[side]?.source) return;
    if (!old) continue;
    if (!lane || !items) return;
    const work = fresh();
    for (const method of ["yes", "no"] as const)
      for (const n of old[method]) {
        const i = items[n];
        if (!i || work.spots[i.id]) return;
        work.spots[i.id] = selected(i, method === "yes" ? "single" : "skip");
      }
    restored[side] = { ...lane, work, marks: {}, reason: "unknown" };
  }
  return restored;
}
export const copyScope = (lane: Lane, side: Side) =>
  JSON.stringify([
    side,
    lane.selection.source.hash,
    lane.selection.source.originalIndex ?? lane.selection.index,
  ]);
export function revokeSelection(lane: Lane, side: Side) {
  const signal = copyScope(lane, side);
  const destroy = () => {
    const original = localStorage.getItem(slotKey);
    const saved = readSlot(original);
    if (saved && saved[side]?.source === lane.selection.source.hash) {
      delete saved[side];
      saved.relation = "unknown";
      updateSlot(localStorage, original, saved.a || saved.b ? saved : undefined);
    }
  };
  localStorage.setItem(pulseKey, signal);
  localStorage.removeItem(pulseKey);
  if (navigator.locks) return exclusiveSlot(destroy);
  destroy();
}
export const genericNeeds = [
  "task",
  "align",
  "duplicate",
  "relate",
  "model",
  "identity",
  "scope",
  "proof",
  "risk",
  "reason",
  "locate",
  "missingA",
  "missingB",
  "partial",
] as const;
export function requirements(options: Options, report: Report, include: boolean) {
  const issue = ["status", "quantity", "scope", "other"].find((i) => i === options.issue);
  if (!issue) throw Error("issue");
  return JSON.stringify(
    {
      format: "studio.excerpt.requirements.1",
      issue,
      answers: options.paired ? 2 : 1,
      checks: (["key", "group", "qualifier", "phrase"] as const).filter((k) => options.clues[k]?.trim()),
      ...(include ? { gaps: genericNeeds.filter((k) => report.needs.includes(k)) } : {}),
    },
    null,
    2,
  );
}
