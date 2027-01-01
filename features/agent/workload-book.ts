import { prune, sheetsSchema, type Sheet } from "./revision-ledger";
import { z } from "zod";
import { pendingSchema, type Pending } from "./adoption-schema";
import { storage, type Receipt } from "./crossover-return";
import { readObject } from "@/features/benchmark/portable-service-parser";
import { trialState, canObserve, invalidate, type Trial } from "./workload-trial";
import {
  normalize,
  revisionsSchema,
  validateHistory,
  visibleRows,
  type Revision,
  type Entry,
} from "./workload-records";
import type { Category } from "./workload-types";

const schema = z.strictObject({
  format: z.literal("studio.work.log.v1"),
  binding: z.string().regex(/^[a-f0-9]{64}$/),
  history: revisionsSchema,
  trial: trialState.optional(),
  pending: pendingSchema.optional(),
  sheets: sheetsSchema.optional(),
  preference: z.enum(["lm", "ollama", "promptfoo", "vllm"]).optional(),
});
export type Book = {
  format: "studio.work.log.v1";
  binding: string;
  history: Revision[];
  trial?: Trial;
  pending?: Pending;
  preference?: string;
  sheets?: Sheet[];
};
export const bookKey = (hash: string) => storage(hash) + ":journal";
export const emptyBook = (binding: string): Book => ({ format: "studio.work.log.v1", binding, history: [] });
export async function assignmentKey(r: Receipt) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(["use/1", r])),
  );
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}
export function unpack(raw: string, binding: string, categories: Category[]): Book {
  if (raw.length > 2000000) throw Error("length");
  const book = schema.parse(readObject(raw));
  if (binding !== book.binding) throw Error("different");
  validateHistory(book.history, categories);
  if (book.sheets) book.sheets = prune(book.sheets, visibleRows(book.history));
  if (book.pending && !categories.some((x) => x.id === book.pending?.task)) throw Error("target");
  if (book.trial && !categories.some((x) => x.id === book.trial?.draft.task)) throw Error("category");
  if (book.history.some((x) => x.row.trial && (!book.trial?.study || x.row.day > book.trial.study.days)))
    throw Error("period");
  // Never bring back cached generation durations as a fresh observation.
  for (const entry of book.history) entry.row = normalize(entry.row);
  return book;
}
export function revise(book: Book, row: Entry, categories: Category[]): Book {
  const prior = visibleRows(book.history).find((x) => x.id === row.id);
  if (!prior && row.trial && !canObserve(book.trial)) throw Error("trial");
  const next = {
    ...book,
    trial: book.trial ? invalidate(book.trial) : undefined,
    history: [...book.history, { row: normalize(row) }],
  };
  return unpack(JSON.stringify(next), book.binding, categories);
}
export function eraseRange(
  book: Book,
  first: number,
  last: number,
  period: "base" | "trial" | "both" = "both",
) {
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last > 7 || first > last)
    throw Error("range");
  const selected = book.history.filter(
    ({ row }) =>
      row.day >= first && row.day <= last && (period === "both" || !!row.trial === (period === "trial")),
  );
  const ids = new Set(selected.map((x) => x.row.id));
  const revisions = book.history.filter((x) => ids.has(x.row.id)).length;
  // Discard any derived trial or recommendation if a dependency disappears.
  const clear = ids.size > 0 || (first === 1 && last === 7 && period === "both");
  const history = book.history.filter((x) => !ids.has(x.row.id));
  const trial =
    clear && book.trial
      ? history.some((x) => x.row.trial)
        ? invalidate(book.trial)
        : undefined
      : book.trial;
  const drop =
    !!book.pending &&
    period !== "trial" &&
    ((book.pending.day >= first && book.pending.day <= last) ||
      (!!book.pending.id && ids.has(book.pending.id)));
  const dropPreference = !!book.preference && first === 1 && last === 7 && period === "both";
  const next: Book = {
    ...book,
    history,
    sheets: prune(book.sheets, visibleRows(history)),
    trial,
    pending: drop ? undefined : book.pending,
    preference: dropPreference ? undefined : book.preference,
  };
  return { next, revisions, records: ids.size, dependent: drop || dropPreference || (clear && !!book.trial) };
}
export function savedAfterEdit(current: Book, erasing: boolean, disk?: Book) {
  if (erasing && !disk) throw Error("missing saved deletion scope");
  const next = erasing ? disk! : current;
  return next.history.length || next.trial || next.pending || next.preference ? JSON.stringify(next) : null;
}
export async function commitBook(receipt: Receipt, previous: string | null, next: string | null) {
  const scope = storage(receipt.binding);
  await navigator.locks.request(scope, () => {
    const key = bookKey(receipt.binding);
    if (localStorage.getItem(scope) !== JSON.stringify(receipt) || localStorage.getItem(key) !== previous)
      throw Error("stale");
    if (next === null) localStorage.removeItem(key);
    else localStorage.setItem(key, next);
  });
}
