import { evalDeviceGoals, isDeviceGoals, type DeviceGoals } from "./device-goals";
import { workloadOf, receiptAmount } from "./device-tasks";
import type { Receipt, Stage } from "./device-receipt";

export function runCoverage({ stages, elapsedMs, recipe }: Receipt) {
  const windows = (recipe.levels.length + Number(recipe.rate !== null)) * recipe.windows;
  const remaining = windows - stages.length;
  const started = stages.length * recipe.requests;
  const dispatched = stages.reduce((n, s) => n + s.dispatched, 0);
  const late = stages.reduce((n, s) => n + s.correct - s.correctTimely, 0);
  const failed = stages.reduce((n, s) => n + s.dispatched - s.succeeded, 0);
  const wrong = stages.reduce((n, s) => n + s.succeeded - s.correct, 0);
  const passed = stages.reduce((n, s) => n + s.correctTimely, 0);
  return {
    windows,
    completed: stages.filter((s) => !s.incomplete).length,
    timed: windows * recipe.requests,
    unstarted: remaining * recipe.requests,
    unsent: started - dispatched,
    late,
    failed,
    wrong,
    passed,
    elapsedMs,
    budget: recipe.maxSeconds * 1000,
    // A restart must repeat all the previous windows and warmup.
    restart: 1 + windows * recipe.requests,
  };
}

// A reduced, single-window service check intentionally makes no claim of
// reproducing the original load. Never interpolate device or model IDs.
export function recoveryProbe(r: Receipt) {
  if (
    r.stopped === "artifact-mismatch" ||
    r.stopped === "memory-pressure" ||
    r.stopped === "unsafe-escalation" ||
    r.stopped === "pressure-unavailable" ||
    r.pressure?.missing ||
    (r.pressure?.peak && r.pressure.peak !== "normal")
  )
    return null;
  const { recipe } = r,
    workload = workloadOf(recipe.id);
  const requests = workload === "control" ? 4 : workload === "mixed" ? 2 : 1;
  const flags = [
    "node scripts/local-device-check.mjs --model MODEL_ID",
    recipe.api === "ollama" ? "--verify-artifact" : "--api openai --base http://127.0.0.1:1234/v1",
    "--language " + (recipe.inputLanguage ?? "zh"),
    "--workload " + workload,
    "--levels 1 --windows 1 --requests " + requests,
    "--deadline-ms " + recipe.deadlineMs,
    "--timeout-ms " + recipe.timeoutMs,
    "--timing " + recipe.timing,
    "--pressure-limit warning --max-seconds " + Math.min(180, recipe.maxSeconds),
    "--out probe.json",
  ];
  return { command: flags.join(" "), calls: requests + 1 };
}

const finite = (n: number) => (Number.isFinite(n) ? n : null);
const ratio = (n: number | null, d: number | null) => (n === null || !d ? null : finite(n / d));
const peak = (items: (number | null | undefined)[]) =>
  items.length && items.every((n): n is number => n != null && Number.isFinite(n)) ? Math.max(...items) : null;
const throughput = (s: Stage) => finite((s.correctTimely * 60000) / s.durationMs);

function fixedRows(r: Receipt, level: number) {
  const rows = r.stages.filter((s) => s.mode === "closed" && s.level === level);
  return rows.length === r.recipe.windows &&
    rows.every(
      (s, i) =>
        s.window === i + 1 && !s.incomplete && s.durationMs > 0 && s.maxInFlight === level && s.planned === r.recipe.requests,
    )
    ? rows
    : null;
}

export function loadCurve(r: Receipt) {
  const groups = r.recipe.levels.map((level) => {
    const rows = fixedRows(r, level);
    const rate = rows
      ? ratio(
          rows.reduce((n, s) => n + s.correctTimely, 0) * 60000,
          rows.reduce((n, s) => n + s.durationMs, 0),
        )
      : null;
    const first = rows?.[0]?.sources;
    const source = first?.observed ? "observed" : "upstream";
    const consistent = rows?.every(
      (s) => s.succeeded && s.firstVisibleCount === s.succeeded && s.sources?.[source] === s.succeeded,
    );
    return {
      level,
      rate,
      low: rows ? finite(Math.min(...rows.map((s) => throughput(s) ?? NaN))) : null,
      p50: peak(rows?.map((s) => s.p50Ms) ?? []),
      p95: peak(rows?.map((s) => s.p95Ms) ?? []),
      p99: peak(rows?.map((s) => s.p99Ms) ?? []),
      first: consistent ? peak(rows!.map((s) => s.firstVisibleP50Ms)) : null,
      source: consistent ? source : null,
      kept: rows?.reduce((n, s) => n + s.correctTimely, 0) ?? null,
    };
  });
  const base = groups.find((g) => g.level === 1);
  return groups.map((g, i) => {
    const previous = groups[i - 1];
    const relative = ratio(g.rate, base?.rate ?? null);
    return {
      ...g,
      relative,
      efficiency: relative === null ? null : finite((100 * relative) / g.level),
      // Compare worst window medians. Do not pool percentiles.
      slowdown: ratio(g.p50, base?.p50 ?? null),
      firstRatio: g.source && base?.source === g.source ? ratio(g.first, base.first) : null,
      incremental:
        previous && previous.level * 2 === g.level && g.rate !== null && previous.rate !== null ? g.rate - previous.rate : null,
    };
  });
}

export function scheduledLoad(r: Receipt) {
  if (!r.recipe.rate) return null;
  const rows = r.stages.filter((s) => s.mode === "rate");
  const sum = (key: "durationMs" | "dispatched" | "queueFull" | "correctTimely" | "planned") =>
    rows.reduce((n, s) => n + s[key], 0);
  if (rows.length !== r.recipe.windows || rows.some((s) => s.incomplete || !s.durationMs)) return null;
  const duration = sum("durationMs");
  const knownDrain = rows.every((s) => s.drainMs != null && s.scheduleMs != null);
  const drain = knownDrain ? rows.reduce((n, s) => n + s.drainMs!, 0) : null;
  const scheduled = knownDrain ? rows.reduce((n, s) => n + s.scheduleMs!, 0) : null;
  const useful = sum("correctTimely");
  return {
    rate: r.recipe.rate,
    planned: sum("planned"),
    admitted: sum("dispatched"),
    full: sum("queueFull"),
    queued: rows.every((s) => s.queued != null) ? rows.reduce((n, s) => n + s.queued!, 0) : null,
    useful,
    onSchedule: scheduled ? ratio(useful * 60000, scheduled) : null,
    actual: ratio(useful * 60000, duration),
    drain,
    drainPct: drain === null ? null : ratio(drain * 100, duration),
    worstQueue: peak(rows.map((s) => s.queueP50Ms)),
    windows: rows.map((s) => ({ index: s.window, rejected: s.queueFull, drain: s.drainMs ?? null, rate: throughput(s) })),
  };
}

export function taskDrift(r: Receipt, level: number) {
  const rows = fixedRows(r, level);
  if (!rows || rows.length < 2 || rows.some((s) => !s.outcomes)) return null;
  const base = fixedRows(r, 1);
  return Array.from({ length: r.recipe.requests }, (_, i) => {
    const codes = rows.map((s) => s.outcomes![i]);
    const passed = codes.filter((code) => code === "P").length;
    const wrong = codes.filter((code) => code === "W" || code === "X").length;
    const late = codes.filter((code) => code === "L").length;
    const baseline =
      level === 1 || !base || base.some((s) => !s.outcomes) ? null : base.filter((s) => s.outcomes![i] === "P").length;
    const changed = baseline === null ? null : passed - baseline;
    return {
      task: i + 1,
      amount: receiptAmount(r.recipe.id, i),
      codes,
      passed,
      wrong,
      late,
      baseline,
      changed,
      stable: new Set(codes).size === 1,
      missing: codes.includes("-"),
    };
  });
}

export function replayTargets(r: Receipt, goals: DeviceGoals) {
  if (!isDeviceGoals(goals)) return null;
  const original = evalDeviceGoals(r);
  const preview = evalDeviceGoals({ ...r, recipe: { ...r.recipe, goals } });
  return preview.levels.map((level, i) => {
    const data = fixedRows(r, level.level);
    const rows = data ? level.windows : [];
    const completeFirst = rows.every((w) => w.firstP50Ms !== null);
    const worstFirst = completeFirst ? peak(rows.map((w) => w.firstP50Ms)) : null;
    const slowestRate = rows.length ? finite(Math.min(...rows.map((w) => w.goodput ?? NaN))) : null;
    const worstMiss = peak(rows.map((w) => w.missPct));
    const comparable = rows.filter((w) => w.status !== "unknown");
    return {
      level: level.level,
      counted: comparable.length,
      passed: comparable.filter((w) => w.status === "pass").length,
      maximumMinRate: slowestRate === null ? null : Math.floor(slowestRate),
      minimumMissPct: worstMiss === null ? null : Math.ceil(worstMiss),
      minimumFirstMs: worstFirst === null ? null : Math.ceil(worstFirst),
      missed: comparable.filter((w) => w.status === "fail").map((w) => w.window),
      changes: comparable.flatMap((w) => {
        const before = original.levels[i].windows[w.window - 1]?.status;
        return !before || before === "unknown" || before === w.status ? [] : [{ window: w.window, now: w.status }];
      }),
    };
  });
}
