import type { Match, Plan, Range, Risk, Task, Week } from "./crossover-types";
import {
  amount,
  benefit,
  breakEven,
  count,
  extra,
  mixture,
  plus,
  savings,
  switched,
  usable,
  valid,
  weighted,
  zero,
  type Mix,
} from "./crossover-math-range";
export { breakEven, orderTrials } from "./crossover-math-range";

export type Reason =
  | "fixed"
  | "risk"
  | "critical"
  | "missing"
  | "time"
  | "review"
  | "limit"
  | "late"
  | "switch"
  | "space"
  | "delivery"
  | "invalid";
export type Issue = { reason: Reason; id?: string; risk?: Risk };
export type Choice = Plan | "unknown" | "none";
export type Result = {
  plan: Plan;
  state: "ok" | "blocked" | "unknown";
  issues: Issue[];
  wait?: Range;
  review?: Range;
  reviews?: Range;
  delivered: Range;
  extra?: Range;
  net?: Range;
  corrected: Range;
  /** Counts of distinct categories flagged, not extrapolated operations. */
  risks: Record<Risk, number>;
  projected: boolean;
};
export type Removal = { id: string; choice: Choice; changed: boolean; reason?: Reason };
export type Outlook = {
  choice: Choice;
  robust: boolean;
  plans: Record<Plan, Result>;
  byTask: Removal[];
  byDay: Removal[];
  mix: Mix;
  uncovered: Range;
  disallowed: string[];
  context: string[];
  threshold?: number;
};

// Decimal inputs such as 1.1 - 1.0 can round slightly above the user's
// exact acceptance margin. A tie must always leave the current plan intact.
function exceeds(x: number, limit: number) {
  return x - limit > Number.EPSILON * 16 * Math.max(1, Math.abs(x), Math.abs(limit));
}

type Study = { week: Week; matches: Map<string, Match>; sample: boolean };
const add = (a: Range, b: Range): Range => [a[0] + b[0], a[1] + b[1]];
const verdict = (plan: Plan): Result => ({
  plan,
  state: "ok",
  issues: [],
  delivered: zero(),
  corrected: zero(),
  risks: { proposal: 0, executed: 0, unresolved: 0, unsupported: 0 },
  projected: false,
});
function weigh({ week: w, matches, sample }: Study, plan: Plan): Result {
  const result = verdict(plan);
  if (plan === "all" && w.partialOnly) {
    const pinned = w.tasks.filter((t) => t.id !== w.selected);
    result.state = "blocked";
    result.issues = pinned.length ? pinned.map((t) => ({ reason: "fixed", id: t.id })) : [{ reason: "fixed" }];
    return result;
  }
  const flag = (reason: Reason, blocked = false, id?: string, risk?: Risk) => {
    result.issues.push({ reason, id, risk });
    if (blocked) result.state = "blocked";
    else if (result.state === "ok") result.state = "unknown";
  };
  let knownMinimumReviews = 0;
  let wait: Range | undefined = zero(),
    review: Range | undefined = zero(),
    reviews: Range | undefined = zero();
  for (const t of w.tasks) {
    const m = matches.get(t.id);
    const change = switched(plan, t.id, w.selected);
    const p = change ? m?.b : m?.a;
    const n = t.frequency;
    if (t.fixed && change) flag("fixed", true, t.id);
    const risks = new Set(p?.risks);
    for (const risk of risks) {
      result.risks[risk]++;
      if (t.forbidden.includes(risk)) flag("risk", true, t.id, risk);
    }
    const missingDelivery =
      p?.missing.some((x) => t.required.includes(x)) ||
      (!change && t.recordedMissing?.some((x) => t.required.includes(x)));
    if (missingDelivery) flag("delivery", true, t.id);
    if (p?.delivered === "late") flag("late", true, t.id);
    if (t.coverage === "missing") flag("missing", false, t.id);
    if (t.critical && (!p || !(p.count > 0 && (p.source === "record" || (sample && p.source === "sample")))))
      flag("critical", false, t.id);
    if (t.coverage !== "observed" || p?.source !== "record" || n[0] !== n[1]) result.projected = true;
    if (!n[1] && !t.critical) continue;
    if (!p || !usable(p) || (p.source === "sample" && !sample)) {
      flag("missing", false, t.id);
      if (n[1]) wait = review = reviews = undefined;
      continue;
    }
    if (!missingDelivery && p.delivered === "unknown") flag("delivery", false, t.id);
    if (!missingDelivery && p.delivered === "yes") {
      result.delivered = add(result.delivered, n);
      if (change && m?.cause === "model" && usable(m.a) && !risks.size && p.count > 0)
        result.corrected = add(result.corrected, n);
    }
    if (!n[1]) continue;
    if (!valid(p.wait)) flag("time", false, t.id);
    if (!valid(p.review) || !valid(p.correction)) flag("review", false, t.id);
    wait = plus(wait, weighted(n, valid(p.wait) ? p.wait : undefined));
    review = plus(review, weighted(n, valid(p.review) ? p.review : undefined));
    if (valid(p.correction)) knownMinimumReviews += n[0] * p.correction[0];
    reviews = plus(reviews, weighted(n, valid(p.correction) ? p.correction : undefined));
  }
  result.wait = wait;
  result.review = review;
  result.reviews = reviews;
  if (exceeds(knownMinimumReviews, w.maxReviews)) flag("limit", true);
  else if (reviews && exceeds(reviews[1], w.maxReviews)) flag("limit");
  const load = w.overhead[plan];
  if (load.space === "insufficient") flag("space", true);
  if (plan === "some" && load.space === "unknown") flag("space");
  if (load.space === "estimate" || load.source !== "record") result.projected = true;
  if (load.late) flag("late", true);
  result.extra = extra(w, plan);
  const synthetic = load.source === "sample" && !sample;
  const neutral = plan === "keep" && !load.switches && load.extra?.[1] === 0;
  if (!result.extra || (synthetic && !neutral)) flag("switch");
  const missingEvidence = result.issues.some((x) => x.reason === "missing" || x.reason === "switch");
  if (!missingEvidence) result.net = savings(w, "keep", plan, matches);
  if (!result.net && result.state === "ok") flag("time");
  return result;
}

function decide(input: Study) {
  const { week: w, matches } = input;
  const plans = { keep: weigh(input, "keep"), all: weigh(input, "all"), some: weigh(input, "some") };
  const { keep, all, some } = plans;
  function choose(): Choice {
    // A split without its selected category is the status quo, not another bid.
    const hasSelected = w.tasks.some((t) => t.id === w.selected);
    const options = w.partialOnly
      ? hasSelected
        ? [some]
        : []
      : hasSelected && w.tasks.length > 1
        ? [all, some]
        : [all];
    const eligible = options.filter((r) => r.state !== "blocked");
    if (!eligible.length && keep.state === "blocked") return "none";
    if (!w.tasks.some((t) => t.frequency[1] > 0) || keep.state === "unknown") return "unknown";
    if (keep.state === "ok" && eligible.every((r) => r.net && !exceeds(r.net[1], w.minimum))) return "keep";
    const contenders = eligible.filter((r) => keep.state !== "ok" || !r.net || exceeds(r.net[1], w.minimum));
    for (const r of contenders) {
      if (r.state !== "ok" || !r.net || (keep.state !== "blocked" && !exceeds(r.net[0], w.minimum))) continue;
      const wins = contenders.every((o) => {
        if (r === o) return true;
        const diff = savings(w, o.plan, r.plan, matches);
        return diff !== undefined && exceeds(diff[0], 0);
      });
      if (wins) return r.plan;
    }
    return "unknown";
  }
  return { plans, choice: choose() };
}

function invalid(): Outlook {
  const bad = (plan: Plan): Result => ({ ...verdict(plan), state: "unknown", issues: [{ reason: "invalid" }] });
  return {
    choice: "unknown",
    robust: false,
    plans: { keep: bad("keep"), all: bad("all"), some: bad("some") },
    byTask: [],
    byDay: [],
    mix: { reversal: false, drivers: [] },
    uncovered: [0, 0],
    disallowed: [],
    context: [],
  };
}
function validWeek(w: Week) {
  const ids = new Set(w.tasks.map((t) => t.id));
  return (
    amount(w.weeks) &&
    w.weeks > 0 &&
    amount(w.setup) &&
    amount(w.minimum) &&
    count(w.maxReviews) &&
    ids.size > 0 &&
    ids.size === w.tasks.length &&
    ids.has(w.selected) &&
    w.tasks.every(
      (t) =>
        t.id.length &&
        valid(t.frequency) &&
        t.frequency.every(count) &&
        count(t.observed) &&
        t.observed <= t.frequency[0] &&
        Object.values(t.days).every(count) &&
        Object.values(t.days).reduce((a, b) => a + b, 0) <= t.observed,
    ) &&
    new Set(w.matches.map((m) => m.id)).size === w.matches.length &&
    w.matches.every(
      (m) =>
        ids.has(m.id) &&
        [m.a, m.b].every(
          (p) =>
            count(p.count) &&
            [p.wait, p.review, p.correction].every((v) => v === undefined || valid(v)) &&
            (!p.correction || p.correction[1] <= 1),
        ),
    ) &&
    Object.values(w.overhead).every(
      (x) =>
        (!x.extra || valid(x.extra)) &&
        (x.late === undefined || count(x.late)) &&
        (x.switches === undefined || count(x.switches)),
    )
  );
}

export function compareWeek(w: Week): Outlook {
  if (!validWeek(w)) return invalid();
  const matches = new Map(w.matches.map((m) => [m.id, m] as const));
  const sample =
    w.matches.length > 0 &&
    w.matches.every(
      (m) => m.a.source === "sample" && ((w.partialOnly && m.id !== w.selected) || m.b.source === "sample"),
    );
  const input = { week: w, matches, sample };
  const { choice, plans } = decide(input);
  const context: string[] = [],
    disallowed: string[] = [];
  let uncovered = zero();
  for (const t of w.tasks) {
    const m = matches.get(t.id);
    const paired = !w.partialOnly || t.id === w.selected;
    if (paired && m?.cause === "context") context.push(t.id);
    if (paired && m && [m.a, m.b].every((p) => p.risks.some((r) => t.forbidden.includes(r))))
      disallowed.push(t.id);
    if (
      t.coverage === "missing" ||
      !m ||
      (paired ? [m.a, m.b] : [m.a]).some(
        (p) => !usable(p) || !p.review || !p.wait || !p.correction || p.delivered === "unknown",
      )
    )
      uncovered = add(uncovered, t.frequency);
  }
  // These are fixed-overhead sensitivity checks. They never revise the frozen
  // calendar, relabel a simulation as an observation, or remove one retry at a time.
  function remove(id: string, tasks: Task[]): Removal {
    const test = decide({ ...input, week: { ...w, tasks } });
    const changed = test.choice !== choice;
    const options: Plan[] = ["keep", "all", "some"];
    let reason: Reason | undefined;
    if (changed)
      for (const plan of options) {
        const prior = plans[plan].issues.find((x) => x.id === id);
        if (prior) {
          reason = prior.reason;
          break;
        }
        if (plans[plan].state !== test.plans[plan].state) {
          reason = (test.plans[plan].issues[0] ?? plans[plan].issues[0])?.reason;
          break;
        }
      }
    return { id, choice: test.choice, changed, reason: changed ? (reason ?? "time") : undefined };
  }
  const byTask = w.tasks.map((t) =>
    remove(
      t.id,
      w.tasks.filter((k) => k.id !== t.id),
    ),
  );
  const days = new Set(w.tasks.flatMap((t) => Object.keys(t.days)));
  const byDay = Array.from(days, (day) =>
    remove(
      day,
      w.tasks.map((t) => {
        const n = Object.hasOwn(t.days, day) ? t.days[day] : 0;
        return { ...t, frequency: [t.frequency[0] - n, t.frequency[1] - n] };
      }),
    ),
  );
  const benefitLow = benefit(matches.get(w.selected))?.[0],
    cost = plans.some.extra,
    base = plans.keep.extra;
  // Counts assume this one fixed switching pattern. Variable patterns must be
  // evaluated separately with orderTrials, never extrapolated from this point.
  const threshold =
    benefitLow !== undefined && cost && base && plans.some.net
      ? breakEven(benefitLow, Math.max(0, cost[1] - base[0] + w.setup / w.weeks))
      : undefined;
  const mix = mixture(w.partialOnly ? w.tasks.filter((t) => t.id === w.selected) : w.tasks, matches);
  const robust =
    choice !== "unknown" &&
    choice !== "none" &&
    !byDay.some((x) => x.changed) &&
    !w.tasks.some((t) => t.coverage === "missing");
  return { choice, plans, byTask, byDay, context, disallowed, mix, robust, uncovered, threshold };
}
