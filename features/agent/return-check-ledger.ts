import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { z } from "zod";
import { minimumOpportunities, type FollowUpResult } from "@/features/benchmark/follow-up";
import type { TrialDigest } from "./locate-bridge";

export const backupLimit = 1024 * 1024;
export const localKey = "studio.return-check.v1";
export const dayMs = 86400000;
export const dayOf = (ms = Date.now()) => Math.floor(ms / dayMs);
const day = z.int().nonnegative().max(100000);
const slot = z.int().min(1).max(9999);
const seconds = z.int().nonnegative().max(31536000);
const count = z.int().nonnegative().max(10000000);
// Only aggregate context reaches a review. The delivery identity is local,
// scoped to the person and opportunity and never included in backups.
const excerptSupplement = z.strictObject({
  token: z.string().regex(/^[0-9a-f]{64}$/),
  regions: count.min(1),
  gaps: count,
  sameAttempt: z.boolean(),
  matched: z.boolean(),
});
export type ExcerptSupplement = z.infer<typeof excerptSupplement>;
export const effortFields = ["prepare", "check", "correct"] as const;
const effort = z.strictObject({
  prepare: seconds.optional(),
  check: seconds.optional(),
  correct: seconds.optional(),
});
export type EvidenceEffort = z.infer<typeof effort>;
const evidence = excerptSupplement.extend({ effort }).refine((v) => v.matched);
export function verifiedSupplement(candidate: unknown): ExcerptSupplement | undefined {
  const parsed = excerptSupplement.safeParse(candidate);
  return parsed.success && parsed.data.matched ? parsed.data : undefined;
}
const digest = z
  .strictObject({
    sample: z.boolean(),
    issue: z.enum(["status", "quantity", "scope", "other"]),
    verdict: z.enum(["keep", "candidate", "review", "insufficient"]),
    paired: count,
    wins: count,
    losses: count,
    blocked: count,
    pending: count,
  })
  .refine((x) => x.wins + x.losses <= x.paired);

export function summaryFor(result: unknown, sample: boolean): TrialDigest | undefined {
  const parsed = digest.safeParse(result);
  return parsed.success && parsed.data.sample === sample ? parsed.data : undefined;
}

export const uses = ["keep", "some", "all"] as const;
export const outcomes = [...uses, "rollback", "unused", "refused", "lost"] as const;
export const plans = [...uses, "unknown"] as const;
export const scopes = ["incident", "routine", "critical"] as const;
export const states = ["same", "changed", "unknown"] as const;
export const risks = ["yes", "no", "unknown"] as const;
export const visits = [
  "self",
  "reminded",
  "assisted",
  "declined",
  "none",
  "lost",
] as const satisfies readonly FollowUpResult[];
export function chanceExists(visit: FollowUpResult) {
  return visit !== "none" && visit !== "lost";
}
const actual = z
  .strictObject({
    day,
    use: z.enum(outcomes),
    environment: z.enum(states),
    harm: z.enum(risks),
    seconds: seconds.optional(),
  })
  .refine(
    (x) =>
      hasOutcome(x.use) || (x.environment === "unknown" && x.harm === "unknown" && x.seconds === undefined),
  );
const task = z
  .strictObject({
    number: slot,
    start: day,
    term: z.int().min(1).max(365),
    budget: seconds.optional(),
    scope: z.enum(scopes),
    independent: z.boolean(),
    planned: z.enum(plans),
    hazard: z.boolean(),
    summary: digest.optional(),
    actual: actual.optional(),
    evidence: evidence.optional(),
  })
  .refine((t) => !t.actual || t.actual.day >= t.start);
const visitSchema = z
  .strictObject({ kind: z.enum(visits), confirmed: z.boolean() })
  .refine((v) => !v.confirmed || chanceExists(v.kind));
const chance = z
  .strictObject({
    person: slot,
    opportunity: slot,
    tasks: z.array(task).min(1).max(100),
    visit: visitSchema.optional(),
  })
  .refine((c) => new Set(c.tasks.map((t) => t.number)).size === c.tasks.length);
const journal = z
  .strictObject({
    schema: z.literal("studio.return-check.v1"),
    sample: z.boolean(),
    chances: z.array(chance).max(250),
  })
  .refine((j) => {
    let n = 0;
    for (const c of j.chances) {
      if (j.sample && c.visit?.confirmed) return false;
      const deliveries = new Set<string>();
      for (const t of c.tasks) {
        if (++n > 1000 || (t.summary && t.summary.sample !== j.sample)) return false;
        if (t.evidence) {
          if (j.sample || deliveries.has(t.evidence.token)) return false;
          deliveries.add(t.evidence.token);
        }
      }
    }
    return new Set(j.chances.map(keyOf)).size === j.chances.length;
  });
export type Task = z.infer<typeof task>;
export type Observation = NonNullable<Task["actual"]>;
export type Chance = z.infer<typeof chance>;
export type Journal = z.infer<typeof journal>;
export type Address = Pick<Chance, "person" | "opportunity">;
export type ReviewKey = Address & { number: number };
export type Visit = NonNullable<Chance["visit"]>;
export const emptyJournal = (sample: boolean): Journal => ({
  schema: "studio.return-check.v1",
  sample,
  chances: [],
});
export const keyOf = (c: Address) => c.person + "." + c.opportunity;
export const taskKey = (c: Address, n: number) => keyOf(c) + "." + n;
export const same = (a: Address, b: Address) => keyOf(a) === keyOf(b);
export const hasOutcome = (value: (typeof outcomes)[number]) =>
  value !== "unused" && value !== "refused" && value !== "lost";
export function checkJournal(data: unknown, sample: boolean, today = dayOf()) {
  const value = journal.parse(data);
  if (
    sample !== value.sample ||
    value.chances.some((c) => c.tasks.some((t) => t.start > today || (t.actual && t.actual.day > today)))
  )
    throw Error("scope");
  return value;
}
export function readJournal(text: string, sample: boolean, today = dayOf()) {
  if (text.length > backupLimit || new TextEncoder().encode(text).byteLength > backupLimit)
    throw Error("size");
  const parsed = checkJournal(JSON.parse(text), sample, today);
  // Zod guarantees schema shape. Count members as well so duplicate JSON
  // keys, including escaped ones, cannot override a consent or a result.
  if (countJsonMembers(text, true) !== countJsonMembers(JSON.stringify(parsed), true))
    throw Error("duplicate");
  return parsed;
}
export function addPlan(j: Journal, a: Address, t: Omit<Task, "actual" | "evidence">, today = dayOf()) {
  if (t.start !== today || "actual" in t || "evidence" in t) throw Error("start");
  const exists = j.chances.some((c) => same(c, a));
  const chances = exists
    ? j.chances.map((c) => (same(c, a) ? { ...c, tasks: [...c.tasks, t] } : c))
    : [...j.chances, { person: a.person, opportunity: a.opportunity, tasks: [t] }];
  return checkJournal({ ...j, chances }, j.sample, today);
}
function amend(j: Journal, a: Address, fn: (c: Chance) => Chance, today: number) {
  if (!j.chances.some((c) => same(c, a))) throw Error("chance");
  return checkJournal({ ...j, chances: j.chances.map((c) => (same(c, a) ? fn(c) : c)) }, j.sample, today);
}
export function observe(j: Journal, a: ReviewKey, data: Omit<Observation, "day">, today = dayOf()) {
  return amend(
    j,
    a,
    (c) => {
      if (!c.tasks.some((t) => a.number === t.number)) throw Error("task");
      return {
        ...c,
        tasks: c.tasks.map((t) => (t.number === a.number ? { ...t, actual: { ...data, day: today } } : t)),
      };
    },
    today,
  );
}
export function setVisit(j: Journal, a: Address, visit: Visit, today = dayOf()) {
  return amend(j, a, (c) => ({ ...c, visit }), today);
}
export function linkedTask(c: Chance, token: string) {
  return c.tasks.find((t) => t.evidence?.token === token);
}
export function evidenceTotals(c: Chance) {
  const links = c.tasks.flatMap((t) => (t.evidence ? [t.evidence] : []));
  return {
    deliveries: links.length,
    regions: links.reduce((n, x) => n + x.regions, 0),
    stages: effortFields.map((field) => {
      const values = links.flatMap((x) => (x.effort[field] === undefined ? [] : [x.effort[field]]));
      return { field, known: values.reduce((n, s) => n + s, 0), missing: links.length - values.length };
    }),
  };
}
// No caller-supplied task object is merged here. A verified excerpt may
// update a single existing observation's supporting facts, never its forecast.
export function linkEvidence(
  j: Journal,
  key: ReviewKey,
  source: ExcerptSupplement,
  costs: EvidenceEffort,
  confirmed: boolean,
  today = dayOf(),
) {
  const data = verifiedSupplement(source);
  if (j.sample || confirmed !== true || !data) throw Error("verification");
  return amend(
    j,
    key,
    (c) => {
      const row = c.tasks.find((t) => t.number === key.number);
      if (!row || (row.evidence && row.evidence.token !== data.token)) throw Error("task");
      const previous = linkedTask(c, data.token);
      if (previous && previous.number !== key.number) throw Error("duplicate");
      const entry = evidence.parse({ ...data, effort: costs });
      return { ...c, tasks: c.tasks.map((t) => (t === row ? { ...t, evidence: entry } : t)) };
    },
    today,
  );
}
export function unlinkEvidence(j: Journal, key: ReviewKey, token: string, today = dayOf()) {
  return amend(
    j,
    key,
    (c) => {
      const row = linkedTask(c, token);
      if (!row || row.number !== key.number) throw Error("task");
      const clean = { ...row };
      delete clean.evidence;
      return { ...c, tasks: c.tasks.map((t) => (t === row ? clean : t)) };
    },
    today,
  );
}
export function differences(t: Task, today = dayOf()) {
  const v = t.actual;
  const complete = !!v && hasOutcome(v.use);
  const early = complete && v.day < t.start + t.term;
  const comparable =
    complete && !early && v.environment === "same" && v.harm !== "unknown" && t.planned !== "unknown";
  const barrier = t.hazard || !!t.summary?.blocked || v?.harm === "yes";
  const over = t.budget !== undefined && v?.seconds !== undefined ? v.seconds > t.budget : undefined;
  const change = !complete
    ? "missing"
    : v.use === "rollback"
      ? "rollback"
      : !comparable
        ? "unclear"
        : t.planned === v.use
          ? "match"
          : uses.indexOf(t.planned as (typeof uses)[number]) < uses.indexOf(v.use as (typeof uses)[number])
            ? "expanded"
            : "reduced";
  const due = t.start + t.term;
  return {
    barrier,
    complete,
    comparable,
    over,
    change,
    due,
    early,
    state: v && !early ? "reviewed" : today >= due ? "due" : "later",
  } as const;
}
// One task ID per independent deliverable. A repeated run can still expose harm.
export function assessChance(c: Chance, today = dayOf()) {
  const all = c.tasks.map((t) => ({ ...differences(t, today), task: t }));
  const distinct = all.filter((x) => x.task.independent);
  const comparable = distinct.filter((x) => x.comparable);
  const unverified = distinct.filter(
    (x) =>
      !x.task.summary?.paired ||
      x.task.summary.pending > 0 ||
      x.task.summary.wins === 0 ||
      x.task.summary.verdict !== "candidate" ||
      x.task.summary.losses > 0,
  );
  const routine = distinct.some((x) => x.task.scope === "routine");
  const incident = distinct.some((x) => x.task.scope === "incident");
  const adopted = distinct.filter((x) => x.complete && x.task.actual?.use === "all").length;
  const rollbacks = all.filter((x) => x.change === "rollback").length;
  const barriers = all.filter((x) => x.barrier).length;
  const over = all.filter((x) => x.over).length;
  const unknownCost = all.filter((x) => x.over === undefined).length;
  const conflict = new Set(all.filter((x) => x.complete).map((x) => x.task.actual!.use)).size > 1;
  const signal = barriers
    ? "stop"
    : rollbacks
      ? "rollback"
      : over
        ? "over"
        : conflict
          ? "split"
          : !routine || !incident || distinct.length < 2
            ? "coverage"
            : unverified.length ||
                comparable.length !== distinct.length ||
                unknownCost ||
                all.some(
                  (x) =>
                    !x.complete ||
                    x.task.actual?.harm === "unknown" ||
                    x.task.actual?.environment !== "same" ||
                    x.early,
                )
              ? "check"
              : adopted === distinct.length
                ? "consider"
                : "retain";
  return {
    independent: distinct.length,
    related: all.length - distinct.length,
    paired: all.reduce((n, x) => n + (x.task.summary?.paired ?? 0), 0),
    categories: scopes.filter((s) => distinct.some((x) => x.task.scope === s)),
    routine,
    incident,
    comparable: comparable.length,
    matched: comparable.filter((x) => x.change === "match").length,
    missing: all.filter((x) => !x.complete).length,
    early: all.filter((x) => x.early).length,
    barriers,
    rollbacks,
    over,
    unknownCost,
    conflict,
    signal,
  } as const;
}
export function queue(j: Journal, today = dayOf()) {
  return j.chances
    .flatMap((c) => c.tasks.map((t) => ({ c, t, info: differences(t, today), id: taskKey(c, t.number) })))
    .sort(
      (a, b) =>
        Number(a.info.state === "reviewed") - Number(b.info.state === "reviewed") ||
        a.info.due - b.info.due ||
        a.id.localeCompare(b.id),
    );
}
export function visitsIn(j: Journal) {
  const totals = {
    self: 0,
    reminded: 0,
    assisted: 0,
    declined: 0,
    none: 0,
    lost: 0,
    pending: 0,
    unconfirmed: 0,
  };
  for (const c of j.chances) {
    if (!c.visit) totals.pending++;
    else if (chanceExists(c.visit.kind) && (j.sample || !c.visit.confirmed)) totals.unconfirmed++;
    else totals[c.visit.kind]++;
  }
  const eligible = totals.self + totals.reminded + totals.assisted + totals.declined;
  return {
    totals,
    eligible,
    remaining: Math.max(minimumOpportunities - eligible, 0),
    rate: !j.sample && eligible >= minimumOpportunities ? totals.self / eligible : undefined,
  };
}
