import { unionSeconds as union } from "./crossover-time";
import type { FairContext, FairAttempt, FairSide, EffortDigest, BlindDigest } from "./fair-workflow";

export const sides = ["a", "b"] as const;
export const actions = ["check", "clarify", "retry", "pick", "edit"] as const;
export type Action = (typeof actions)[number];
export type Event = { kind: Action; start: string; end: string };
export type Fields = { start?: string; end?: string; delivery?: string };
export type RecordInput = {
  queue: string;
  ready: string;
  corrections: Record<number, Fields>;
  work: Event[];
  confirmed: boolean;
};
export type Limits = { deadline: string; requests: string; interactions: string };
export type Draft = { limits: Limits; a: RecordInput; b: RecordInput };
export const blankInput = (): RecordInput => ({
  queue: "",
  ready: "",
  corrections: {},
  work: [],
  confirmed: false,
});
export const noLimits = (): Limits => ({ deadline: "", requests: "", interactions: "" });
export const startDraft = (): Draft => ({ limits: noLimits(), a: blankInput(), b: blankInput() });
export const maxRows = 256;
const integer = (n: number | undefined): n is number => n !== undefined && Number.isSafeInteger(n) && n >= 0;
const maxTime = 31536000000; // 365 days, relative to this task's origin.
const time = (n: number | undefined): n is number => integer(n) && n <= maxTime;
export function numberField(s: string, seconds = true) {
  if (s === "") return null;
  const good = seconds ? /^(0|[1-9]\d{0,7})(?:\.\d{1,3})?$/ : /^(0|[1-9]\d{0,5})$/;
  if (!good.test(s)) return undefined;
  if (!seconds) return Number(s);
  const [whole, fraction = ""] = s.split(".");
  const value = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  return time(value) ? value : undefined;
}
type Range = readonly [number, number];
export function workSplit(requests: Range[], people: Range[], elapsed: number) {
  const machine = union(requests),
    human = union(people),
    occupied = union([...requests, ...people]);
  const gross = requests.reduce((sum, [a, b]) => sum + b - a, 0);
  return {
    machine,
    human,
    occupied,
    gross,
    duplicate: gross - machine,
    both: machine + human - occupied,
    modelOnly: occupied - human,
    humanOnly: occupied - machine,
    gap: elapsed - occupied,
  };
}
export const isFinished = (x: FairAttempt) =>
  x.visible > 0 && (x.status === "success" || x.status === "late");
export type Problem =
  | "selection"
  | "coverage"
  | "order"
  | "timing"
  | "incomplete"
  | "delivery"
  | "account"
  | "missingAction"
  | "event"
  | "ready"
  | "queue";
export function timeline(ctx: FairContext, side: FairSide, entry: RecordInput) {
  const needs = new Set<Problem>();
  const errors = new Set<string>();
  const jobs = ctx.attempts[side]
    .map((source, i) => {
      const fill = entry.corrections[i];
      function read(key: keyof Fields, value: number | undefined) {
        const n = value === undefined ? numberField(fill?.[key] ?? "") : value;
        if (n === null) return null;
        if (!time(n)) {
          errors.add(i + "-" + key);
          needs.add("timing");
          return null;
        }
        return n;
      }
      const start = read("start", source.startMs),
        end = read("end", source.endMs),
        delivery = source.selected ? read("delivery", source.deliveredMs) : null;
      if (start !== null && end !== null && start > end) {
        needs.add("timing");
        errors.add(i + "-end");
        errors.add(i + "-start");
      }
      if (delivery !== null && delivery < (end ?? start ?? 0)) {
        needs.add("timing");
        errors.add(i + "-delivery");
      }
      return { i, source, start, end, delivery };
    })
    .sort((l, r) => (l.source.ordinal ?? Infinity) - (r.source.ordinal ?? Infinity));
  const picks = jobs.filter((j) => j.source.selected);
  const choice = picks.length === 1 && isFinished(picks[0].source) ? picks[0] : undefined;
  if (!choice) needs.add("selection");
  if (!ctx.complete[side] || !jobs.length) needs.add("coverage");
  let previous = 0;
  for (const [n, j] of jobs.entries()) {
    if (j.source.ordinal !== n + 1) needs.add("order");
    if (j.start !== null) {
      if (j.start < previous) {
        needs.add("order");
        errors.add(j.i + "-start");
      }
      previous = j.start;
    }
  }
  const delivery = choice?.delivery ?? null;
  if (delivery === null) needs.add("delivery");
  const relevant = jobs.filter((j) => delivery === null || j.start === null || j.start <= delivery);
  const after = jobs.length - relevant.length;
  if (relevant.some((j) => j.start === null || j.end === null || j.source.status === "unknown"))
    needs.add("incomplete");
  const q = numberField(entry.queue),
    first = jobs[0]?.start ?? null;
  if (q === undefined || (q !== null && first !== null && q > first)) {
    needs.add("queue");
    errors.add("queue");
  }
  const begin = q ?? first;
  const orderOK = !needs.has("order") && !needs.has("coverage");
  const counted =
    orderOK && delivery !== null && relevant.every((j) => j.start !== null) && !needs.has("timing")
      ? relevant.length
      : null;
  const elapsed =
    orderOK &&
    delivery !== null &&
    begin !== null &&
    first !== null &&
    delivery >= begin &&
    !needs.has("queue") &&
    !needs.has("timing")
      ? delivery - begin
      : null;
  const requests: Range[] = [];
  let tail = 0;
  let earliest = Infinity;
  for (const j of relevant) {
    if (
      j.end === null ||
      j.start === null ||
      begin === null ||
      j.start > j.end ||
      j.start < begin ||
      delivery === null
    )
      continue;
    requests.push([j.start, Math.min(j.end, delivery)]);
    tail += Math.max(0, j.end - delivery);
    if (isFinished(j.source)) earliest = Math.min(earliest, j.end);
  }
  const ready = numberField(entry.ready);
  if (
    ready === undefined ||
    (ready !== null && (earliest > ready || delivery === null || ready > delivery))
  ) {
    needs.add("ready");
    errors.add("ready");
  }
  const people: Range[] = [];
  if (entry.work.length > maxRows) needs.add("event");
  entry.work.forEach((e, index) => {
    const start = numberField(e.start),
      end = numberField(e.end);
    if (
      start == null ||
      end == null ||
      start > end ||
      !actions.includes(e.kind) ||
      begin === null ||
      start < begin ||
      delivery === null ||
      end > delivery
    ) {
      needs.add("event");
      errors.add("event-" + index);
      return;
    }
    people.push([start, end]);
  });
  // A retry can repeat the same earlier clarification in its history.
  const clarifications = relevant.reduce((n, j) => Math.max(n, j.source.clarifications), 0);
  const edited = !!choice?.source.edited;
  if (
    (edited && !entry.work.some((e) => e.kind === "edit")) ||
    entry.work.filter((e) => e.kind === "clarify").length < clarifications
  )
    needs.add("missingAction");
  if (!entry.confirmed) needs.add("account");
  const countedWork =
    entry.confirmed && elapsed !== null && !needs.has("event") && !needs.has("missingAction");
  const human = countedWork ? union(people) : null;
  const interactions = countedWork ? entry.work.filter((e) => e.kind !== "check").length : null;
  const split =
    elapsed !== null && countedWork && !needs.has("incomplete") ? workSplit(requests, people, elapsed) : null;
  const lag =
    ready != null && !needs.has("ready") && delivery !== null && elapsed !== null ? delivery - ready : null;
  const complete = !needs.size && !!split;
  const counts = {
    observed: relevant.length,
    branches: relevant.reduce((n, j) => n + j.source.branches, 0),
    visible: relevant.reduce((n, j) => n + j.source.visible, 0),
    failed: relevant.filter((j) => j.source.status === "failed").length,
    rejected: relevant.filter((j) => j.source.status === "rejected").length,
    late: relevant.filter((j) => j.source.status === "late").length,
    after,
    clarifications,
  };
  return {
    jobs,
    counts,
    choice,
    complete,
    errors,
    needs: [...needs],
    elapsed,
    human,
    interactions,
    requests: counted,
    split,
    lag,
    tail: split ? tail : null,
    edited,
  };
}
export type Timeline = ReturnType<typeof timeline>;
export function activeLimits(ctx: FairContext, input: Limits) {
  const deadline = numberField(input.deadline),
    ask = numberField(input.requests, false),
    interactions = numberField(input.interactions, false);
  const cap = ctx.mode === "first" ? 1 : ctx.mode === "equal" ? ctx.limit : null;
  const requests = ask === undefined ? undefined : cap === null ? ask : Math.min(cap, ask ?? cap);
  return { deadline, requests, interactions };
}
export type Budget = ReturnType<typeof activeLimits>;
export const axes = ["deadline", "requests", "interactions"] as const;
export function checkBudget(r: Timeline, limits: Budget) {
  const actual = { deadline: r.elapsed, requests: r.requests, interactions: r.interactions };
  const extra = { deadline: 0, requests: 0, interactions: 0 };
  let missing = false,
    active = false,
    invalid = false;
  for (const key of axes) {
    const max = limits[key],
      cost = actual[key];
    if (max === undefined) invalid = true;
    if (max == null) continue;
    active = true;
    if (cost === null) missing = true;
    else extra[key] = Math.max(0, cost - max);
  }
  const over =
    invalid || !active
      ? null
      : Object.values(extra).some((n) => n > 0)
        ? true
        : missing || !r.complete
          ? null
          : false;
  return { extra, over };
}
export function effortReport(ctx: FairContext, draft: Draft, blind?: BlindDigest) {
  const limits = activeLimits(ctx, draft.limits);
  const a = timeline(ctx, "a", draft.a),
    b = timeline(ctx, "b", draft.b);
  const valid = axes.every((k) => limits[k] !== undefined);
  const source = blind?.token === ctx.token ? blind : undefined;
  const risk = sides.some((k) => ctx.risk[k] || source?.risk[k]);
  const disputed =
    !source?.verified || source.disagreement || sides.some((k) => source.outcome[k] !== "pass");
  const sidesDiffer = ctx.comparability !== "same";
  const rows = { a, b };
  const check = (value: Budget) => ({ a: checkBudget(a, value), b: checkBudget(b, value) });
  const current = check(limits);
  const once = check({ ...limits, requests: 1 });
  const handsOff = check({ ...limits, interactions: 0 });
  const boundaries = [
    ...new Set([a.elapsed, b.elapsed].flatMap((v) => (v === null ? [] : [Math.max(0, v - 1), v]))),
  ].sort((x, y) => x - y);
  const scenarios = boundaries.map((deadline) => ({ deadline, ...check({ ...limits, deadline }) }));
  const diff = (n: number | null, m: number | null) => (n === null || m === null ? null : m - n);
  const digest: EffortDigest = {
    token: ctx.token,
    complete: { a: a.complete && valid, b: b.complete && valid },
    elapsedMs: { a: a.elapsed, b: b.elapsed },
    humanMs: { a: a.human, b: b.human },
    interactions: { a: a.interactions, b: b.interactions },
    overLimit: { a: current.a.over, b: current.b.over },
  };
  const summary = JSON.stringify(
    {
      format: "studio.pair.cost.1",
      sample: ctx.sample,
      mode: ctx.mode,
      comparable: ctx.comparability,
      limits: valid
        ? { deadlineMs: limits.deadline, requests: limits.requests, interactions: limits.interactions }
        : null,
      complete: digest.complete,
      elapsedMs: digest.elapsedMs,
      humanMs: digest.humanMs,
      requests: { a: a.requests, b: b.requests },
      interactions: digest.interactions,
      overLimit: digest.overLimit,
      risk,
      qualityPending: disputed,
    },
    null,
    2,
  );
  return {
    rows,
    digest,
    summary,
    current,
    once,
    handsOff,
    scenarios,
    limits,
    valid,
    risk,
    disputed,
    sidesDiffer,
    source,
    elapsedDiff: diff(a.elapsed, b.elapsed),
    humanDiff: diff(a.human, b.human),
  };
}
export type EffortReport = ReturnType<typeof effortReport>;
