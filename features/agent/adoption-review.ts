import { documentParts } from "./adoption-match-parts";
import type { Book } from "./workload-book";
import { unpack } from "./workload-book";
import { blankJob, validTakeover, visibleRows, type Entry, type Revision } from "./workload-records";
import { invalidate } from "./workload-trial";
import { route, type Category } from "./workload-types";
import type { Source, Credit, Proof } from "./adoption-types";
import type { Pending } from "./adoption-schema";

export type Target = Pick<Pending, "task" | "slot" | "day" | "id">;
export type Trail = { id: string; side: "planned" | "other" };
export type Decision = Pick<Proof, "fill" | "fixes" | "active" | "missing" | "relation"> & {
  result?: Entry["result"];
  attempt?: Entry["attempt"];
  human?: Entry["human"];
  redo?: number;
  next?: boolean;
  override?: boolean;
  split?: boolean;
  connected?: boolean;
};
export type Review = {
  session: string;
  target: Target;
  sources: Source[];
  text: string;
  credits: Credit[];
  trail: Trail[];
  decision: Decision;
};
function ensure(v: unknown): asserts v {
  if (!v) throw Error("review");
}
export function lookup(book: Book, t: Target, categories: Category[]) {
  const category = categories.find((c) => c.id === t.task);
  ensure(category);
  const rows = visibleRows(book.history);
  const prior = rows.find((r) => r.id === t.id);
  if (t.id) ensure(prior && !prior.trial && prior.task === t.task && prior.day === t.day && prior.slot === t.slot);
  if (t.slot !== undefined)
    ensure(
      t.slot >= 1 &&
        Number.isInteger(t.slot) &&
        t.slot <= category.frequency[1] &&
        !rows.some((r) => !r.trial && r.id !== t.id && r.task === t.task && r.slot === t.slot),
    );
  ensure(Number.isInteger(t.day) && t.day >= 1 && t.day <= 7);
  return { category, prior };
}
export function target(r: Entry): Target {
  return { task: r.task, id: r.id, slot: r.slot, day: r.day };
}
export function compare<T>(a: T | undefined, b: T | undefined): "unknown" | "same" | "different" {
  if (a === undefined || b === undefined || a === "unknown" || b === "unknown") return "unknown";
  return a === b ? "same" : "different";
}
// Do not store raw message, document text, external identifiers or timing estimates.
export function separate(v: Review) {
  const keep = v.credits.filter((x) => x.reason !== "new");
  const parts = documentParts(v.text);
  const rest = v.credits.filter((x) => x.reason === "new").sort((a, b) => a.part - b.part);
  ensure(rest.length > 0 && rest.every((c) => parts[c.part]));
  return { keep, next: rest.map((c) => parts[c.part].text).join("\n\n") };
}
export function review(book: Book, categories: Category[], input: Review) {
  const v = input.decision.split ? { ...input, credits: separate(input).keep } : input;
  const { prior, category } = lookup(book, v.target, categories),
    d = v.decision;
  ensure(prior || d.relation === "delivery");
  ensure(d.result);
  const sources = new Map(v.sources.map((s) => [s.id, s]));
  const picked = new Set(v.credits.flatMap((c) => c.sources));
  const parts = documentParts(v.text);
  ensure(!v.credits.length || v.text.trim());
  ensure(v.credits.every((x) => x.part < parts.length));
  ensure(
    v.credits.every(
      (c) => Number.isSafeInteger(c.part) && c.part >= 0 && (c.owner === "human" || c.sources.length),
    ),
  );
  ensure(new Set(v.credits.map((c) => c.part)).size === v.credits.length);
  const chosen = new Map<string, Source>();
  const use = (id: string) => {
    const s = sources.get(id);
    ensure(s?.complete && s.text.trim());
    const k = s.event ? "event:" + s.event : "id:" + s.id;
    const existing = chosen.get(k);
    ensure(!existing || (existing.text === s.text && existing.grade === s.grade));
    chosen.set(k, s);
  };
  v.trail.forEach((x) => use(x.id));
  picked.forEach(use);
  const sides = new Map<string, Trail["side"]>();
  for (const x of v.trail) {
    const s = sources.get(x.id)!;
    const key = s.event ? "event:" + s.event : "id:" + s.id;
    ensure(!sides.has(key) || sides.get(key) === x.side);
    sides.set(key, x.side);
  }
  if (chosen.size > 1) ensure(d.connected);
  const used = [...chosen.values()];
  const result = compare(prior?.result, d.result),
    attempt = compare(prior?.attempt, d.attempt),
    human = compare(prior?.human, d.human);
  const pathConflict = [result, attempt, human].includes("different");
  const keep = (x?: string) => !!(prior && !d.override && x && x !== "unknown");
  const row: Entry = prior
    ? { ...prior }
    : {
        ...blankJob(crypto.randomUUID(), category.id, v.target.day),
        extra: v.target.slot === undefined,
        slot: v.target.slot,
      };
  if (d.relation !== "copy") {
    if (!keep(prior?.result) && d.result !== "unknown") row.result = d.result;
    if (!keep(prior?.attempt) && d.attempt && d.attempt !== "unknown") row.attempt = d.attempt;
    if (!keep(prior?.human) && d.human) row.human = d.human;
    if (d.override && pathConflict && (result === "different" || attempt === "different")) {
      row.costs = {};
      delete row.timing;
      delete row.events;
      delete row.takeover;
      delete row.redoWeek;
      delete row.reuse;
      delete row.reason;
      delete row.secondary;
    }
    if (row.result !== "unfinished") delete row.remaining;
    if (row.attempt === "mixed") {
      ensure(v.credits.length && category.parts > 0);
      // Document regions are not the workweek's required deliverables.
      // Represent a confirmed combined delivery only at the agreed scope.
      ensure(new Set(v.credits.map((c) => c.owner)).size > 1 || v.credits.some((c) => c.owner === "joint"));
      if (!prior?.parts || d.override) delete row.parts;
    } else delete row.parts;
    if (d.relation === "revision" && d.redo !== undefined) {
      ensure(d.redo >= 0 && Number.isFinite(d.redo));
      row.costs = { ...row.costs, redo: d.redo };
      row.redoWeek = d.next ? 1 : 0;
    }
  }
  if (used.length && d.relation !== "copy" && (!prior || d.override || prior.attempt === "unknown")) {
    if (row.attempt === "skipped")
      ensure(!v.trail.some((x) => x.side === "planned") && !v.credits.some((x) => x.owner === "planned"));
    if (route(row) === "fallback") {
      // Count each originating request once, in the same order stored in the proof.
      const order = [...sides.values()];
      ensure(order.at(-1) === "other" && order.includes("planned"));
    }
  }
  const proof: Proof = {
    order: [...sides.values()],
    kind: used.length
      ? v.text.trim() && v.credits.length
        ? "final"
        : "draft"
      : v.credits.some((c) => c.owner === "human")
        ? "final"
        : "statement",
    parts: v.credits.length,
    contributors: v.credits
      .slice()
      .sort((a, b) => a.part - b.part)
      .map((c) => c.owner),
    conflicts: v.credits.filter((c) => c.conflict).length,
    corrected: v.credits.some((c) => c.reason === "correction"),
    changed: v.credits.some((c) => c.reason === "new" || c.reason === "edit"),
    attempts: used.length,
    passed: used.filter((s) => s.grade === "pass").length,
    failed: used.filter((s) => s.grade === "fail").length,
    session: v.session,
    event: crypto.randomUUID(),
    pathConflict,
    relation: d.relation,
    fill: d.fill,
    fixes: d.fixes,
    active: d.active,
    missing: d.missing,
  };
  if (d.relation === "copy" && prior)
    return {
      book: unpack(JSON.stringify(book), book.binding, categories),
      row: prior,
      proof,
      prior,
      diff: { result, attempt, human },
    };
  row.proof = proof;
  const confirmed = {
    result: d.result !== "unknown" && d.result === row.result,
    attempt: !!d.attempt && d.attempt !== "unknown" && d.attempt === row.attempt,
    human: !!d.human && d.human === row.human,
    redo: d.relation === "revision" && d.redo !== undefined,
    override: !!d.override,
  };
  const next: Book = {
    ...book,
    pending: undefined,
    history: [...book.history, { row, assisted: true, confirmed }],
    trial: book.trial ? invalidate(book.trial) : undefined,
  };
  return {
    book: unpack(JSON.stringify(next), book.binding, categories),
    row,
    proof,
    prior,
    diff: { result, attempt, human },
  };
}
function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function replayConfirmation(revision: Revision, base: Entry, merged: Entry) {
  const { confirmed, row } = revision;
  if (!revision.assisted || !row.proof) return;
  if (!confirmed) {
    // Legacy snapshots cannot prove whether a repeated value was explicitly
    // selected. Flag the uncertainty instead of guessing an override.
    if (merged.result !== row.result || merged.attempt !== row.attempt || merged.human !== row.human)
      merged.proof = { ...row.proof, pathConflict: true };
    return;
  }
  let conflict = false;
  for (const key of ["result", "attempt", "human"] as const) {
    if (!confirmed[key]) continue;
    const different = compare(base[key], row[key]) === "different";
    if (different && !confirmed.override) conflict = true;
    Object.assign(merged, { [key]: different && !confirmed.override ? base[key] : row[key] });
  }
  if (conflict) merged.proof = { ...row.proof, pathConflict: true };
  if (
    confirmed.override &&
    (compare(base.result, merged.result) === "different" || compare(base.attempt, merged.attempt) === "different")
  ) {
    // Do not revive costs cleared on the displaced path. A manual edit made
    // between the two confirmations is still present in the later snapshot.
    for (const key of ["timing", "events", "takeover", "redoWeek", "reuse", "reason", "secondary"] as const)
      if (row[key] === undefined) delete merged[key];
    for (const key of Object.keys(merged.costs) as (keyof Entry["costs"])[])
      if (row.costs[key] === undefined) delete merged.costs[key];
  }
  if (confirmed.redo) {
    merged.costs.redo = row.costs.redo;
    merged.redoWeek = row.redoWeek;
  }
}
// Remove a single attachment or a batch. Reapply subsequent independent edits
// as deltas, field by field, without resurrecting withdrawn evidence.
export function detach(book: Book, categories: Category[], id: string, batch = false) {
  const old = new Map<string, Entry>(),
    now = new Map<string, Entry>();
  const kept: Revision[] = [];
  const affected = new Set<string>(),
    later = new Set<string>();
  const changes: { id: string; before: Entry; after?: Entry }[] = [];
  for (const revision of book.history) {
    const r = revision.row,
      key = r.id,
      prior = old.get(key);
    old.set(key, r);
    if (revision.assisted && (batch ? r.proof?.session : r.proof?.event) === id) {
      affected.add(key);
      continue;
    }
    if (!affected.has(key)) {
      kept.push(revision);
      now.set(key, r);
      continue;
    }
    ensure(prior);
    later.add(key);
    const base = now.get(key) ?? {
      ...blankJob(key, r.task, r.day),
      trial: r.trial,
      extra: r.extra,
      slot: r.slot,
      before: r.before,
    };
    const changesOf = (a: object, b: object) =>
      Object.fromEntries(
        [...new Set([...Object.keys(a), ...Object.keys(b)])]
          .filter((k) => !same(Reflect.get(a, k), Reflect.get(b, k)))
          .map((k) => [k, Reflect.get(b, k)]),
      );
    const merged: Entry = {
      ...base,
      ...changesOf(prior, r),
      costs: { ...base.costs, ...changesOf(prior.costs, r.costs) },
    };
    replayConfirmation(revision, base, merged);
    // A manual reclassification explicitly drops attribution. Do not restore
    // a proof from the old task when undoing an intervening association.
    if (!revision.assisted) merged.proof = r.proof && base.task === r.task ? base.proof : undefined;
    // Timeline observations and manual totals are alternative measurements.
    // An explicit later edit wins over either representation from the base.
    if (r.timing && !same(prior.timing, r.timing)) {
      delete merged.costs.wait;
      delete merged.costs.read;
    } else if (
      (r.costs.wait !== undefined && r.costs.wait !== prior.costs.wait) ||
      (r.costs.read !== undefined && r.costs.read !== prior.costs.read)
    )
      delete merged.timing;
    if (!validTakeover(merged) && same(merged.takeover, base.takeover)) delete merged.takeover;
    if (merged.attempt !== "mixed") delete merged.parts;
    if (merged.costs.redo === undefined) delete merged.redoWeek;
    if (merged.result !== "unfinished") delete merged.remaining;
    if (merged.result === "planned" && merged.attempt === "skipped") merged.attempt = "unknown";
    kept.push({ ...revision, row: merged });
    now.set(key, merged);
  }
  for (const key of affected) changes.push({ id: key, before: old.get(key)!, after: now.get(key) });
  if (!changes.length) return { next: book, changes, later };
  const trial = book.trial ? invalidate(book.trial) : undefined;
  const pending = book.pending?.id && affected.has(book.pending.id) ? undefined : book.pending;
  const next = unpack(JSON.stringify({ ...book, trial, history: kept, pending }), book.binding, categories);
  return { next, changes, later };
}
async function signature(t: Target, salt: string, text: string, sources: Source[], positions: number[]) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      "review/1",
      salt,
      t.task,
      t.slot,
      t.day,
      t.id,
      text,
      positions,
      sources.map((s) => [s.id, s.turn, s.origin, s.complete, s.text, s.grade, s.event]),
    ]),
  );
  const buffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buffer), (x) => x.toString(16).padStart(2, "0")).join("");
}
export async function bookmark(t: Target, text: string, sources: Source[], credits: Credit[]): Promise<Pending> {
  ensure(text.trim() || sources.length);
  const salt = crypto.randomUUID(),
    positions = credits.map((c) => c.part).sort((a, b) => a - b);
  return { ...t, salt, positions, stamp: await signature(t, salt, text, sources, positions) };
}
export async function matches(p: Pending, t: Target, text: string, sources: Source[], credits: Credit[]) {
  // Verify the original checkpoint, not the additional work since then.
  // Only an originally absent final or source list may be filled in later.
  const selected = new Set(credits.map((c) => c.part));
  if (!p.positions.every((part) => selected.has(part))) return false;
  const sameSelection = async (final: string, rows: Source[]) =>
    p.stamp === (await signature(t, p.salt, final, rows, p.positions));
  if (await sameSelection(text, sources)) return true;
  if (!text.trim() || !sources.length) return false;
  if (!p.positions.length && (await sameSelection("", sources))) return true;
  return sameSelection(text, []);
}
