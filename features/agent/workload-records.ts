import { z } from "zod";
import { proofSchema } from "./adoption-schema";
import type { Week } from "./crossover-types";
import { assign, counts } from "./crossover-decision";
import type { Receipt } from "./crossover-return";
import { timingSchema } from "./workload-time";
import { route, type Job, type Category } from "./workload-types";
import { readObject } from "@/features/benchmark/portable-service-parser";

export const owners = ["planned", "other", "human", "joint"] as const;
export const reasons = ["privacy", "unavailable", "wait", "habit", "quality", "unknown"] as const;
export const costKeys = ["wait", "read", "handoff", "human", "redo"] as const;
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,72}$/);
const seconds = z.number().finite().min(0).max(604800);
const day = z.int().min(1).max(7);
const event = z.strictObject({
  id: key,
  side: z.enum(["planned", "other"]),
  replay: z.boolean(),
  seconds: seconds.optional(),
});
export function validTakeover(j: Job) {
  const { start, delivered } = j.takeover ?? {};
  if (delivered === undefined) return true;
  return (
    j.result !== "unfinished" &&
    delivered >= (start ?? 0) &&
    (j.costs.human ?? 0) <= delivered - (start ?? 0) + 1e-9
  );
}
export const jobSchema = z
  .strictObject({
    id: key,
    // Match task IDs from the parent workweek and trial scope.
    task: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/),
    day,
    extra: z.boolean(),
    slot: z.int().positive().max(1e9).optional(),
    result: z.enum(["planned", "other", "human", "unfinished", "unknown"]),
    attempt: z.enum(["tried", "skipped", "mixed", "unknown"]),
    eligibility: z.enum(["yes", "no", "unknown"]).optional(),
    reason: z.enum(reasons).optional(),
    secondary: z.enum(reasons).optional(),
    recurrence: z.enum(["once", "repeat", "unknown"]).optional(),
    outage: key.optional(),
    before: z
      .strictObject({
        stage: z.enum(["draft", "check", "final"]).optional(),
        privacy: z.boolean().optional(),
        gap: seconds.optional(),
        difficulty: z.enum(["easy", "hard"]).optional(),
      })
      .optional(),
    reuse: z.enum(["full", "part", "none"]).optional(),
    human: z.enum(["edit", "rewrite", "restart"]).optional(),
    takeover: z.strictObject({ start: seconds.optional(), delivered: seconds.optional() }).optional(),
    late: z.boolean().optional(),
    risk: z.boolean().optional(),
    reference: z.strictObject({ source: z.enum(["paired", "estimate"]), seconds }).optional(),
    costs: z.strictObject({
      wait: seconds.optional(),
      read: seconds.optional(),
      handoff: seconds.optional(),
      human: seconds.optional(),
      redo: seconds.optional(),
    }),
    proof: proofSchema.optional(),
    timing: timingSchema.optional(),
    remaining: seconds.optional(),
    redoWeek: z.int().min(0).max(1).optional(),
    trial: z.boolean().optional(),
    parts: z.array(z.enum(owners)).max(32).optional(),
    link: z.strictObject({ first: key, second: key, confirmed: z.literal(true) }).optional(),
    events: z.array(event).min(1).max(64).optional(),
  })
  .superRefine((j, ctx) => {
    function bad(path: string) {
      ctx.addIssue({ code: "custom", path: [path], message: "inconsistent" });
    }
    if (!validTakeover(j)) bad("takeover");
    if (j.extra === (j.slot !== undefined)) bad("slot");
    if (j.result === "planned" && j.attempt === "skipped") bad("attempt");
    if (
      j.secondary &&
      (!j.reason || j.reason === "unknown" || j.secondary === j.reason || j.secondary === "unknown")
    )
      bad("secondary");
    if (j.link?.first && j.link.first === j.link.second) bad("link");
    if (j.events) {
      const ids = new Set(j.events.map((e) => e.id));
      if (ids.size !== j.events.length || (j.attempt === "skipped" && j.events.some((e) => e.side === "planned")))
        bad("events");
    }
    if (j.attempt === "mixed" && !j.parts && !j.proof?.contributors?.length) bad("parts");
    if (j.parts && j.attempt !== "mixed") bad("parts");
    if (j.parts?.length && !j.parts.includes("joint") && new Set(j.parts).size < 2) bad("parts");
    if (j.remaining !== undefined && j.result !== "unfinished") bad("remaining");
    if (j.redoWeek !== undefined && j.costs.redo === undefined) bad("redoWeek");
    if (j.timing && (j.costs.wait !== undefined || j.costs.read !== undefined)) bad("timing");
  });
export type Entry = z.infer<typeof jobSchema>;
// Old journals only retain snapshots. A later confirmation can repeat the same
// values without a visible delta, so keep explicit intent on that revision only.
const confirmedFields = z.strictObject({
  result: z.boolean(),
  attempt: z.boolean(),
  human: z.boolean(),
  redo: z.boolean(),
  override: z.boolean(),
});
export const revisionsSchema = z
  .array(
    z.strictObject({
      row: jobSchema,
      void: z.literal(true).optional(),
      assisted: z.literal(true).optional(),
      confirmed: confirmedFields.optional(),
    }),
  )
  .max(1500);
export type Revision = z.infer<typeof revisionsSchema>[number];
export function categoriesFor(w: Week, candidate: string, r: Receipt): Category[] {
  return assign(w, r.plan, candidate).map(({ task, model }, i) => ({
    id: task.id,
    name: task.name,
    planned: model,
    original: task.baseline,
    frequency: r.categories[i].frequency,
    fixed: task.fixed,
    critical: task.critical,
    parts: task.required.length,
    labels: task.required,
  }));
}
export function visibleRows(history: Revision[]) {
  const rows = new Map<string, Entry>();
  for (const x of history)
    if (x.void) rows.delete(x.row.id);
    else rows.set(x.row.id, x.row);
  return [...rows.values()];
}
function check(v: unknown): asserts v {
  if (!v) throw Error("ledger");
}
export function validateHistory(history: Revision[], categories: Category[]) {
  const list = new Map(categories.map((c) => [c.id, c]));
  const seen = new Map<string, Entry>();
  const events = new Map<string, string>();
  const slots = new Set<string>();
  const proofs = new Set<string>();
  for (const { row: j, void: removed, assisted, confirmed } of history) {
    if (confirmed) check(assisted);
    if (assisted) {
      check(j.proof && !j.trial && !removed && !proofs.has(j.proof.event));
      proofs.add(j.proof.event);
    } else if (j.proof) check(JSON.stringify(seen.get(j.id)?.proof) === JSON.stringify(j.proof));
    const category = list.get(j.task);
    check(category);
    check(j.extra || (j.slot !== undefined && j.slot <= category.frequency[1]));
    if (j.parts) check(j.parts.length === category.parts);
    const prior = seen.get(j.id);
    if (prior) {
      check(
        !!prior.trial === !!j.trial &&
          prior.day === j.day &&
          JSON.stringify(prior.before) === JSON.stringify(j.before),
      );
      if (removed) check(JSON.stringify(prior) === JSON.stringify(j));
    } else check(!removed);
    for (const id of [...(j.events ?? []).map((e) => e.id), ...(j.link ? [j.link.first, j.link.second] : [])]) {
      check(!events.has(id) || events.get(id) === j.id);
      events.set(id, j.id);
    }
    seen.set(j.id, j);
  }
  for (const j of visibleRows(history)) {
    if (j.extra) continue;
    const k = JSON.stringify([!!j.trial, j.task, j.slot]);
    check(!slots.has(k));
    slots.add(k);
  }
  return history;
}
export function blankJob(id: string, task: string, day = 1, trial = false): Entry {
  return { id, task, day, trial, extra: false, slot: 1, result: "unknown", attempt: "unknown", costs: {} };
}
export function available(row: Entry, jobs: Entry[], cat: Category): Entry {
  const taken = new Set(
    jobs
      .filter((x) => x.id !== row.id && x.task === cat.id && !!x.trial === !!row.trial && !x.extra)
      .map((x) => x.slot),
  );
  let slot = 1;
  while (taken.has(slot)) slot++;
  const extra = slot > cat.frequency[1];
  return { ...row, task: cat.id, slot: extra ? undefined : slot, extra };
}
export function gaps(rows: Entry[], cs: Category[], trial = false) {
  return cs.map((c) => {
    const n = rows.filter((j) => j.task === c.id && !j.extra && !!j.trial === trial).length;
    return { category: c, used: n, low: Math.max(0, c.frequency[0] - n), high: Math.max(0, c.frequency[1] - n) };
  });
}
export function lastAttempt(row: Entry) {
  const a = row.events ?? [];
  if (row.result !== "other" || a.at(-1)?.side !== "other") return;
  for (let i = a.length - 2; i >= 0; i--) if (a[i].side === "planned") return a[i];
}
// Ordered, opaque event references. Cache hits never inherit original elapsed time.
export function normalize(row: Entry): Entry {
  return { ...row, events: row.events?.map((e) => (e.replay ? { id: e.id, side: e.side, replay: true } : e)) };
}
const input = z.strictObject({
  format: z.literal("studio.work.events.v1"),
  binding: z.string().regex(/^[a-f0-9]{64}$/),
  sample: z.boolean(),
  jobs: z.array(jobSchema).min(1).max(512),
});
export function merge(
  text: string,
  binding: string,
  sample: boolean,
  history: Revision[],
  categories: Category[],
) {
  check(text.length <= 1048576);
  const parsed = input.parse(readObject(text));
  check(parsed.binding === binding && parsed.sample === sample);
  const known = new Map(history.map((r) => [r.row.id, r.row]));
  const additions: Revision[] = [];
  for (const item of parsed.jobs) {
    const row = normalize(item);
    check(!row.trial && !row.proof);
    const old = known.get(row.id);
    if (old) {
      check(JSON.stringify(row) === JSON.stringify(old));
      continue;
    }
    known.set(row.id, row);
    additions.push({ row });
  }
  const next = [...history, ...additions];
  check(next.length <= 1500);
  return {
    next: validateHistory(next, categories),
    added: additions.length,
    duplicates: parsed.jobs.length - additions.length,
  };
}
export function privacySummary(jobs: Job[], sample: boolean, limited: boolean) {
  const rows = jobs.filter((j) => !j.extra && !j.trial);
  const bucket = (n: number) => (n < 3 ? "suppressed" : counts(n));
  return {
    format: "studio.work.bands.v1",
    sample,
    limited,
    paths: Object.fromEntries(
      (["direct", "fallback", "bypass", "mixed", "human", "unfinished", "unknown"] as const).map((k) => [
        k,
        bucket(rows.filter((j) => route(j) === k).length),
      ]),
    ),
  };
}
export function exercise(task = "routine"): Revision[] {
  return Array.from({ length: 12 }, (_, i): Revision => {
    const change = i === 9 || i === 10,
      skip = i === 11;
    return {
      row: jobSchema.parse({
        ...blankJob("job-" + (i + 1), task, 1 + (i % 7)),
        slot: i + 1,
        result: change || skip ? "other" : "planned",
        attempt: skip ? "skipped" : "tried",
        late: false,
        risk: false,
        before: { difficulty: i % 2 ? "easy" : "hard", stage: "draft", privacy: false, gap: 45 },
        reason: change ? "quality" : skip ? "habit" : undefined,
        reference: { source: "paired", seconds: 60 },
        costs: { wait: change ? 60 : skip ? 50 : 42, read: 10, handoff: change ? 30 : 0, human: 0, redo: 0 },
      }),
    };
  });
}
