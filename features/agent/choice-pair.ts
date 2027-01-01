import { z } from "zod";
import type { ChoicePairProps, FairContext, FairSide, EffortDigest } from "./fair-workflow";

export const kinds = ["incident", "routine", "boundary"] as const;
export type Kind = (typeof kinds)[number];
const id = z.string().regex(/^[a-f0-9]{64}$/);
const grade = z.enum(["pass", "fail", "unknown"]);
const budget = z.enum(["within", "over", "missing"]);
const side = z.strictObject({ grade, risk: z.boolean(), budget });
const view = z
  .strictObject({
    token: id,
    mode: z.enum(["first", "equal", "delivery"]),
    limit: z.int().min(0).max(256),
    input: z.enum(["same", "different", "unknown"]),
    coverage: z.boolean(),
    edited: z.boolean(),
    checked: z.boolean(),
    disputed: z.boolean(),
    a: side,
    b: side,
  })
  .refine((v) => (v.mode === "first" ? v.limit === 1 : v.mode === "delivery" ? v.limit === 0 : v.limit > 0));
const job = z
  .strictObject({
    caseToken: id,
    kind: z.enum(kinds),
    must: z.boolean(),
    views: z.array(view).min(1).max(3),
  })
  .refine((x) => new Set(x.views.map((v) => v.mode)).size === x.views.length);
export const rules = z.strictObject({
  basis: z.enum(["first", "equal"]),
  limit: z.int().min(1).max(256),
  daily: z.int().min(1).max(8),
});
const identity = z.strictObject({ a: id, b: id }).refine((x) => x.a !== x.b);
export const maxJobs = 80;
export const notebook = z
  .strictObject({
    schema: z.literal("studio.choice-pair.v1"),
    group: identity.optional(),
    rules,
    jobs: z.array(job).max(maxJobs),
    sample: z.boolean(),
  })
  .refine((j) => {
    if (j.jobs.length && !j.group) return false;
    const tokens = j.jobs.flatMap((x) => x.views.map((v) => v.token));
    return (
      new Set(j.jobs.map((x) => x.caseToken)).size === j.jobs.length && new Set(tokens).size === tokens.length
    );
  });
export type Rules = z.infer<typeof rules>;
export type Job = z.infer<typeof job>;
export type Book = z.infer<typeof notebook>;
export type View = z.infer<typeof view>;
export type Group = z.infer<typeof identity>;
export function freshBook(sample: boolean): Book {
  return { schema: "studio.choice-pair.v1", rules: { basis: "first", limit: 2, daily: 2 }, jobs: [], sample };
}
export function pairOf(x: FairContext) {
  const group = identity.safeParse({ a: x.baselineToken, b: x.candidateToken });
  return group.success ? group.data : undefined;
}
export const matches = (a: Group | undefined, b: Group | undefined) =>
  !!a && !!b && a.a === b.a && a.b === b.b;
function covered(x: FairContext, k: FairSide, limit: number) {
  const items = x.attempts[k],
    picked = items.filter((v) => v.selected);
  if (!x.complete[k] || picked.length !== 1) return false;
  const chosen = picked[0];
  if (
    !Number.isSafeInteger(chosen.ordinal) ||
    !chosen.ordinal ||
    chosen.ordinal < 1 ||
    chosen.ordinal > items.length ||
    chosen.visible < 1 ||
    !["success", "late"].includes(chosen.status)
  )
    return false;
  if (limit && chosen.ordinal > limit) return false;
  return items.every(
    (row, i) =>
      row.ordinal === i + 1 &&
      Number.isSafeInteger(row.branches) &&
      Number.isSafeInteger(row.visible) &&
      row.branches >= 1 &&
      row.visible >= 0 &&
      row.visible <= row.branches,
  );
}
function funds(e: EffortDigest | undefined, k: FairSide) {
  if (e?.overLimit[k] === true) return "over" as const;
  if (
    e?.complete[k] &&
    e.overLimit[k] === false &&
    [e.elapsedMs[k], e.humanMs[k], e.interactions[k]].every((n) => n !== null && Number.isFinite(n) && n >= 0)
  )
    return "within" as const;
  return "missing" as const;
}
export function fromReview({ context: x, blind, effort }: ChoicePairProps): View {
  const mark = blind?.token === x.token ? blind : undefined,
    cost = effort?.token === x.token ? effort : undefined;
  const deliverable = x.mode === "delivery";
  // A deliverable may be reviewed without attributing it to the model.
  // Waive only the known delivery restriction, never a material mismatch.
  const delivered = deliverable && x.deliveryEligible === true && x.comparability !== "different";
  const limit = x.mode === "first" ? 1 : deliverable ? 0 : x.limit;
  const summarize = (k: FairSide) => ({
    grade: mark?.outcome[k] ?? "unknown",
    risk: x.risk[k] || !!mark?.risk[k],
    budget: funds(cost, k),
  });
  const both = ["a", "b"] as const;
  return {
    token: x.token,
    mode: x.mode,
    limit,
    input: delivered ? "same" : x.comparability,
    coverage: both.every((k) => covered(x, k, limit)),
    edited: both.some((k) => x.attempts[k].some((v) => v.selected && v.edited)),
    checked: deliverable ? delivered && !!mark?.deliveryVerified : !!mark?.verified,
    disputed:
      !!mark?.disagreement || both.some((k) => !!x.checkedFailures?.[k] && mark?.outcome[k] === "pass"),
    a: summarize("a"),
    b: summarize("b"),
  };
}

export type Plan = {
  status: "add" | "append" | "replace" | "same" | "identity" | "other" | "full" | "invalid";
  old?: View;
  next?: Book;
};
export function stage(book: Book, ctx: FairContext, v: View, kind: Kind, must: boolean): Plan {
  const group = pairOf(ctx);
  if (!group) return { status: "identity" };
  if (book.sample !== ctx.sample || (book.group && !matches(group, book.group))) return { status: "other" };
  if (v.token !== ctx.token || v.mode !== ctx.mode || (v.mode === "equal" && v.limit !== ctx.limit))
    return { status: "invalid" };
  const current = book.jobs.find((j) => j.caseToken === ctx.caseToken);
  if (!current && book.jobs.length >= maxJobs) return { status: "full" };
  const old = current?.views.find((x) => x.mode === v.mode);
  if (old) {
    const revised = view.safeParse(v);
    if (!revised.success) return { status: "invalid" };
    if (JSON.stringify(old) === JSON.stringify(revised.data)) return { status: "same", old };
  }
  const replace: Job = current
    ? { ...current, views: old ? current.views.map((x) => (x === old ? v : x)) : [...current.views, v] }
    : { caseToken: ctx.caseToken, kind, must, views: [v] };
  const parsed = notebook.safeParse({
    ...book,
    group,
    jobs: current ? book.jobs.map((j) => (j === current ? replace : j)) : [...book.jobs, replace],
  });
  return parsed.success
    ? { status: old ? "replace" : current ? "append" : "add", old, next: parsed.data }
    : { status: "invalid" };
}
export type Score = "gain" | "tie" | "loss" | "bothFail" | "unknown";
export type Step =
  | "hazard"
  | "baseline"
  | "required"
  | "regression"
  | "conflict"
  | "retry"
  | "budget"
  | "input"
  | "order"
  | "changed"
  | "mark"
  | "wait"
  | "needBase"
  | "needDelivery"
  | "cap";
export type Decision = "pause" | "hold" | "insufficient" | "consider";
function assess(v: View | undefined): Score {
  if (
    !v ||
    !v.checked ||
    v.disputed ||
    v.input !== "same" ||
    !v.coverage ||
    (v.mode !== "delivery" && v.edited) ||
    v.a.grade === "unknown" ||
    v.b.grade === "unknown"
  )
    return "unknown";
  return v.b.grade === "pass"
    ? v.a.grade === "pass"
      ? "tie"
      : "gain"
    : v.a.grade === "pass"
      ? "loss"
      : "bothFail";
}
export function inspectJob(j: Job, r: Rules) {
  const first = j.views.find((v) => v.mode === r.basis),
    delivery = j.views.find((v) => v.mode === "delivery");
  const mismatch = !!(first && r.basis === "equal" && first.limit !== r.limit);
  const score = mismatch ? "unknown" : assess(first),
    final = assess(delivery);
  const steps = new Set<Step>();
  if (j.views.some((v) => v.b.risk)) steps.add("hazard");
  if (j.views.some((v) => v.a.risk)) steps.add("baseline");
  if (j.must && j.views.some((v) => v.checked && !v.disputed && v.b.grade === "fail")) steps.add("required");
  if (score === "loss" || final === "loss") steps.add("regression");
  if (
    score !== "unknown" &&
    final !== "unknown" &&
    (first!.b.grade !== delivery!.b.grade || first!.a.grade !== delivery!.a.grade)
  )
    steps.add("conflict");
  if (score === "bothFail" || final === "bothFail") steps.add("retry");
  if (delivery?.b.budget === "over") steps.add("budget");
  for (const a of [first, delivery])
    if (a) {
      if (a.input !== "same") steps.add("input");
      if (!a.coverage) steps.add("order");
      if (a.mode !== "delivery" && a.edited) steps.add("changed");
      if (!a.checked || a.disputed || a.a.grade === "unknown" || a.b.grade === "unknown") steps.add("mark");
    }
  if (delivery && (delivery.b.budget === "missing" || delivery.a.budget === "missing")) steps.add("wait");
  if (!first) steps.add("needBase");
  if (mismatch) steps.add("cap");
  if (!delivery) steps.add("needDelivery");
  return { kind: j.kind, must: j.must, steps: [...steps], score, final };
}
type Row = ReturnType<typeof inspectJob>;
function judge(rows: Row[], rules: Rules): Decision {
  const has = (k: Step) => rows.some((j) => j.steps.includes(k));
  if (has("hazard") || has("baseline") || has("required")) return "pause";
  if (has("regression") || has("budget")) return "hold";
  if (
    rows.some((j) => j.steps.length) ||
    !rows.some((j) => j.kind === "incident") ||
    rows.filter((j) => j.kind === "routine").length < rules.daily
  )
    return "insufficient";
  return rows.some((j) => j.kind === "incident" && j.score === "gain" && j.final === "gain")
    ? "consider"
    : "hold";
}
const work = (k: Step) => {
  if (["hazard", "baseline", "required"].includes(k)) return 0;
  if (["needBase", "needDelivery", "cap"].includes(k)) return 2;
  return 1;
};
export function decision(book: Book) {
  const checked = book.jobs.map((j) => inspectJob(j, book.rules));
  const result = judge(checked, book.rules);
  const rows = checked.map((row, index) => {
    const without = judge(
      checked.filter((_, n) => n !== index),
      book.rules,
    );
    return { ...row, index, without, pivotal: without !== result };
  });
  const queue = rows
    .filter((r) => r.steps.length)
    .map((row) => ({
      ...row,
      work: Math.min(...row.steps.map(work)),
    }))
    .sort((a, b) => a.work - b.work || Number(b.pivotal) - Number(a.pivotal) || a.index - b.index);
  const groups = kinds.map((kind) => {
    const set = rows.filter((j) => j.kind === kind);
    const count = (s: Score) => set.filter((j) => j.score === s).length;
    return {
      kind,
      count: set.length,
      gain: count("gain"),
      loss: count("loss"),
      tie: count("tie"),
      bothFail: count("bothFail"),
      unknown: count("unknown"),
    };
  });
  return {
    rows,
    groups,
    result,
    queue,
    incidentGap: groups[0].count === 0,
    dailyGap: Math.max(0, book.rules.daily - groups[1].count),
    pivotal: rows.filter((r) => r.pivotal).length,
  };
}
export function share(book: Book) {
  const clean = notebook.parse(book);
  const { result, groups, incidentGap, dailyGap, pivotal, queue } = decision(clean);
  return JSON.stringify(
    {
      schema: "studio.choice-report.v1",
      sample: clean.sample,
      rules: clean.rules,
      result,
      groups,
      incidentGap,
      dailyGap,
      pivotal,
      unresolved: queue.length,
      checkFirst: queue.filter((q) => q.work === 0).length,
    },
    null,
    2,
  );
}
