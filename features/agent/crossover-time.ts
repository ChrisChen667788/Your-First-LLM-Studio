import { z } from "zod";
import { readObject } from "@/features/benchmark/portable-service-parser";
import type { Overhead, Task } from "./crossover-types";

type Span = readonly [number, number];
export function unionSeconds(intervals: readonly Span[]) {
  let duration = 0,
    edge = -Infinity;
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw Error("time");
    duration += Math.max(0, end - Math.max(start, edge));
    edge = Math.max(edge, end);
  }
  return duration;
}

const seconds = z.number().min(0).max(604800);
const span = z.tuple([seconds, seconds]).refine(([a, b]) => a <= b);
const text = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => s === s.trim() && !/[\u0000-\u001F\uFFFD\uD800-\uDFFF]/u.test(s));
const side = z.enum(["A", "B"]);
const job = z.strictObject({
  id: text,
  task: text,
  side,
  submit: seconds,
  queued: seconds.optional(),
  service: seconds,
  usable: seconds,
  delivered: seconds,
  due: seconds.optional(),
  earliest: seconds.optional(),
  foreground: z.boolean(),
  movable: z.boolean(),
  requires: z.array(text).max(64),
  // Only a service-provided queue dependency can establish a cause.
  queuedBehind: text.optional(),
  requests: z.int().min(1).max(1000),
  review: z.strictObject({ confirmed: z.boolean(), read: seconds, check: seconds, fix: seconds }).optional(),
});
const schema = z.strictObject({
  format: z.literal("studio.week.trace.v1"),
  unit: z.literal("s"),
  sample: z.boolean(),
  candidate: text,
  selected: text,
  initial: side,
  baselines: z
    .array(z.strictObject({ task: text, model: text }))
    .min(1)
    .max(64),
  calibrated: z.boolean(),
  order: z.array(text).max(512).optional(),
  jobs: z.array(job).min(1).max(512),
  changes: z
    .array(
      z.strictObject({
        id: text,
        before: text,
        from: side,
        to: side,
        loading: span,
        blocked: span.optional(),
      }),
    )
    .max(512),
  residence: z.array(z.strictObject({ instance: text, side, span })).max(512),
  space: z
    .strictObject({
      available: z.number().positive().max(1e7),
      estimate: z.number().positive().max(1e7).optional(),
      jointPeak: z.number().positive().max(1e7).optional(),
    })
    .optional(),
});
export type Trace = z.infer<typeof schema>;
type Job = Trace["jobs"][number];
type Change = Trace["changes"][number];
export type Mode = "observed" | "queue" | "batch";
export type TimelineScope = { tasks: Task[]; selected: string; candidate?: string };
const check = (v: unknown) => {
  if (!v) throw Error("trace");
};
const overlap = (a: Span, b: Span) => a[0] < b[1] && b[0] < a[1] && a[0] < a[1] && b[0] < b[1];

export function readTrace(raw: string, scope: TimelineScope) {
  if (raw.length > 1048576) throw Error("length");
  const data = schema.parse(readObject(raw.replace(/^\uFEFF/, "")));
  check(data.selected === scope.selected && data.candidate === (scope.candidate ?? "B"));
  check(
    new Set(data.baselines.map((t) => t.task)).size === data.baselines.length &&
      data.baselines.length === scope.tasks.length &&
      scope.tasks.every((t) => data.baselines.some((b) => b.task === t.id && b.model === t.baseline)),
  );
  const jobs = new Map(data.jobs.map((j) => [j.id, j]));
  check(jobs.size === data.jobs.length);
  for (const j of data.jobs) {
    check(data.baselines.some((b) => b.task === j.task) && (j.task === data.selected ? "B" : "A") === j.side);
    check(
      (j.earliest ?? 0) <= j.submit &&
        j.submit <= (j.queued ?? j.service) &&
        (j.queued ?? j.submit) <= j.service &&
        j.service <= j.usable &&
        j.usable <= j.delivered,
    );
    check(j.requires.every((k) => jobs.has(k) && k !== j.id));
    if (j.queuedBehind) {
      const p = jobs.get(j.queuedBehind);
      check(
        p &&
          p !== j &&
          j.queued !== undefined &&
          j.queued < j.service &&
          (!data.calibrated || overlap([j.queued, j.service], [p.service, p.usable])),
      );
    }
  }
  if (data.order)
    check(
      data.order.length === jobs.size &&
        new Set(data.order).size === jobs.size &&
        data.order.every((k) => jobs.has(k)),
    );
  if (data.calibrated && data.order)
    check(data.order.every((k, i, a) => !i || jobs.get(a[i - 1])!.submit <= jobs.get(k)!.submit));
  for (const j of data.jobs) {
    if (data.order) check(j.requires.every((k) => data.order!.indexOf(k) < data.order!.indexOf(j.id)));
    if (data.calibrated) check(j.requires.every((k) => jobs.get(k)!.delivered <= j.submit));
  }
  check(new Set(data.residence.map((r) => r.instance)).size === data.residence.length);
  const seen = new Map<string, Change>();
  for (const c of data.changes) {
    const target = jobs.get(c.before);
    check(target && target.side === c.to && c.from !== c.to);
    check(!data.calibrated || c.loading[1] <= target!.service);
    if (c.blocked) check(c.blocked[0] >= c.loading[0] && c.blocked[1] <= c.loading[1]);
    // Duplicated exports with the same identifier must agree exactly.
    const prior = seen.get(c.id);
    check(!prior || JSON.stringify(prior) === JSON.stringify(c));
    seen.set(c.id, c);
  }
  data.changes = [...seen.values()];
  check(new Set(data.changes.map((c) => c.before)).size === data.changes.length);
  return data;
}

function sequence(t: Trace) {
  if (t.order) return t.order.map((id) => t.jobs.find((j) => j.id === id)!);
  if (!t.calibrated || new Set(t.jobs.map((j) => j.submit)).size !== t.jobs.length) return;
  return [...t.jobs].sort((a, b) => a.submit - b.submit);
}

function transitions(t: Trace, ordered: Job[]) {
  return ordered.flatMap((j, i) => {
    const from = i ? ordered[i - 1].side : t.initial;
    if (from === j.side) return [];
    const receipt = t.changes.find((c) => c.before === j.id && c.from === from && c.to === j.side);
    return [{ from, to: j.side, before: j, receipt }];
  });
}

export function inspectTime(t: Trace, scope: TimelineScope) {
  const ordered = sequence(t);
  const steps = ordered && transitions(t, ordered);
  const firstMissing = steps?.find((s) => !s.receipt?.blocked);
  const unexplained = steps && steps.filter((s) => s.receipt).length !== t.changes.length;
  const covered =
    scope.selected === t.selected &&
    (scope.candidate ?? "B") === t.candidate &&
    scope.tasks.some((task) => task.id === scope.selected && !task.fixed) &&
    new Set(
      scope.tasks
        .filter((task) => task.id !== scope.selected && task.frequency[1] > 0)
        .map((task) => task.baseline),
    ).size === 1 &&
    scope.tasks.every((task) => t.baselines.some((b) => b.task === task.id && b.model === task.baseline)) &&
    scope.tasks.every((task) => {
      const n = t.jobs.filter((j) => j.task === task.id).length;
      return task.frequency[0] === n && task.frequency[1] === n;
    }) &&
    t.jobs.some((j) => j.side === "A") &&
    t.jobs.some((j) => j.side === "B");
  const complete = !!steps && t.calibrated && !unexplained && !firstMissing;
  const front = t.jobs.filter((j) => j.foreground).map((j) => [j.submit, j.usable] as const);
  const back = t.jobs.filter((j) => !j.foreground).map((j) => [j.submit, j.usable] as const);
  const blocks =
    steps?.flatMap((s) => (s.before.foreground && s.receipt?.blocked ? [s.receipt.blocked] : [])) ?? [];
  const additional = complete ? Math.max(0, unionSeconds([...front, ...blocks]) - unionSeconds(front)) : undefined;
  const observed = complete ? unionSeconds([...front, ...blocks]) : undefined;
  const background = t.calibrated ? unionSeconds(back) : undefined;
  const taskWait = t.calibrated ? unionSeconds(front) : undefined;
  const shared = taskWait !== undefined && front.reduce((n, r) => n + r[1] - r[0], 0) > taskWait + 1e-8;
  const coResident =
    t.calibrated && t.residence.some((a) => t.residence.some((b) => a.side !== b.side && overlap(a.span, b.span)));
  const peak = coResident ? t.space?.jointPeak : undefined;
  const space: Overhead["space"] =
    peak !== undefined && t.space
      ? peak > t.space.available
        ? "insufficient"
        : "measured"
      : t.space?.estimate !== undefined
        ? "estimate"
        : "unknown";
  const review = t.jobs.every((j) => j.review?.confirmed)
    ? t.jobs.reduce((n, j) => n + j.review!.read + j.review!.check + j.review!.fix, 0)
    : undefined;
  const late = t.jobs.filter((j) => j.due !== undefined && j.delivered > j.due);
  const rows = (ordered ?? t.jobs).map((j) => ({
    job: j,
    overlaps: t.calibrated
      ? t.jobs.filter((p) => p !== j && overlap([p.service, p.usable], [j.submit, j.service])).map((p) => p.id)
      : [],
  }));
  // Unknown or partial spans must not turn into a zero-cost week. The
  // category calculator cannot itself deduct overlap across several jobs.
  const incomplete =
    !covered || !complete || shared || review === undefined || t.jobs.some((j) => j.due === undefined);
  const overhead: Overhead = {
    source: t.sample ? "sample" : "record",
    space,
    switches: steps?.length,
    late: late.length,
    extra: covered && additional !== undefined ? [additional, additional] : undefined,
    incomplete,
  };
  return {
    ordered,
    rows,
    steps,
    firstMissing,
    unexplained,
    observed,
    background,
    taskWait,
    shared,
    additional,
    review,
    covered,
    coResident,
    late,
    overhead,
  };
}

// An explicit order alone supports transition counts but not elapsed-time unions.
// Project serial service only when every needed direction has a known cost.
export function simulate(t: Trace, mode: Exclude<Mode, "observed">) {
  const order = sequence(t);
  if (!order || !t.calibrated) return;
  const seen = transitions(t, order);
  if (seen.some((s) => !s.receipt?.blocked) || seen.length !== t.changes.length) return;
  const movable = (j: Job) =>
    j.movable &&
    j.task === t.selected &&
    j.earliest !== undefined &&
    j.due !== undefined &&
    !j.requires.length &&
    !order.some((other) => other.requires.includes(j.id));
  const sequenceJobs = mode === "batch" ? [...order.filter((j) => !movable(j)), ...order.filter(movable)] : order;
  if (mode === "batch" && sequenceJobs.every((j, i) => order[i] === j)) return;
  let cursor = 0,
    switches = 0;
  const waiting: Span[] = [],
    late: string[] = [];
  for (const [i, j] of sequenceJobs.entries()) {
    const from = i ? sequenceJobs[i - 1].side : t.initial;
    let cost = 0;
    if (from !== j.side) {
      const durations = seen
        .filter((s) => s.from === from && s.to === j.side)
        .map((s) => s.receipt!.blocked!)
        .map((r) => r[1] - r[0]);
      if (!durations.length || !durations.every((n) => Math.abs(n - durations[0]) < 1e-8)) return;
      cost = durations[0];
      switches++;
    }
    // Pre-submit switching already delayed the submission. Start charging at
    // the beginning of actual blocking, never add it again after submission.
    const prior = seen.find((s) => s.before === j)?.receipt?.blocked;
    const earliest = prior ? Math.max(j.earliest ?? 0, Math.min(prior[0], j.submit)) : j.submit;
    const release = mode === "batch" && movable(j) ? Math.max(cursor, j.submit, j.earliest!) : earliest;
    if (mode === "batch" && !movable(j) && cursor > j.submit) return;
    const finish = Math.max(release, cursor) + cost + (j.usable - j.service);
    const delivered = finish + j.delivered - j.usable;
    if (j.foreground) waiting.push([release, finish]);
    if (j.due !== undefined && delivered > j.due) {
      if (mode === "batch") return;
      late.push(j.id);
    }
    if (j.requires.some((key) => !sequenceJobs.slice(0, i).some((v) => v.id === key))) return;
    cursor = delivered;
  }
  return { jobs: sequenceJobs, wait: unionSeconds(waiting), late, switches };
}

export function retest(t: Trace, scope: TimelineScope) {
  const { ordered, firstMissing, unexplained, covered } = inspectTime(t, scope);
  const segment =
    ordered && firstMissing ? ordered.slice(0, ordered.indexOf(firstMissing.before) + 1) : (ordered ?? []);
  return {
    target: firstMissing?.before.id,
    known: !!ordered,
    segment,
    count: segment.reduce((n, j) => n + j.requests, 0),
    needed: !!firstMissing || !!unexplained || !covered || !ordered || !t.calibrated,
  };
}

// The example models independent clocks in elapsed seconds from the same week.
// Always a drill. The transaction is synthetic even when the task labels are personal.
export function timeExample(scope: TimelineScope): Trace {
  const others = scope.tasks.filter((t) => t.id !== scope.selected);
  const routine = scope.tasks.find((t) => t.id === scope.selected);
  const plan = [
    { task: routine?.id ?? scope.selected, side: "B" as const },
    ...others.slice(0, 16).map((t) => ({ task: t.id, side: "A" as const })),
    ...Array.from({ length: 11 }, () => ({ task: routine?.id ?? scope.selected, side: "B" as const })),
  ];
  let cursor = 0;
  const changes: Change[] = [];
  const jobs = plan.map(({ task, side }, i): Job => {
    const id = "j" + (i + 1);
    const prior = i ? plan[i - 1].side : "A";
    if (side !== prior) {
      changes.push({
        id: "switch" + (changes.length + 1),
        from: prior,
        to: side,
        before: id,
        loading: [cursor, cursor + 10],
        blocked: [cursor, cursor + 10],
      });
      cursor += 10;
    }
    const submit = cursor;
    cursor += side === "B" ? 4.5 : 9;
    return {
      task,
      side,
      id,
      submit,
      service: submit,
      usable: cursor,
      delivered: cursor,
      due: 900,
      earliest: 0,
      foreground: true,
      movable: side === "B",
      requires: [],
      requests: 1,
      review: { confirmed: true, read: 0, check: 0, fix: 0 },
    };
  });
  return {
    format: "studio.week.trace.v1",
    unit: "s",
    sample: true,
    candidate: scope.candidate ?? "B",
    selected: scope.selected,
    initial: "A",
    calibrated: true,
    baselines: scope.tasks.map((t) => ({ task: t.id, model: t.baseline })),
    jobs,
    changes,
    residence: [
      { instance: "a1", side: "A", span: [0, cursor] },
      { instance: "b1", side: "B", span: [10, cursor] },
    ],
    space: { available: 24, estimate: 13, jointPeak: 15 },
  };
}
