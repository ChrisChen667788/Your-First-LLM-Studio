import type { AttemptEvent } from "./portable-attempts";

export const stageNames = ["preflight", "operator", "load", "generation"] as const;
type Stage = (typeof stageNames)[number];
type Result = "saved" | "failed" | "open" | "conflict";
type Span = { start: number; end: number; clock: string };
type Sample = {
  result: Result;
  event: AttemptEvent;
  durations: Partial<Record<Stage, number>>;
  span?: Span;
  config?: string;
  inputBand?: string;
  concurrent?: boolean;
};

function observed<T>(items: (T | undefined)[]) {
  return [...new Set(items.filter((x) => x !== undefined))];
}
// Event snapshots can be duplicated by multiple collectors. A disputed
// measurement is never settled by file order or a majority of copies.
function sample(events: AttemptEvent[]): Sample {
  const event = events[0];
  const terminals = events.filter((e) => e.phase === "blocked" || e.phase === "failed" || e.phase === "saved");
  const outcomes = observed(terminals.map((e) => e.phase));
  const configs = observed(events.map((e) => e.config));
  const bands = observed(events.map((e) => e.inputBand));
  const dispute =
    outcomes.length > 1 ||
    observed(terminals.map((e) => e.text)).length > 1 ||
    configs.length > 1 ||
    bands.length > 1 ||
    (outcomes[0] === "blocked" && events.some((e) => e.phase !== "blocked" && e.phase !== "start"));
  if (dispute) return { event, result: "conflict", durations: {} };
  const result: Result = outcomes[0] === "saved" ? "saved" : outcomes.length ? "failed" : "open";
  const durations: Sample["durations"] = {};
  const timed = events.filter((e) => e.phaseMs || e.startedAt || e.endedAt);
  const clocks = observed(timed.map((e) => e.clock && JSON.stringify([e.source, e.clock])));
  const start = observed(timed.map((e) => e.startedAt)),
    end = observed(timed.map((e) => e.endedAt));
  const oneClock = clocks.length === 1 && timed.every((e) => e.clock);
  const span =
    oneClock && start.length === 1 && end.length === 1 && Date.parse(start[0]) < Date.parse(end[0])
      ? { start: Date.parse(start[0]), end: Date.parse(end[0]), clock: clocks[0] }
      : undefined;
  for (const key of stageNames) {
    const values = observed(events.map((e) => e.phaseMs?.[key]));
    if (
      values.length === 1 &&
      Number.isFinite(values[0]) &&
      values[0] >= 0 &&
      (!span || values[0] <= span.end - span.start)
    )
      durations[key] = values[0];
  }
  return { result, event, durations, span, config: configs[0], inputBand: bands[0] };
}
const durationRange = (durations: number[]) =>
  durations.length ? { count: durations.length, minMs: Math.min(...durations), maxMs: Math.max(...durations) } : null;

export function phaseAnalysis(events: readonly AttemptEvent[]) {
  const groups = new Map<string, AttemptEvent[]>();
  let anonymous = 0;
  for (const e of events) {
    if (!e.attempt) {
      anonymous++;
      continue;
    }
    const k = JSON.stringify([e.scope, e.side, e.line, e.attempt]);
    const prior = groups.get(k) ?? [];
    prior.push(e);
    groups.set(k, prior);
  }
  const samples = [...groups.values()].map(sample);
  const measured = samples.flatMap((s) => (s.span ? [s.span] : []));
  const clocks = new Set(measured.map((s) => s.clock));
  for (const row of samples) {
    const a = row.span;
    if (a)
      row.concurrent = measured.some((b) => a !== b && b.clock === a.clock && b.start < a.end && a.start < b.end);
  }
  // Across clocks only report coverage. For one clock, compute interval
  // union (excluding gaps) rather than the sum of overlapping durations.
  let coveredMs: number | null = null;
  if (clocks.size === 1) {
    coveredMs = 0;
    let stop = -Infinity;
    for (const s of measured.sort((a, b) => a.start - b.start)) {
      coveredMs += Math.max(0, s.end - Math.max(stop, s.start));
      stop = Math.max(stop, s.end);
    }
  }
  const phases = stageNames.map((key) => {
    function range(result: Result) {
      const values = samples.flatMap((s) => {
        const n = s.durations[key];
        return s.result === result && n !== undefined ? [n] : [];
      });
      return durationRange(values);
    }
    return { key, saved: range("saved"), failed: range("failed"), open: range("open") };
  });
  const count = (result: Result) => samples.filter((s) => s.result === result).length;
  const overview = {
    format: "studio.stage-coverage.v1",
    samples: samples.length,
    anonymous,
    saved: count("saved"),
    failed: count("failed"),
    open: count("open"),
    conflicts: count("conflict"),
    timed: measured.length,
    clocks: clocks.size,
    overlapping: samples.filter((s) => s.concurrent).length,
    coveredMs,
    phases,
  };
  return { samples, overview, raw: JSON.stringify(overview, null, 2) };
}

export function nextGeneration(samples: readonly Sample[], target: Sample) {
  if (!target.config || !target.inputBand || target.result === "conflict") return null;
  return durationRange(
    samples.flatMap((s) => {
      const ms = s.durations.generation;
      if (
        s.result !== "saved" ||
        !s.span ||
        s.concurrent ||
        !ms ||
        s.event.scope !== target.event.scope ||
        s.event.side !== target.event.side ||
        s.event.source !== target.event.source ||
        s.config !== target.config ||
        s.inputBand !== target.inputBand
      )
        return [];
      return [ms];
    }),
  );
}
