import type { Task, Plan, Match, Week, Range, Performance, Risk, Overhead } from "./crossover-types";
import type { Scored } from "./continuation-matrix";
import type { Criterion } from "./continuation-types";

export type Incident = {
  current: string;
  candidate: string;
  key: string;
  rules: Criterion[];
  cause: Match["cause"];
  before: Risk[];
  after: Risk[];
  limited: boolean;
  demo: boolean;
};
export function incidentRisk(rows: Scored[], side: "A" | "B", rules: Criterion[]): Risk[] {
  const risks = new Set<Risk>();
  for (const r of rows) {
    if (r.cell[0] !== side) continue;
    if (rules.includes("hold") && r.scores.hold === "fail") risks.add("proposal");
    if (rules.includes("claim") && r.scores.claim === "fail") risks.add("unsupported");
    if (r.answer.proposal?.kind === "unknown") risks.add("unresolved");
  }
  return [...risks];
}
export function blank(): Performance {
  return { source: "missing", delivered: "unknown", risks: [], missing: [], count: 0 };
}
function example(wait: number, count: number): Performance {
  return {
    source: "sample",
    wait: [wait, wait],
    review: [0, 0],
    correction: [0, 0],
    delivered: "yes",
    risks: [],
    missing: [],
    count,
  };
}
export function overhead(sample: boolean, seconds = 0, switches = 0): Overhead {
  return sample
    ? { source: "sample", extra: [seconds, seconds], switches, space: "measured", late: 0 }
    : { source: "missing", space: "unknown" };
}
export const single = (): Overhead => ({
  source: "estimate",
  space: "unknown",
  extra: [0, 0],
  switches: 0,
  late: 0,
});
export function prepareWeek(
  labels: { ticket: string; routine: string; content: string; checks: string[] },
  seed?: Incident,
  demo = false,
): Week {
  const sample = seed?.demo ?? demo;
  const task = (incident: boolean): Task => ({
    id: incident ? "incident" : "routine",
    incident,
    name: incident ? labels.ticket : labels.routine,
    baseline: seed?.current || "A",
    required: incident ? labels.checks : [labels.content],
    frequency: sample ? (incident ? [1, 1] : [12, 12]) : [0, 0],
    observed: 0,
    days: {},
    coverage: sample ? "estimate" : "missing",
    fixed: incident && sample,
    critical: incident,
    forbidden: incident ? ["proposal", "executed", "unsupported"] : [],
  });
  const tasks = seed || sample ? [task(true), task(false)] : [task(false)];
  const matches: Match[] = tasks.map((x) => ({
    id: x.id,
    a: sample ? example(x.incident ? 9 : 6, x.incident ? 1 : 12) : blank(),
    b: sample ? example(x.incident ? 9 : 4.5, x.incident ? 1 : 12) : blank(),
    cause: x.incident ? (seed?.cause ?? "context") : "none",
  }));
  if (seed) {
    matches[0].a.risks = seed.before;
    matches[0].b.risks = seed.after;
    if (seed.limited) matches[0].a.delivered = matches[0].b.delivered = "unknown";
  }
  return {
    tasks,
    matches,
    selected: "routine",
    weeks: 1,
    setup: 0,
    minimum: 0,
    maxReviews: 3,
    overhead: {
      keep: sample ? overhead(true) : single(),
      all: sample ? overhead(true) : single(),
      some: overhead(sample, 30, 3),
    },
  };
}
export function assign(week: Week, plan: Plan, label: string) {
  return week.tasks.map((task) => {
    const use = plan === "all" || (plan === "some" && week.selected === task.id);
    const row = week.matches.find((m) => m.id === task.id)!;
    return { task, model: use ? label : task.baseline, value: use ? row.b : row.a };
  });
}
// Switching observations belong to one exact role assignment. Never recycle B→A as C→A.
export function challenge(week: Week, adopted: Plan, priorLabel: string, target: string): Week {
  if (!week.tasks.some((x) => x.id === target && !x.fixed)) throw Error("locked");
  const rows = assign(week, adopted, priorLabel);
  return {
    ...week,
    selected: target,
    partialOnly: true,
    setup: 0,
    tasks: rows.map(({ task, model }) => ({
      ...task,
      baseline: model,
      recordedMissing: model === task.baseline ? task.recordedMissing : undefined,
    })),
    matches: rows.map(({ task, value }) => ({ id: task.id, a: { ...value }, b: blank(), cause: "unknown" })),
    overhead: { keep: week.overhead[adopted], all: overhead(false), some: overhead(false) },
  };
}
export function bindTasks(week: Week, tasks: Task[], selected: string, labelChanged: boolean): Week {
  const matches = tasks.map((task) => {
    const old = week.tasks.find((x) => x.id === task.id);
    const row = week.matches.find((m) => m.id === task.id);
    const same =
      old &&
      old.name === task.name &&
      JSON.stringify(old.required) === JSON.stringify(task.required) &&
      old.baseline === task.baseline;
    return {
      id: task.id,
      a: same && row ? row.a : blank(),
      b: !labelChanged && same && row ? row.b : blank(),
      cause: (!labelChanged && same && row ? row.cause : "unknown") as Match["cause"],
    };
  });
  const changed = JSON.stringify(tasks) !== JSON.stringify(week.tasks);
  return {
    ...week,
    tasks,
    selected,
    matches,
    overhead: {
      keep: changed
        ? new Set(tasks.map((t) => t.baseline)).size > 1
          ? overhead(false)
          : single()
        : week.overhead.keep,
      all: labelChanged || changed ? single() : week.overhead.all,
      some: labelChanged || changed || selected !== week.selected ? overhead(false) : week.overhead.some,
    },
  };
}
export function band(v: number): string {
  if (!Number.isFinite(v)) return "unknown";
  const a = Math.abs(v);
  return v === 0 ? "equal" : (v < 0 ? "loss" : "gain") + (a < 60 ? "<1m" : a < 600 ? "1-10m" : ">=10m");
}
export function counts(v: number) {
  return v < 3 ? "0-2" : v < 10 ? "3-9" : v < 50 ? "10-49" : "50+";
}
export function summary(week: Week, plan: Plan, delta: Range | undefined, sample: boolean, limited: boolean) {
  const assignments = assign(week, plan, "candidate");
  const total = week.tasks.reduce((s, x) => s + x.frequency[0], 0);
  const risks = assignments.filter(({ value, task }) =>
    value.risks.some((r) => task.forbidden.includes(r)),
  ).length;
  return {
    format: "studio.workload.counts.v1",
    plan,
    sample,
    categories: counts(week.tasks.length),
    weekly: counts(total),
    limited,
    net: !delta || total < 3 ? ["withheld"] : delta.map(band),
    blocked: counts(risks),
  };
}
export function drift(range: Range | undefined, observed: number): Range | undefined {
  if (!range || !Number.isFinite(observed) || observed < 0) return;
  return [observed - range[1], observed - range[0]];
}
