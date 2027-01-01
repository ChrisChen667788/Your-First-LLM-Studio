import { statementRecord } from "./statement-record";
import { movementMemory } from "./movement-progress";
import { z } from "zod";
import type { BatchRules, Manifest, BatchRow } from "./batch-types";
import type { Note } from "./basis-record";
import type { Check } from "./adoption-types";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const pos = z.number().int().nonnegative().max(65535);
const positions = z
  .array(pos)
  .max(512)
  .refine((a) => a.length === new Set(a).size);
export const batchRecord = z.strictObject({
  movement: movementMemory.optional(),
  statement: statementRecord.optional(),
  source: digest,
  rules: digest,
  mode: z.enum(["details", "summary", "both"]),
  key: z.enum(["key", "group", "order", "both"]),
  rounding: z.enum(["unknown", "line", "total"]),
  precision: z.int().min(0).max(12),
  citations: z.boolean(),
  splits: z.boolean(),
  pending: positions,
  critical: positions,
  must: positions,
  focus: pos.optional(),
});
export type Progress = z.infer<typeof batchRecord>;
export type Requires = { critical: string[]; must: string[] };
export type BatchCarry = NonNullable<Check["batch"]>;
export const scopes = (m: Manifest) => [
  ...new Set(m.rows.filter((r) => r.kind === "detail").map((r) => r.group)),
];
export const details = (m: Manifest) => m.rows.filter((r) => r.kind === "detail");
export const pagesOf = (r: BatchRow) => [...new Set([r.page, ...(r.pages ?? [])])];
export const distinct = <T>(items: T[]) => [...new Set(items)];
export function checkTarget(r: BatchRules, required: Requires): BatchCarry {
  return {
    mode: r.mode,
    citations: r.citations,
    critical: !!required.critical.length,
    subtotal: !!required.must.length,
    rounding: r.rounding,
    precision: r.precision,
    splits: r.splits,
  };
}
function indices(values: string[], all: string[]) {
  const chosen = new Set(values);
  return all.flatMap((v, i) => (chosen.has(v) ? [i] : []));
}
async function stamp(binding: string, note: Pick<Note, "id" | "target">, kind: string, value: unknown) {
  const bytes = new TextEncoder().encode(
    JSON.stringify(["studio.batch.1", binding, note.id, note.target, kind, value]),
  );
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
}
export function manifestKey(binding: string, note: Pick<Note, "id" | "target">, m: Manifest) {
  return stamp(binding, note, "range", m);
}
export async function rememberBatch(
  binding: string,
  note: Pick<Note, "id" | "target">,
  m: Manifest,
  r: BatchRules,
  required: Requires,
  pending: string[],
  active?: string,
) {
  const names = scopes(m),
    rows = details(m).map((row) => row.id);
  const focus = active !== undefined ? names.indexOf(active) : -1;
  return batchRecord.parse({
    source: await manifestKey(binding, note, m),
    rules: await stamp(binding, note, "rules", [r, required]),
    mode: r.mode,
    key: r.key,
    precision: r.precision,
    rounding: r.rounding,
    citations: r.citations,
    splits: r.splits,
    pending: indices(pending, names),
    critical: indices(required.critical, rows),
    must: indices(required.must, names),
    focus: focus < 0 ? undefined : focus,
  });
}
export function reconnect(m: Manifest, currentKey: string, receipt?: Progress) {
  if (!receipt || receipt.source !== currentKey) return;
  const names = scopes(m),
    rows = details(m);
  if (
    receipt.critical.some((i) => i >= rows.length) ||
    [...receipt.must, ...receipt.pending].some((i) => i >= names.length) ||
    (receipt.focus !== undefined && receipt.focus >= names.length)
  )
    return;
  return {
    pending: receipt.pending.map((i) => names[i]),
    active: names[receipt.focus ?? receipt.pending[0]],
    critical: receipt.critical.map((i) => rows[i].id),
    must: receipt.must.map((i) => names[i]),
  };
}
export function scopeDelta(a: Note[], b: Note[]) {
  const sorted = (items: Note[]) =>
    items
      .filter((x) => x.batch)
      .map((n) => [n.id, n.batch!.source, n.batch!.rules, n.batch!.precision, n.batch!.rounding]);
  return JSON.stringify(sorted(a)) !== JSON.stringify(sorted(b));
}
// Coarsen the total only if the complement is also large enough.
// Keep this independent of issue types, row counts and names.
export function batchBands(groups: Note[][]) {
  const count = groups.filter((row) => row.some((n) => n.batch)).length;
  if (count < 3 || groups.length - count < 3) return {};
  return { batchReviews: count < 10 ? "3–9" : count < 25 ? "10–24" : "25+" };
}
export function revokedScope(m: Manifest, page: string) {
  const touches = (r: BatchRow) => pagesOf(r).includes(page);
  const groups = distinct(
    m.rows
      .filter(touches)
      .filter((r) => r.kind === "detail" || r.kind === "subtotal")
      .map((r) => r.group),
  );
  const touched = new Set(groups);
  const keep = (r: BatchRow) =>
    !touches(r) && !touched.has(r.group) && ["detail", "subtotal"].includes(r.kind);
  return {
    groups,
    remaining: {
      rows: m.rows.filter(keep).map((r) => ({ ...r, refs: [] })),
      excluded: [],
      complete: false,
    } satisfies Manifest,
  };
}
