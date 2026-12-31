import { parseDeviceReceipt, type Receipt, type Stage } from "./device-receipt";
import { compareStartup, startupCheck } from "./startup-check";

export type PairIssue =
  | "same"
  | "state"
  | "after"
  | "link"
  | "order"
  | "host"
  | "model"
  | "recipe"
  | "pressure"
  | "others"
  | "failed"
  | "clock"
  | "count"
  | "invalid"
  | "overlap";
type Value = number | null;
const round = (n: number) => Math.round(n * 1000) / 1000;
function metric(cold: Value, warm: Value, compatible = true) {
  return { cold, warm, delta: compatible && cold != null && warm != null ? round(warm - cold) : null };
}
function windowSource(s: Stage) {
  if (!s.sources || !s.planned || s.firstVisibleCount !== s.planned) return null;
  return s.sources.observed === s.planned
    ? "observed"
    : s.sources.upstream === s.planned
      ? "upstream"
      : null;
}
function scopeIssue(a: Receipt, b: Receipt): PairIssue | null {
  const { scope } = compareStartup(a, b);
  if (scope.host !== "same") return "host";
  if (scope.artifact !== "same" || scope.model !== "same") return "model";
  if (a.recipeSha256 !== b.recipeSha256 || JSON.stringify(a.recipe) !== JSON.stringify(b.recipe))
    return "recipe";
  if (a.pressure?.sensor !== b.pressure?.sensor) return "pressure";
  if (a.residency?.before.others !== b.residency?.before.others) return "others";
  return null;
}

function reasons(a: Receipt, b: Receipt): PairIssue | null {
  if (a.runId === b.runId) return "same";
  for (const r of [a, b]) {
    const s = startupCheck(r);
    if (
      s.state !== "success" ||
      r.stopped ||
      !r.stages.length ||
      s.pending ||
      r.stages.some((w) => w.incomplete || w.failed || w.cancelled || w.serverCancellationUnknown)
    )
      return "failed";
    if (
      s.conflict ||
      s.totalConflict ||
      s.invalidFirst ||
      s.elapsed == null ||
      !Number.isSafeInteger(Math.trunc(r.elapsedMs))
    )
      return "clock";
    // local-device-check awaits each window in sequence after the probe.
    // Allow one microsecond per segment for rounded millisecond readings.
    const measured = r.stages.reduce((ms, stage) => ms + stage.durationMs, s.elapsed);
    if (round(measured - r.elapsedMs) > (r.stages.length + 1) / 1000) return "clock";
    if (s.pressureMissing || s.pressureHigh || !r.pressure?.sensor) return "pressure";
    if (r.execution.source !== "user-declared-local") return "host";
    if (!s.verified) return "model";
    if (!r.residency || s.before === "unknown") return "state";
    if (r.residency.after.status !== "resident" || r.residency.after.identity !== "digest") return "after";
    if (r.residency.before.others == null || r.residency.before.others !== r.residency.after.others)
      return "others";
  }
  if (a.residency!.before.status === b.residency!.before.status) return "state";
  return scopeIssue(a, b);
}

export type StartupPair = {
  cold: Receipt;
  warm: Receipt;
  gapMs: number;
  metrics: Record<"first" | "load" | "total" | "windowFirst" | "windowTotal", ReturnType<typeof metric>>;
};
export type PairResult = { issue: PairIssue } | { pair: StartupPair };

// Intentional residence change is the *only* exception to same-state matching.
// Keep the existing same-state comparison and its export contract unchanged.
export function startupPair(a: Receipt, b: Receipt): PairResult {
  const issue = reasons(a, b);
  if (issue) return { issue };
  const [cold, warm] = a.residency!.before.status === "not-resident" ? [a, b] : [b, a];
  if (cold.repeat || warm.repeat?.originRunId !== cold.runId || warm.repeat.restart)
    return { issue: "link" };
  const gapMs = Date.parse(warm.startedAt) - Date.parse(cold.startedAt) - cold.elapsedMs;
  if (!Number.isFinite(gapMs) || gapMs < 0) return { issue: "order" };
  const x = startupCheck(cold),
    y = startupCheck(warm);
  const u = cold.stages[0],
    v = warm.stages[0];
  const su = windowSource(u),
    sv = windowSource(v);
  // A buffered transport cannot time first text even if a summary reports
  // an observed stream. Preserve the independent total and load readings.
  const visible = (r: Receipt, value: Value) =>
    r.warmup.transport === "buffered" || r.recipe.timing === "buffered" ? null : value;
  const source = cold.warmup.source === warm.warmup.source &&
    cold.warmup.transport === warm.warmup.transport;
  const both = u.succeeded === u.planned && v.succeeded === v.planned;
  return {
    pair: {
      cold,
      warm,
      gapMs: round(gapMs),
      metrics: {
        first: metric(visible(cold, x.firstVisible), visible(warm, y.firstVisible), source),
        load: metric(x.load, y.load),
        total: metric(x.elapsed, y.elapsed),
        windowFirst: metric(su ? u.firstVisibleP50Ms : null, sv ? v.firstVisibleP50Ms : null, su === sv),
        windowTotal: metric(u.p50Ms, v.p50Ms, both),
      },
    },
  };
}

export type MorePairs = { issue: PairIssue } | { pairs: StartupPair[] };
// A batch replaces the previous extra rows atomically. Only the two anchor
// reports remain fixed. Match by provenance, never by file name or position.
export async function readStartupPairs(base: StartupPair, files: File[]): Promise<MorePairs> {
  if (files.length < 2 || files.length > 10 || files.length % 2) return { issue: "count" };
  let runs: Receipt[];
  try {
    runs = await Promise.all(files.map(parseDeviceReceipt));
  } catch {
    return { issue: "invalid" };
  }
  const all = [base.cold, base.warm, ...runs];
  if (new Set(all.map((r) => r.runId)).size !== all.length) return { issue: "same" };
  const origins = new Map(runs.filter((r) => !r.repeat).map((r) => [r.runId, r]));
  const pairs: StartupPair[] = [];
  for (const warm of runs.filter((r) => r.repeat)) {
    const cold = origins.get(warm.repeat!.originRunId);
    if (!cold) return { issue: "link" };
    origins.delete(cold.runId);
    const result = startupPair(cold, warm);
    if ("issue" in result) return result;
    const issue = scopeIssue(base.cold, cold);
    if (issue) return { issue };
    pairs.push(result.pair);
  }
  if (origins.size || pairs.length * 2 !== runs.length) return { issue: "link" };
  const byStart = (a: StartupPair, b: StartupPair) =>
    Date.parse(a.cold.startedAt) - Date.parse(b.cold.startedAt);
  const sorted = [base, ...pairs].sort(byStart);
  for (let i = 1; i < sorted.length; i++) {
    const last = sorted[i - 1].warm;
    if (Date.parse(last.startedAt) + last.elapsedMs > Date.parse(sorted[i].cold.startedAt))
      return { issue: "overlap" };
  }
  return { pairs: pairs.sort(byStart) };
}

export function pairBudget(recipe: Receipt["recipe"], count: string) {
  if (!/^[1-5]$/.test(count)) return null;
  const runs = Number(count) * 2;
  const measured = recipe.windows * (recipe.levels.length + Number(recipe.rate !== null)) * recipe.requests;
  return { runs, requests: runs * (measured + recipe.warmups), seconds: runs * recipe.maxSeconds };
}

export function pairSummary(pairs: StartupPair[]) {
  const shifts = pairs
    .flatMap((p) => (p.metrics.first.delta == null ? [] : [p.metrics.first.delta]))
    .sort((a, b) => a - b);
  const n = shifts.length;
  const stats =
    n < 2
      ? null
      : {
          min: shifts[0],
          max: shifts[n - 1],
          median: round((shifts[Math.floor((n - 1) / 2)] + shifts[Math.floor(n / 2)]) / 2),
        };
  return {
    pairs: pairs.length,
    usable: n,
    missing: pairs.length - n,
    faster: shifts.filter((x) => x < 0).length,
    slower: shifts.filter((x) => x > 0).length,
    tied: shifts.filter((x) => x === 0).length,
    firstVisibleWarmMinusColdMs: stats,
  };
}

export function shareStartupPairs(pairs: StartupPair[], plan: ReturnType<typeof pairBudget>) {
  return { schema: "studio.startup-pairs.v1", summary: pairSummary(pairs), plan };
}
