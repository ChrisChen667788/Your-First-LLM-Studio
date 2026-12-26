import { elapsed, misses, type DeviceRow } from "./device-breakdown";
import type { DeviceGoals } from "./device-goals";
import type { Stage } from "./device-receipt";

// These comparisons only run for two validated, comparable reports. The
// request positions are shared within a window. Repeated windows reuse tasks.
export function outcomeChanges(a: Stage, b: Stage) {
  if (!a.outcomes || !b.outcomes || a.outcomes.length !== b.outcomes.length) return null;
  const gained = [], lost = [];
  for (let i = 0; i < a.outcomes.length; i++) {
    const first = a.outcomes[i], second = b.outcomes[i];
    if (first === second) continue;
    if (first === "P") lost.push({ task: i + 1, cause: second });
    if (second === "P") gained.push({ task: i + 1, cause: first });
  }
  return { gained, lost };
}

function firstSource(s: Stage): "missing" | "legacy" | "observed" | "upstream" | "mixed" {
  if (!s.succeeded || s.firstVisibleCount !== s.succeeded || s.firstVisibleP50Ms == null) return "missing";
  if (!s.sources) return "legacy";
  if (s.sources.observed === s.succeeded) return "observed";
  if (s.sources.upstream === s.succeeded) return "upstream";
  return "mixed";
}

function minimumCount(s: Stage, goals: DeviceGoals) {
  const quality = s.planned - Math.floor(s.planned * goals.maxMissPct / 100);
  // Reuse the exact goal evaluator's comparison, including boundaries at
  // fractional millisecond durations. More than planned means unreachable.
  let count = quality;
  while (count <= s.planned && count * 60000 / s.durationMs < goals.minGoodput) count++;
  return count > s.planned ? null : count;
}

export function goalReserve(s: Stage, goals?: DeviceGoals) {
  if (!goals || s.incomplete || s.mode !== "closed" || s.maxInFlight !== s.level || !s.durationMs) return null;
  const needed = minimumCount(s, goals);
  return {
    needed,
    count: needed === null ? null : s.correctTimely - needed,
    firstMs: goals.firstP50Ms === null || firstSource(s) === "missing"
      ? null : goals.firstP50Ms - s.firstVisibleP50Ms!,
  };
}

export function pressurePoints(stages: Stage[], goals?: DeviceGoals) {
  let leastTasks: number | null = null, slowestFirst: number | null = null;
  let count = Infinity, first = Infinity;
  for (const [index, stage] of stages.entries()) {
    const margin = goalReserve(stage, goals);
    if (!margin) continue;
    if ((margin.count ?? -Infinity) < count) {
      count = margin.count ?? -Infinity;
      leastTasks = index;
    }
    if (margin.firstMs !== null && margin.firstMs < first) {
      first = margin.firstMs;
      slowestFirst = index;
    }
  }
  return { leastTasks, slowestFirst };
}

function windowNumbers(s: Stage, goals?: DeviceGoals) {
  const source = firstSource(s);
  const reserve = goalReserve(s, goals);
  return {
    source,
    values: {
      planned: s.planned,
      correctTimely: s.correctTimely,
      perMinute: !s.incomplete && s.durationMs > 0 ? s.correctTimely * 60000 / s.durationMs : null,
      first: source === "missing" ? null : s.firstVisibleP50Ms,
      elapsed: s.p50Ms,
      ...misses(s),
      queued: s.queued ?? null,
      queue: s.queueP50Ms,
      schedule: s.scheduleMs ?? null,
      drain: s.drainMs ?? null,
      drainPercent: s.drainMs != null && s.durationMs > 0 ? s.drainMs * 100 / s.durationMs : null,
      countReserve: reserve?.count ?? null,
      firstReserve: reserve?.firstMs ?? null,
    },
    unreachable: reserve?.needed === null,
  };
}

export type WindowKey = keyof ReturnType<typeof windowNumbers>["values"];

export function compareWindow(a: Stage, b: Stage, goals?: DeviceGoals) {
  const left = windowNumbers(a, goals), right = windowNumbers(b, goals);
  const sameClock = left.source === right.source && ["observed", "upstream"].includes(left.source);
  const changes = outcomeChanges(a, b);
  function values(key: WindowKey) {
    const x = left.values[key], y = right.values[key];
    const hidden = !sameClock && (key === "first" || key === "firstReserve");
    return [x, y, x === null || y === null || hidden ? null : y - x] as const;
  }
  return { left, right, changes, sameClock, values };
}

// Sort only successful, correct completions once for the selected window.
// Failures, unissued requests and incorrect answers remain in the denominator.
export function indexDeadlines(rows: DeviceRow[]) {
  return rows.flatMap(row => {
    const value = elapsed(row);
    return row.status === "success" && row.correct && value !== null ? [value] : [];
  }).sort((a,b) => a - b);
}

export function deadlineReplay(index: number[], stage: Stage, deadlineMs: number, targetPct: number) {
  if (stage.incomplete || index.length !== stage.correct || !Number.isInteger(deadlineMs) || deadlineMs < 1 ||
      deadlineMs > 300000 || !Number.isInteger(targetPct) || targetPct < 1 || targetPct > 100) return null;
  let lo = 0, hi = index.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (index[mid] <= deadlineMs) lo = mid + 1;
    else hi = mid;
  }
  const required = Math.ceil(targetPct * stage.planned / 100);
  return {
    original: stage.correctTimely, within: lo, remaining: stage.planned - lo,
    tooLate: index.length - lo, unavailable: stage.planned - index.length, required,
    minimumMs: index.length >= required ? Math.max(1, Math.ceil(index[required - 1])) : null,
  };
}
