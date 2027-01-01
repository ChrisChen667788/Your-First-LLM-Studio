import { z } from "zod";
import type { LocateClues, LocateItem } from "./locate-engine";
import type { Mark, Entry, Side } from "./finding-types";
import {
  fresh,
  selected,
  costs,
  isChecked,
  type Work,
  type Costs,
  type Part,
  type Target,
} from "./locate-review";

export const areas = ["body", "table", "json", "attachment"] as const;
export const dimensions = [
  "key",
  "group",
  "order",
  "period",
  "unit",
  "field",
  "qualifier",
  "phrase",
] as const;
const policySchema = z.strictObject({
  format: z.literal("studio.check-fields.1"),
  area: z.enum(areas),
  check: z
    .array(z.enum(dimensions))
    .max(dimensions.length)
    .refine((d) => new Set(d).size === d.length),
  sort: z.enum(["risk", "original"]),
});
export type Preferences = z.infer<typeof policySchema>;
export const defaultPrefs = (): Preferences => ({
  format: "studio.check-fields.1",
  area: "body",
  check: [...dimensions],
  sort: "risk",
});
export function parsePrefs(text: string): Preferences | undefined {
  if (text.length > 512) return;
  try {
    const raw: unknown = JSON.parse(text);
    const parsed = policySchema.safeParse(raw);
    if (parsed.success && text.match(/:/g)?.length === 4) return parsed.data;
  } catch {
    return;
  }
}
const stamp = z.string().regex(/^[0-9a-f]{64}$/);
const bookmark = z.strictObject({
  fingerprint: stamp,
  accepted: z.array(z.int().nonnegative().max(20000)).max(3000),
  skipped: z.array(z.int().nonnegative().max(20000)).max(3000),
  roles: z.array(z.enum(["example", "draft", "unknown", "final"])).max(24),
  quality: z.enum(["missing", "errors", "clear"]).optional(),
});
export type Snapshot = z.infer<typeof bookmark>;
export const recordsKey = "studio.locate.book.v1";
export const preferenceKey = "studio.locate.fields.v1";
export const revokeKey = "studio.locate.revoke.v1";
const records = z.record(z.string().regex(/^[0-9a-f]{64}(?::[ab])?$/), bookmark);
export function readBook(raw: string | null): Record<string, Snapshot> {
  if (raw === null) return {};
  if (raw.length > 512000) throw Error("capacity");
  return records.parse(JSON.parse(raw));
}
async function hash(data: unknown) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("");
}
export async function bookKey(work: string, side?: Side) {
  const base = await hash(["locator.v1", work]);
  return side ? base + ":" + side : base;
}
export function revokedSide(workKey: string, signal: unknown): Side | undefined {
  if (signal === workKey + ":a") return "a";
  if (signal === workKey + ":b") return "b";
}
export async function checkpoint(
  from: Entry,
  m: Mark,
  ctx: string,
  which: Target,
  pages: Part[],
  clues: LocateClues,
  items: LocateItem[],
  w: Work,
  measure?: Costs,
): Promise<Snapshot> {
  // Stable relative positions only; never serialize the original, field names, model, proof or actual times.
  const fingerprint = await hash([
    ctx,
    from.side,
    from.round,
    from.revision,
    from.model,
    from.raw,
    from.branch,
    m.start,
    m.end,
    m.layer,
    m.use,
    m.polarity,
    which,
    dimensions.map((k) => clues[k] || ""),
    pages.map((p) => [
      p.kind,
      p.text,
      p.role,
      p.truncated,
      Object.entries(p.mapping ?? {})
        .map(([k, v]) => [k.replace(JSON.stringify(p.id), JSON.stringify("page")), v])
        .sort(),
    ]),
    items.map((i) => [pages.findIndex((p) => p.id === i.page), i.start, i.end, i.path, i.role]),
  ]);
  const saved = (skip: boolean) =>
    items.flatMap((i, n) => {
      const s = w.spots[i.id];
      return s &&
        s.method !== "manual" &&
        (s.method === "skip") === skip &&
        s.start === i.start &&
        s.end === i.end
        ? [n]
        : [];
    });
  const x = measure && costs(measure);
  return bookmark.parse({
    fingerprint,
    accepted: saved(false),
    skipped: saved(true),
    roles: pages.map((p) => p.role ?? "unknown"),
    quality: !x
      ? undefined
      : x.unsafe ||
          Object.values(w.spots).some(
            (s) => s.method === "manual" || s.method === "skip" || (s.action && s.action !== "none"),
          )
        ? "errors"
        : x.full ||
            !items.some((i) => !i.extra && i.role === "final") ||
            pages.some((p) => p.truncated) ||
            items.some((i) => !isChecked(w.spots[i.id], from.branch !== which.branch))
          ? "missing"
          : "clear",
  });
}
export function resume(saved: Snapshot, now: Snapshot, items: LocateItem[]) {
  if (saved.fingerprint !== now.fingerprint || JSON.stringify(saved.roles) !== JSON.stringify(now.roles))
    return;
  const work = fresh();
  for (const k of ["accepted", "skipped"] as const)
    for (const n of saved[k]) {
      const i = items[n];
      if (!i || work.spots[i.id]) return;
      work.spots[i.id] = selected(i, k === "accepted" ? "single" : "skip");
    }
  return { work, next: items.find((i) => !work.spots[i.id])?.id };
}
export function aggregate(book: Record<string, Snapshot>) {
  // Never let two sides of a single job inflate the disclosure threshold.
  const byWork = new Map<string, Snapshot["quality"]>();
  for (const [key, { quality }] of Object.entries(book)) {
    const work = key.split(":")[0];
    const prior = byWork.get(work);
    if (!byWork.has(work)) byWork.set(work, quality);
    else if (quality === "errors" || prior === "errors") byWork.set(work, "errors");
    else if (quality !== "clear" || prior !== "clear") byWork.set(work, "missing");
  }
  const v = [...byWork.values()];
  const a = v.filter((x) => x === "clear").length,
    b = v.filter((x) => x === "errors").length,
    u = v.length - a - b;
  if (Math.min(a, b, u) < 3) return;
  const band = (n: number) => (n < 10 ? "3–9" : n < 25 ? "10–24" : "25+");
  return { clear: band(a), errors: band(b), unknown: band(u) };
}
export function saveBook(
  store: Pick<Storage, "getItem" | "setItem">,
  key: string,
  baseline: Snapshot | undefined,
  next: Snapshot | undefined,
) {
  const value = readBook(store.getItem(recordsKey)),
    old = value[key];
  // Legacy unscoped keys support the original explicit purge call.
  if ((next || key.includes(":") || baseline) && JSON.stringify(old) !== JSON.stringify(baseline))
    return false;
  if (next) value[key] = next;
  else delete value[key];
  const data = JSON.stringify(records.parse(value));
  if (data.length > 512000) throw Error("capacity");
  store.setItem(recordsKey, data);
  return true;
}
export function purgeSide(store: Pick<Storage, "getItem" | "setItem">, key: string) {
  if (!/^[0-9a-f]{64}:[ab]$/.test(key)) throw Error("scope");
  const value = readBook(store.getItem(recordsKey));
  // Previously unscoped bookmarks cannot prove which side was authorized.
  delete value[key.split(":")[0]];
  delete value[key];
  store.setItem(recordsKey, JSON.stringify(value));
}
// Serialize writers when multiple workspaces share the same origin.
export const exclusive = <T>(fn: () => T): Promise<T> =>
  typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request(recordsKey, fn)
    : Promise.resolve().then(fn);
