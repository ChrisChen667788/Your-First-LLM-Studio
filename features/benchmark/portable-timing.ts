import { interfaceText } from "@/components/layout/workspace-routes";
import { readTaskJson } from "./task-input";
import type { PortablePlan, PortableSide } from "./portable-types";
import type { ScopeBudget } from "./portable-scope";

export type TimingBudget = ScopeBudget;
export const phases = ["load", "queue", "generate", "save"] as const;
export const timingFormat = "studio.timing.v1";
type Phase = (typeof phases)[number];
type Span = [number, number];
type Kind = "full" | "selected";
type Bounds = { ms: number | null; missing: number };
export type TimingRun = {
  kind: Kind;
  expected: number;
  observed: number;
  phases: Record<Phase, Bounds>;
  active: number | null;
  complete: boolean;
  serial: Record<PortableSide, number[]>;
};
export type TimingReport = { full?: TimingRun; selected?: TimingRun; difference?: number; differentHosts: boolean };
export type TimingFailure = "shape" | "batch" | "bounds" | "clock" | "range" | "duplicate";
export class TimingError extends Error {
  constructor(readonly reason: TimingFailure) {
    super(reason);
  }
}

type Dict = Record<string, unknown>;
function keys(value: unknown, required: string[], optional: readonly string[] = []): asserts value is Dict {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    required.some((k) => !Object.hasOwn(value, k)) ||
    !Object.keys(value).every((k) => required.includes(k) || optional.includes(k))
  )
    throw new TimingError("shape");
}

export const clockTag = (s: unknown): s is string => typeof s === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(s);

function interval(raw: unknown): Span {
  if (
    !Array.isArray(raw) ||
    raw.length !== 2 ||
    !raw.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e12) ||
    raw[1] < raw[0] ||
    raw[1] - raw[0] > 86400000
  )
    throw new TimingError("bounds");
  return [raw[0], raw[1]];
}

// The reported cost is covered stage time, not wall-clock distance between
// the earliest and latest events. Gaps and idle pauses are not measured work.
function coverage(spans: Span[]) {
  if (!spans.length) return null;
  let end = 0,
    total = 0;
  for (const [start, stop] of [...spans].sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, stop - Math.max(start, end));
    end = Math.max(stop, end);
  }
  return total;
}

function measure(plan: PortablePlan, budget: TimingBudget, source: unknown) {
  keys(source, ["kind", "host", "clock", "rows"]);
  const { kind, host, clock, rows } = source;
  if (
    (kind !== "full" && kind !== "selected") ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > plan.tasks.length * 2
  )
    throw new TimingError("shape");
  if (!clockTag(host) || !clockTag(clock)) throw new TimingError("clock");
  const expected = kind === "full" ? plan.tasks.length * 2 : budget.total;
  const spans: Record<Phase, Span[]> = { load: [], queue: [], generate: [], save: [] };
  const serial: TimingRun["serial"] = { A: [], B: [] };
  const seen = new Set<string>();
  for (const item of rows) {
    keys(item, ["side", "line"], ["host", "clock", ...phases]);
    if ((Object.hasOwn(item, "host") && item.host !== host) || (Object.hasOwn(item, "clock") && item.clock !== clock))
      throw new TimingError("clock");
    const { side, line } = item;
    if (
      (side !== "A" && side !== "B") ||
      typeof line !== "number" ||
      !plan.tasks.some((t) => t.line === line) ||
      (kind === "selected" && !budget[side].includes(line))
    )
      throw new TimingError("range");
    const id = side + line;
    if (seen.has(id)) throw new TimingError("duplicate");
    seen.add(id);
    const stages: Partial<Record<Phase, Span>> = {};
    for (const phase of phases) {
      if (!Object.hasOwn(item, phase)) continue;
      const value = interval(item[phase]);
      stages[phase] = value;
      spans[phase].push(value);
    }
    if (!Object.keys(stages).length) throw new TimingError("shape");
    const { load, queue, generate, save } = stages;
    // Loading while queued and writing a streaming response during generation
    // are possible. A response cannot begin saving before generation starts.
    if ((generate && save && save[0] < generate[0]) || (generate && queue && generate[0] < queue[0]))
      throw new TimingError("bounds");
    if (generate && generate[1] <= generate[0]) throw new TimingError("bounds");
    if (load && queue && generate && save) {
      const events = [load, queue, generate, save].filter(([a, b]) => a !== b);
      serial[side].push(Math.max(...events.map((e) => e[1])) - Math.min(...events.map((e) => e[0])));
    }
  }
  const parts = Object.fromEntries(
    phases.map((p) => [p, { ms: coverage(spans[p]), missing: expected - spans[p].length }]),
  ) as TimingRun["phases"];
  const summary: TimingRun = {
    kind,
    expected,
    observed: seen.size,
    phases: parts,
    active: coverage(phases.flatMap((p) => spans[p])),
    complete: phases.every((p) => parts[p].missing === 0),
    serial,
  };
  return { summary, host };
}

export function readTiming(plan: PortablePlan, budget: TimingBudget, text: string): TimingReport {
  if (text.length > 65536 || new TextEncoder().encode(text).length > 65536) throw new TimingError("shape");
  let raw: unknown;
  try {
    raw = readTaskJson(text, interfaceText(plan.locale));
  } catch {
    throw new TimingError("shape");
  }
  // Reject a near-integer that JSON.parse silently rounded to a valid task.
  for (const [, key, number] of text.matchAll(/("(?:\\.|[^"\\])*")(?:\s*:\s*(-?[\d.eE+-]+))?/gu)) {
    if (number && JSON.parse(key) === "line" && !/^[1-9]\d*$/.test(number)) throw new TimingError("range");
  }
  keys(raw, ["format", "batch", "runs"]);
  if (raw.format !== timingFormat || !Array.isArray(raw.runs) || !raw.runs.length || raw.runs.length > 2)
    throw new TimingError("shape");
  if (raw.batch !== plan.batch) throw new TimingError("batch");
  const report: TimingReport = { differentHosts: false };
  const hosts = new Set<string>();
  for (const run of raw.runs) {
    const { summary, host } = measure(plan, budget, run);
    if (report[summary.kind]) throw new TimingError("duplicate");
    report[summary.kind] = summary;
    hosts.add(host);
  }
  report.differentHosts = hosts.size > 1;
  const { full, selected } = report;
  // Separate monotonic clocks can give comparable durations, never a joint timeline.
  if (
    !report.differentHosts &&
    full?.complete &&
    selected?.complete &&
    full.active !== null &&
    selected.active !== null
  )
    report.difference = full.active - selected.active;
  return report;
}

// Conservative estimate per side. Limit extrapolation to the number of fully
// observed requests. A zero means even one request did not fit this target.
export function suggestedBatch(report: TimingReport, side: PortableSide, seconds: number, requested: number) {
  if (!Number.isFinite(seconds) || seconds <= 0 || requested <= 0 || report.differentHosts) return;
  const run = report.full ?? report.selected;
  if (!run?.complete || run.serial[side].length < 2) return;
  const worst = Math.max(...run.serial[side]);
  return Math.min(requested, run.serial[side].length, Math.floor((seconds * 1000) / worst));
}
