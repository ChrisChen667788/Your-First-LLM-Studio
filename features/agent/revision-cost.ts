import { z } from "zod";
import { unionSeconds } from "./crossover-time";
import { accounts, jobCost } from "./workload-accounts";
import type { Entry } from "./workload-records";
import type { Category } from "./workload-types";

export const operations = [
  "select",
  "input",
  "check",
  "revise",
  "submit",
  "reselect",
  "inspect",
  "fill",
  "undo",
] as const;
export type CostEvent = { type: (typeof operations)[number]; at: number };
export const modes = ["manual", "assisted"] as const;
export type Mode = (typeof modes)[number];
export const answers = ["same", "changed", "added", "removed", "uncertain"] as const;
export type Mark = (typeof answers)[number] | "";
export type Delta = { id: string; kind: Exclude<Mark, "">; safe: boolean; before?: string; after?: string };
export type Coverage = Record<string, { versions: number; checked: number; total: number }>;
const count = z.int().min(0).max(100000);
const stamp = z.int().min(0).max(8640000000000000);
const span = z.tuple([stamp, stamp]).refine(([a, b]) => a < b && b - a <= 86400000);
type Span = z.infer<typeof span>;
const result = z
  .strictObject({
    missed: count,
    wrong: count,
    open: count,
    sameFiles: z.boolean(),
    counts: z.record(z.enum(operations), count),
    active: z
      .array(span)
      .min(1)
      .max(64)
      .refine((xs) => xs.every(([a, b], i) => (!i || a >= xs[i - 1][1]) && b - xs[0][0] <= 86400000))
      .optional(),
  })
  .refine((x) => x.counts.submit > 0);
export type Observation = z.infer<typeof result>;
const costPair = z
  .strictObject({
    draft: z.uuid().optional(),
    range: z
      .strictObject({ versions: z.int().min(0).max(40), scope: z.enum(["missing", "partial", "complete"]) })
      .optional(),
    first: z.enum(modes),
    fields: z.int().min(1).max(64),
    practiceControlled: z.boolean(),
    manual: result.optional(),
    assisted: result.optional(),
    // Choose the real registration, not both halves of a controlled experiment.
    actual: z.enum(modes).optional(),
  })
  .refine(
    (p) =>
      !!p[p.first] &&
      (!p.actual || !!p[p.actual]?.active) &&
      modes.every((k) => {
        const r = p[k];
        return !r || r.missed + r.wrong + r.open <= p.fields;
      }),
  );
const correction = z.strictObject({
  draft: z.uuid().optional(),
  requirements: z.enum(["same", "different", "unknown"]),
  materials: z.enum(["same", "extra", "unknown"]),
  original: count,
  candidate: count,
});
export const costSchema = z.strictObject({ pair: costPair.optional(), correction: correction.optional() });
export type CostState = z.infer<typeof costSchema>;
export type Pair = z.infer<typeof costPair>;
export type Correction = z.infer<typeof correction>;

// Running timers, event offsets and answers live only in the component. A hidden
// tab or an unknown end produces no billable interval for the whole attempt.
export type Clock = {
  begin: number;
  start?: number;
  offset: number;
  spans: Span[];
  unknown: boolean;
  counts: Observation["counts"];
};
export function startClock(now: number, offset: number): Clock {
  return {
    begin: now,
    start: now,
    offset,
    spans: [],
    unknown: false,
    counts: {
      select: 0,
      input: 0,
      check: 0,
      revise: 0,
      submit: 0,
      reselect: 0,
      inspect: 0,
      fill: 0,
      undo: 0,
    },
  };
}
export function resumeClock(clock: Clock, now: number, offset: number): Clock {
  if (clock.start !== undefined) return clock;
  return {
    ...clock,
    start: now,
    offset,
    unknown: clock.unknown || now < (clock.spans.at(-1)?.[1] ?? clock.begin),
  };
}
export function pauseClock(clock: Clock, events: CostEvent[], now: number, interrupted = false): Clock {
  const from = clock.start;
  if (from === undefined) return clock;
  const unknown =
    clock.unknown ||
    interrupted ||
    from >= now ||
    events.length < clock.offset ||
    clock.spans.length >= 64 ||
    new Date(now).toDateString() !== new Date(clock.begin).toDateString();
  const counts = { ...clock.counts };
  for (const e of events.slice(clock.offset)) {
    if (e.at >= from && e.at <= now && operations.includes(e.type)) counts[e.type]++;
  }
  return { ...clock, counts, unknown, start: undefined, spans: unknown ? [] : [...clock.spans, [from, now]] };
}
export function register(clock: Clock, op: CostEvent["type"]): Clock {
  if (clock.start === undefined) return clock;
  return { ...clock, counts: { ...clock.counts, [op]: clock.counts[op] + 1 } };
}
export function grade(reference: Mark[], recorded: Mark[]) {
  if (
    !reference.length ||
    reference.length > 64 ||
    reference.some((x) => !x || x === "uncertain") ||
    recorded.length !== reference.length
  )
    throw Error("reference");
  let missed = 0,
    open = 0,
    wrong = 0;
  recorded.forEach((x, i) => {
    if (!x) missed++;
    else if (x === "uncertain") open++;
    else if (x !== reference[i]) wrong++;
  });
  return { missed, open, wrong };
}
export function seconds(o: Observation) {
  return o.active ? unionSeconds(o.active) / 1000 : undefined;
}
export function totalOperations(o: Observation) {
  return operations.reduce((n, key) => n + o.counts[key], 0);
}
export function compareRegistration(p: Pair) {
  const { manual: m, assisted: a } = p;
  if (!m || !a) return { limit: "incomplete" } as const;
  if (!m.sameFiles || !a.sameFiles) return { limit: "files" } as const;
  if (m.missed !== a.missed || m.wrong !== a.wrong || m.open !== a.open || a.open || a.wrong || a.missed)
    return { limit: "accuracy" } as const;
  if (!p.practiceControlled) return { limit: "practice" } as const;
  const left = seconds(m),
    right = seconds(a);
  if (left === undefined || right === undefined) return { limit: "time" } as const;
  const [earlier, later] = p.first === "manual" ? [m, a] : [a, m];
  if (earlier.active!.at(-1)![1] > later.active![0][0]) return { limit: "time" } as const;
  return {
    actions: totalOperations(m) - totalOperations(a),
    seconds: (Math.round(left * 1000) - Math.round(right * 1000)) / 1000,
  };
}
export function correctionEffect(v: Correction) {
  if (v.requirements !== "same" || v.materials === "unknown") return { type: "unknown" } as const;
  return { type: v.materials, fewer: v.original - v.candidate };
}

type Group = {
  task: string;
  versions: number;
  scope: "missing" | "partial" | "complete";
  count: number;
  pairs: number;
  faster: number;
};
export function rangeFor(cov?: Coverage[string]): Pick<Group, "versions" | "scope"> {
  const versions = cov?.versions ?? 0;
  return {
    versions,
    scope: !versions || !cov?.total ? "missing" : cov.checked === cov.total ? "complete" : "partial",
  };
}
export function costWeek(
  jobs: Entry[],
  categories: Category[],
  costs: Record<string, CostState>,
  coverage: Coverage,
) {
  const week = accounts(jobs, categories);
  const groups = new Map<string, Group>();
  const spans: Span[] = [],
    logged: Span[] = [];
  let observed = 0,
    paired = 0,
    subtotal = 0;
  for (const row of week.rows) {
    const { id, task } = row.job;
    const p = costs[id]?.pair;
    const { versions, scope } = p?.range ?? rangeFor(coverage[id]);
    const key = JSON.stringify([task, versions, scope]);
    const g: Group = groups.get(key) ?? { task, versions, scope, count: 0, pairs: 0, faster: 0 };
    g.count++;
    groups.set(key, g);
    if (!p) continue;
    const comparison = compareRegistration(p);
    if (comparison.seconds !== undefined) {
      g.pairs++;
      if (comparison.seconds > 0) g.faster++;
    }
    const real = p.actual && p[p.actual];
    if (!real?.active) continue;
    observed++;
    logged.push(...real.active);
    if (row.net === undefined) continue;
    paired++;
    subtotal += row.net;
    spans.push(...real.active);
  }
  const overhead = paired ? unionSeconds(spans) / 1000 : undefined;
  const full = week.net !== undefined && paired === week.recorded && paired > 0;
  return {
    recorded: week.recorded,
    observed,
    paired,
    groups: Array.from(groups.values()),
    totalOverhead: observed ? unionSeconds(logged) / 1000 : undefined,
    gross: week.net,
    pairedGross: paired ? subtotal : undefined,
    overhead,
    pairedNet: overhead === undefined ? undefined : subtotal - overhead,
    net: full ? week.net! - overhead! : undefined,
  };
}

// A sensitivity check for one disputed correction. Both outcomes leave the
// underlying assignment, work log and any separate confirmed risk unchanged.
export function disputed(job: Entry, category: Category, seconds: number, issueRisk: boolean) {
  const net = jobCost(job).net;
  if (
    job.task !== category.id ||
    job.extra ||
    job.trial ||
    net === undefined ||
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    job.costs.redo === undefined ||
    seconds > job.costs.redo
  )
    return;
  function scenario(delta: number, charged: boolean) {
    const risk = job.risk === true || (charged && issueRisk) ? true : job.risk;
    const verdict: "risk" | "unknown" | "loss" | "gain" = risk
      ? "risk"
      : risk === undefined || category.fixed || delta === 0
        ? "unknown"
        : delta < 0
          ? "loss"
          : "gain";
    return { net: delta, risk, verdict };
  }
  const charged = scenario(net, true),
    excluded = scenario(net + seconds, false);
  return {
    charged,
    excluded,
    sensitive: charged.verdict !== excluded.verdict || charged.risk !== excluded.risk,
  };
}
