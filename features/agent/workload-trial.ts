import { z } from "zod";
import { route, type Category, type Job } from "./workload-types";
import { jobCost } from "./workload-accounts";

// This allowlist is also the entire handover contract. No observed outcome,
// measurement, day, model identity or authorization can follow a new candidate.
const seconds = z.number().min(0).max(604800);
export const exceptionSchema = z.strictObject({
  task: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/),
  stage: z.enum(["draft", "check", "final"]).optional(),
  gap: seconds.optional(),
  privacy: z.boolean().optional(),
  stop: z.enum(["miss", "late", "incident"]),
  veto: z.enum(["risk", "riskLate"]),
});
export type Exception = z.infer<typeof exceptionSchema>;
const studySchema = z.strictObject({ days: z.int().min(1).max(7), learning: seconds, check: seconds });
export type Study = z.infer<typeof studySchema>;
const changeSchema = z.strictObject({
  action: z.enum(["keep", "narrow", "revert"]),
  reason: z.enum(["time", "risk", "fit", "unknown"]),
  scope: exceptionSchema.optional(),
});
export type Change = z.infer<typeof changeSchema>;
export function narrower(base: Exception, next: Exception) {
  return (
    base.task === next.task &&
    base.stop === next.stop &&
    base.veto === next.veto &&
    (base.stage === undefined || next.stage === base.stage) &&
    (base.privacy === undefined || next.privacy === base.privacy) &&
    (base.gap === undefined || (next.gap !== undefined && next.gap >= base.gap)) &&
    (next.stage !== base.stage || next.gap !== base.gap || next.privacy !== base.privacy)
  );
}
export const trialState = z
  .strictObject({ draft: exceptionSchema, study: studySchema.optional(), follow: changeSchema.optional() })
  .refine(
    ({ draft, study, follow }) =>
      !follow ||
      (study !== undefined &&
        (follow.action === "narrow" ? !!follow.scope && narrower(draft, follow.scope) : !follow.scope)),
  );
export type Trial = z.infer<typeof trialState>;
export function inherit(rule: Exception): Trial {
  return { draft: exceptionSchema.parse(rule) };
}
export function canObserve(value?: Trial) {
  return !!value?.study && !value.follow;
}
export function invalidate(value: Trial): Trial {
  return value.study ? { draft: value.draft, study: value.study } : inherit(value.draft);
}

// Predicates receive *only* fields known at dispatch. In particular, a
// post-delivery privacy reason cannot backfill a pre-delivery restriction.
export function match(rule: Exception, job: Pick<Job, "task" | "extra" | "before">) {
  if (job.extra || job.task !== rule.task) return "outside";
  const x = job.before;
  let missing = false;
  if (rule.stage !== undefined) {
    if (x?.stage === undefined) missing = true;
    else if (rule.stage !== x.stage) return "outside";
  }
  if (rule.privacy !== undefined) {
    if (x?.privacy === undefined) missing = true;
    else if (rule.privacy !== x.privacy) return "outside";
  }
  if (rule.gap !== undefined) {
    if (x?.gap === undefined) missing = true;
    else if (x.gap < rule.gap) return "outside";
  }
  return missing ? "unverified" : "inside";
}

function repetitions(rows: Job[]) {
  const episodes = new Set<string>();
  for (const j of rows)
    if (route(j) === "fallback") episodes.add(j.outage ? "incident:" + j.outage : "job:" + j.id);
  return episodes.size;
}
export function eligible(categories: Category[], jobs: Job[]) {
  return categories.filter(
    (c) =>
      !c.fixed &&
      c.planned !== c.original &&
      repetitions(jobs.filter((j) => !j.extra && !j.trial && j.task === c.id)) >= 2,
  );
}
const disallowed = (j: Job, r: Exception) => j.risk === true || (r.veto === "riskLate" && j.late === true);

export function preview(rule: Exception, jobs: Job[], study: Study) {
  const history = jobs.filter((j) => !j.trial);
  const inside = history.filter((j) => match(rule, j) === "inside");
  const unknown = history.filter((j) => match(rule, j) === "unverified");
  const unchanged = history.length - inside.length - unknown.length;
  const risks = inside.filter((j) => disallowed(j, rule));
  const displaced = inside.filter((j) => route(j) === "direct");
  const repeated = repetitions(inside) >= 2;
  // Checking a condition costs time even when that condition does not fire.
  const inspected = history.filter((j) => !j.extra && j.task === rule.task).length;
  const overhead = study.learning + study.check * inspected;
  const avoidable: { id: string; saved: number }[] = [];
  let loss = 0,
    incomplete = false;
  for (const j of inside) {
    const type = route(j);
    if (type === "bypass") continue; // already doing the proposed work
    const { net } = jobCost(j);
    if (j.reference?.source !== "paired" || net === undefined || !["fallback", "direct"].includes(type)) {
      incomplete = true;
      continue;
    }
    // Include opportunities sacrificed by reverting work that was going well.
    // Only the old-model detour on an actual fallback can fund an avoided retry.
    if (net > 0) loss += net;
    else if (type === "fallback" && net < 0) avoidable.push({ id: j.id, saved: -net });
  }
  avoidable.sort((a, b) => b.saved - a.saved);
  let accrued = 0,
    minimum: number | undefined;
  const target = overhead + loss;
  const ledger = avoidable.map((v, i) => {
    accrued += v.saved;
    if (
      minimum === undefined &&
      !incomplete &&
      accrued - target > Number.EPSILON * 16 * Math.max(1, accrued, target)
    )
      minimum = i + 1;
    return { ...v, accrued };
  });
  return {
    inside,
    unknown,
    unchanged,
    risks,
    displaced,
    repeated,
    inspected,
    overhead,
    loss,
    incomplete,
    ledger,
    minimum,
  };
}
export function register(draft: Exception, study: Study, jobs: Job[], categories: Category[], confirmed: boolean) {
  const next = trialState.parse({ draft, study });
  if (
    !confirmed ||
    jobs.some((j) => j.trial) ||
    !eligible(categories, jobs).some((c) => c.id === draft.task) ||
    !preview(draft, jobs, study).repeated
  )
    throw Error("scope");
  return next;
}

// A trial row still describes the *originally adopted* assignment. Only
// skipping that candidate and using the prior model applies this exception.
export function observation(rule: Exception, study: Study, jobs: Job[]) {
  const period = jobs.filter((j) => j.trial && j.day >= 1 && j.day <= study.days);
  const inside = period.filter((j) => match(rule, j) === "inside");
  const unknown = period.filter((j) => match(rule, j) === "unverified");
  const applied = inside.filter((j) => route(j) === "bypass");
  const onTime = applied.filter((j) => j.late === false);
  const risks = inside.filter((j) => disallowed(j, rule));
  const stopped = inside.some((j) =>
    rule.stop === "miss" ? j.result === "unfinished" : rule.stop === "late" ? j.late === true : !!j.outage,
  );
  const safe =
    applied.length > 0 &&
    onTime.length > 0 &&
    !risks.length &&
    !stopped &&
    applied.every((j) => j.risk === false && j.late !== undefined);
  const paired = applied.map((j) => jobCost(j).net).filter((n): n is number => n !== undefined);
  return {
    inside,
    unknown,
    applied,
    onTime,
    risks,
    stopped,
    safe,
    paired: paired.length,
    net: paired.length ? paired.reduce((a, b) => a + b, 0) : undefined,
  };
}
export function confirm(value: Trial, follow: Change, jobs: Job[], confirmed: boolean) {
  if (!confirmed || !canObserve(value)) throw Error("confirm");
  const next = trialState.parse({ ...value, follow });
  if (follow.action !== "revert" && !observation(follow.scope ?? next.draft, next.study!, jobs).safe)
    throw Error("evidence");
  return next;
}
export function carry(value: Trial, jobs: Job[]) {
  if (!value.study || !value.follow || value.follow.action === "revert") return;
  const rule = value.follow.scope ?? value.draft;
  if (!observation(rule, value.study, jobs).safe) return;
  return exceptionSchema.parse(rule);
}
