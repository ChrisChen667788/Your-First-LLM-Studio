import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import {
  batchMetrics,
  failedLoad,
  localLoadSchema,
  services,
  validPlan,
  type LoadPlan,
  type LocalLoad,
} from "./local-load";

const retrySchema = "studio.local-retry.v1" as const;
const countSchema = "studio.local-counts.v1" as const;
export const maxHandoffBytes = 8192;
export type RetryMode = "level" | "diagnostic";

function ensure(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid load handoff");
}

// Files use closed shapes. No report properties are spread into a shared plan.
function cleanPlan(p: LoadPlan): LoadPlan {
  ensure(p && validPlan(p));
  return {
    widths: [...p.widths],
    rounds: p.rounds,
    warmups: p.warmups,
    deadlineMs: p.deadlineMs,
    timeoutMs: p.timeoutMs,
    budgetMs: p.budgetMs,
    workload: p.workload,
  };
}
export function retryPlan(original: LoadPlan, width: number, mode: RetryMode) {
  ensure(original.widths.includes(width) && (mode === "level" || mode === "diagnostic"));
  const plan = cleanPlan(original);
  plan.widths = [mode === "level" ? width : 1];
  if (mode === "diagnostic") {
    plan.rounds = 1;
    plan.warmups = 0;
  }
  return { schema: retrySchema, mode, plan };
}

export function loadBudget(plan: LoadPlan) {
  const timed = plan.rounds * 4 * plan.widths.length;
  const maxCalls = timed + plan.warmups;
  const serialMs = maxCalls * plan.timeoutMs;
  return { timed, maxCalls, serialMs, cappedMs: Math.min(serialMs, plan.budgetMs) };
}

// The caller supplies a newly selected local target. No shell fragments,
// output paths or model IDs are ever accepted from an imported file.
// vLLM may advertise the local model path as its ID. This token is entered
// locally and passed verbatim, never resolved on disk or included in a file.
export const safeModel = (model: string) =>
  model.length <= 1024 &&
  /^(?:\.?\/)?[a-zA-Z0-9_][a-zA-Z0-9_.:@+/-]*$/.test(model) &&
  !model.includes("//") &&
  !model.split("/").includes("..");
export const safePort = (port: string) => /^[1-9][0-9]{3,4}$/.test(port) && +port >= 1024 && +port <= 65535;
export function loadCommand(plan: LoadPlan, service: string, model: string, port: string, dry: boolean) {
  ensure(services.some((s) => s === service) && validPlan(plan) && safeModel(model) && (!port || safePort(port)));
  return (
    "node_modules/.bin/tsx scripts/measure-local-load.ts " +
    service +
    " " +
    model +
    (port ? " " + port : "") +
    " --widths " +
    plan.widths.join(",") +
    " --rounds " +
    plan.rounds +
    " --workload " +
    plan.workload +
    " --warmups " +
    plan.warmups +
    " --deadline-ms " +
    plan.deadlineMs +
    " --timeout-ms " +
    plan.timeoutMs +
    " --budget-ms " +
    plan.budgetMs +
    (dry ? " --dry-run" : "")
  );
}

function count(n: number, limit: number) {
  ensure(Number.isSafeInteger(n) && n >= 0 && n <= limit);
  return n;
}
function calls(planned: number, sent: number, failed: number) {
  count(sent, planned);
  count(failed, sent);
  return { planned, sent, failed, unsent: planned - sent, completed: sent - failed };
}
type Core = { sent: number; failed: number; correct: number; timely: number };
function scores(planned: number, raw: Core) {
  const run = calls(planned, raw.sent, raw.failed);
  const correct = count(raw.correct, run.completed),
    timely = count(raw.timely, correct);
  return { ...run, correct, timely, lateCorrect: correct - timely, incorrect: run.completed - correct };
}

export const durationBands = [100, 500, 1000, 5000];
function intervals(values: number[]) {
  const bins = Array(durationBands.length + 1).fill(0) as number[];
  for (const ms of values) {
    const n = durationBands.findIndex((v) => ms <= v);
    bins[n < 0 ? durationBands.length : n]++;
  }
  return bins;
}

function counts(
  plan: LoadPlan,
  warm: { sent: number; failed: number },
  data: (Core & { intervals?: number[] })[],
  timing: boolean,
) {
  const warmup = calls(plan.warmups, warm.sent, warm.failed);
  ensure(
    warmup.failed <= 1 && Array.isArray(data) && data.length === plan.widths.length && typeof timing === "boolean",
  );
  let stopped = warmup.completed !== warmup.planned;
  const levels = plan.widths.map((width, i): ReturnType<typeof scores> & { width: number; intervals?: number[] } => {
    const row = data[i];
    const c = scores(plan.rounds * 4, row);
    // A stop cuts off all following levels and may only follow a whole wave
    // (or the shorter final wave). Failures cannot predate the last wave.
    ensure(!stopped || !c.sent);
    ensure(c.unsent === 0 || c.sent % width === 0);
    ensure(c.failed <= (c.sent % width || width));
    if (c.unsent || c.failed) stopped = true;
    if (!timing) return { width, ...c };
    const bands = row.intervals;
    ensure(Array.isArray(bands) && bands.length === durationBands.length + 1);
    ensure(bands.reduce((s, v) => s + count(v, c.completed), 0) === c.completed);
    let possibleTimely = 0,
      possibleLate = 0;
    bands.forEach((n, j) => {
      if ((j === 0 ? 0 : durationBands[j - 1] + 1) <= plan.deadlineMs) possibleTimely += n;
      if ((durationBands[j] ?? Infinity) > plan.deadlineMs) possibleLate += n;
    });
    ensure(c.timely <= possibleTimely && c.lateCorrect <= possibleLate);
    return { width, ...c, intervals: [...bands] };
  });
  const totals = scores(
    plan.widths.length * plan.rounds * 4,
    levels.reduce(
      (a, b) => ({
        sent: a.sent + b.sent,
        failed: a.failed + b.failed,
        correct: a.correct + b.correct,
        timely: a.timely + b.timely,
      }),
      { sent: 0, failed: 0, correct: 0, timely: 0 },
    ),
  );
  return { schema: countSchema, plan, timing, warmup, levels, totals };
}

export function shareCounts(report: LocalLoad, timing = false) {
  ensure(report.schema === localLoadSchema);
  const plan = cleanPlan(report.plan);
  return counts(
    plan,
    { sent: report.warmup.length, failed: report.warmup.filter(failedLoad).length },
    plan.widths.map((width, i) => {
      const batch = report.batches[i] ?? { width, rows: [], wallMs: 0 };
      const { sent, failed, correct, timely } = batchMetrics(batch, plan);
      return {
        sent,
        failed,
        correct,
        timely: timely!,
        ...(timing ? { intervals: intervals(batch.rows.filter((r) => !failedLoad(r)).map((r) => r.ms)) } : {}),
      };
    }),
    timing,
  );
}

export type Handoff = ReturnType<typeof retryPlan> | ReturnType<typeof shareCounts>;
function same(raw: unknown, expected: unknown): boolean {
  if (typeof expected !== "object" || expected === null) return raw === expected;
  if (!raw || typeof raw !== "object" || Array.isArray(raw) !== Array.isArray(expected)) return false;
  return (
    Object.keys(raw).length === Object.keys(expected).length &&
    Object.entries(expected).every(([k, v]) => Object.hasOwn(raw, k) && same((raw as Record<string, unknown>)[k], v))
  );
}
export function parseHandoff(text: string): Handoff {
  ensure(text.length && new TextEncoder().encode(text).length <= maxHandoffBytes);
  const src = text.replace(/^\uFEFF/, "");
  const raw = JSON.parse(src) as Handoff;
  // JSON.parse can round fractional and exponent notation to a valid integer.
  const numbers = src.replace(/"(?:\\.|[^"\\])*"/gu, "");
  ensure(!/[-.]|[0-9][eE]/.test(numbers));
  const plan = cleanPlan(raw.plan);
  let result: Handoff;
  if (raw.schema === retrySchema) {
    ensure(plan.widths.length === 1);
    result = retryPlan(plan, plan.widths[0], raw.mode);
  } else {
    ensure(raw.schema === countSchema);
    result = counts(plan, raw.warmup, raw.levels, raw.timing);
  }
  ensure(same(raw, result) && countJsonMembers(src, true) === countJsonMembers(JSON.stringify(result), true));
  return result;
}
