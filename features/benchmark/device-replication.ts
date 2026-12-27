import { compareDevices } from "./device-comparison";
import { evalDeviceGoals } from "./device-goals";
import { loadCurve, runCoverage, scheduledLoad, taskDrift } from "./device-insights";
import { parseDeviceReceipt, type Receipt } from "./device-receipt";

export const repeatLimit = 8;
export type RepeatEntry = { slot: number } & ({ issue: "invalid" | "size" | "duplicate" | "conflict" } | { run: Receipt });

// Receipt object keys have no ordering semantics. Keep array order for the
// ordered stages, samples and tasks. This stays in memory and is never shared.
function canonical(value: unknown) {
  return JSON.stringify(value, (_, field: unknown) =>
    field && typeof field === "object" && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : field,
  );
}

// A relabelled export is not additional evidence. Neither equal hardware nor
// equal scores alone disqualify a real repeat. Treat exact coincidences as
// unresolved, without claiming that we can identify the physical machine.
function sameObservation(a: Receipt, b: Receipt) {
  return a.startedAt === b.startedAt && a.elapsedMs === b.elapsedMs &&
    a.recipeSha256 === b.recipeSha256 && canonical(a.stages) === canonical(b.stages);
}

// A batch is committed only after all files have been checked. Names are
// deliberately not retained. The same run ID cannot provide another observation.
export async function readRepeats(base: Receipt, files: File[], active: () => boolean = () => true) {
  if (!files.length || files.length > repeatLimit) return null;
  const seen = new Map([[base.runId, canonical(base)]]);
  const entries: RepeatEntry[] = [];
  for (const [i, file] of files.entries()) {
    if (!active()) return null;
    const slot = i + 1;
    if (file.size > 256 * 1024) {
      entries.push({ slot, issue: "size" });
      continue;
    }
    try {
      const run = await parseDeviceReceipt(file);
      const saved = seen.get(run.runId);
      const value = canonical(run);
      if (saved) {
        const conflict = saved !== value;
        // Two versions of a new run cannot be resolved by their import order.
        // Also quarantine its earlier entry, including later exact copies.
        if (conflict) {
          for (const [index, item] of entries.entries()) {
            if ("run" in item && item.run.runId === run.runId) entries[index] = { slot: item.slot, issue: "conflict" };
          }
        }
        entries.push({ slot, issue: conflict ? "conflict" : "duplicate" });
      } else {
        seen.set(run.runId, value);
        entries.push({ slot, run });
      }
    } catch {
      entries.push({ slot, issue: "invalid" });
    }
  }
  return active() ? entries : null;
}

type Status =
  | "recipe"
  | "model"
  | "service"
  | "partial"
  | "execution"
  | "sensor"
  | "clock"
  | "origin"
  | "copy"
  | "invalid"
  | "size"
  | "duplicate"
  | "conflict";
function issue(a: Receipt, b: Receipt): Status | null {
  if (a.runId === b.runId) return "duplicate";
  if (a.recipeSha256 !== b.recipeSha256 || a.recipe.tasksSha256 !== b.recipe.tasksSha256) return "recipe";
  if (
    a.artifact?.status !== "catalog-match" ||
    b.artifact?.status !== "catalog-match" ||
    a.artifact.digest !== b.artifact.digest ||
    a.artifact.quantization !== b.artifact.quantization
  )
    return "model";
  if (a.artifact.version !== b.artifact.version) return "service";
  if ([a, b].some((r) => r.execution.source !== "user-declared-local")) return "execution";
  if ([a, b].some((r) => !r.pressure || r.pressure.missing || r.pressure.peak !== "normal")) return "sensor";
  if (a.repeat?.originRunId === b.runId && b.repeat?.originRunId === a.runId) return "origin";
  if (
    !compareDevices(a, b).comparable ||
    [a, b].some((r) => r.stages.some((s) => s.mode === "closed" && s.maxInFlight !== s.level))
  )
    return "partial";
  if (a.recipe.goals?.firstP50Ms != null) {
    const sources = [a, b].flatMap((r) =>
      r.stages
        .filter((s) => s.mode === "closed")
        .map((s) =>
          s.succeeded && s.firstVisibleCount === s.succeeded && s.sources?.observed === s.succeeded
            ? "observed"
            : s.succeeded && s.firstVisibleCount === s.succeeded && s.sources?.upstream === s.succeeded
              ? "upstream"
              : null,
        ),
    );
    if (sources.includes(null) || new Set(sources).size > 1) return "clock";
  }
  return null;
}

function bounds(values: (number | null)[]) {
  if (!values.length || !values.every((n): n is number => n !== null && Number.isFinite(n))) return null;
  return { min: Math.min(...values), max: Math.max(...values) };
}

// Never use the best run to stand in for the whole cohort. Leave-one-out
// sensitivity is descriptive only, never a new deployment recommendation.
export function replicate(base: Receipt, entries: RepeatEntry[], directOnly = false) {
  const runs = [base];
  const status = entries.map((entry) => {
    if ("issue" in entry) return { slot: entry.slot, reason: entry.issue, direct: false, level: null };
    const candidate = entry.run;
    const direct = candidate.repeat?.originRunId === base.runId && candidate.repeat.restart === false;
    const reason = issue(base, candidate) ??
      (directOnly && !direct ? "origin" : null) ??
      (runs.some(run => run.runId === candidate.runId) ? "duplicate" : null) ??
      (runs.some(run => sameObservation(run, candidate)) ? "copy" : null);
    if (!reason) runs.push(candidate);
    return { slot: entry.slot, reason, direct, level: reason ? null : evalDeviceGoals(candidate).highestLevel };
  });
  const valid = runs.length > 1;
  const eligible = valid && !!base.recipe.goals && base.recipe.windows >= 3 && base.recipe.levels.every((n, i) => n === 2 ** i);
  const levels = eligible ? runs.map((r) => evalDeviceGoals(r).highestLevel) : [];
  const common = levels.length && levels.every((n): n is number => n !== null) ? Math.min(...levels) : null;
  const influential =
    levels.length < 3
      ? []
      : levels.flatMap((_, i) => {
          const rest = levels.filter((_, j) => i !== j);
          const without = rest.every((n): n is number => n !== null) ? Math.min(...rest) : null;
          return without === common ? [] : [{ slot: i === 0 ? 0 : status.filter((x) => !x.reason)[i - 1].slot, without }];
        });
  const curves = valid ? runs.map(loadCurve) : [];
  const summaries = valid
    ? base.recipe.levels.map((level, i) => {
        const parts = curves.map((c) => c[i]);
        const passed = parts.map(c => c.kept);
        const counts = runs.map((r) => taskDrift(r, level));
        const repeated = counts.every((rows): rows is NonNullable<typeof rows> => rows !== null)
          ? counts[0].filter((_, index) => counts.every((rows) => rows[index].passed === 0)).map((row) => row.task)
          : null;
        return {
          level,
          rate: bounds(parts.map((c) => c.rate)),
          p50: bounds(parts.map((c) => c.p50)),
          p95: bounds(parts.map((c) => c.p95)),
          passed: bounds(passed),
          // Only counted windows from the accepted runs, never the uploaded file count.
          overall: passed.every((n): n is number => n !== null)
            ? { correct: passed.reduce((sum, n) => sum + n, 0), planned: runs.length * base.recipe.windows * base.recipe.requests }
            : null,
          repeated,
        };
      })
    : [];
  return { status, valid, eligible, count: valid ? runs.length : 0, common, influential, summaries };
}

// Explicit allowlist. This export is for discussing an observation, never an
// alternate path to import a run, a recipe or proof of independent operators.
export function legacyObservation(r: Receipt, workload: boolean, timings: boolean) {
  const { recipe } = r;
  const report = runCoverage(r);
  const traffic = scheduledLoad(r);
  const observations = loadCurve(r).map((g) => ({
    inFlight: g.level,
    onTimeCorrect: g.kept,
    ...(timings ? { perMinute: g.rate, slowestMedianMs: g.p50, slowestP95Ms: g.p95, slowestP99Ms: g.p99 } : {}),
  }));
  return {
    schema: "first-llm-studio.device-observation.v1",
    scope: "single-observation",
    complete: r.stopped === null && report.completed === report.windows,
    verifiedCatalog: r.artifact?.status === "catalog-match",
    localDeclared: r.execution.source === "user-declared-local",
    pressureObserved: !!r.pressure && !r.pressure.missing && r.pressure.peak === "normal",
    tasksPerWindow: recipe.requests,
    windowsPerLevel: recipe.windows,
    deadlineMs: recipe.deadlineMs,
    fixed: observations,
    scheduled: !recipe.rate
      ? undefined
      : traffic
        ? {
            arrivalsPerSecond: traffic.rate,
            planned: traffic.planned,
            admitted: traffic.admitted,
            passed: traffic.useful,
            ...(timings ? { perMinute: traffic.actual } : {}),
          }
        : null,
    ...(workload ? { publicTask: recipe.id, api: recipe.api } : {}),
    totals: {
      planned: report.timed,
      notStarted: report.unstarted,
      notSent: report.unsent,
      sentUnfinished: report.failed,
      incorrect: report.wrong,
      correctLate: report.late,
      correctOnTime: report.passed,
    },
  };
}

// v1 reported window completion even for a nominal level that was never
// reached. In v2 a complete load requires *every* fixed window to reach it.
// Keep an explicit v1 encoder so existing consumers can migrate independently.
export function shareObservation(r: Receipt, workload: boolean, timings: boolean) {
  const old = legacyObservation(r, workload, timings);
  const curve = loadCurve(r);
  const traffic = scheduledLoad(r);
  const fixed = curve.map((point, index) => {
    const windows = r.stages.filter(stage => stage.mode === "closed" && stage.level === point.level);
    const reached = windows.filter(stage => !stage.incomplete && stage.maxInFlight === point.level).length;
    const { inFlight, ...values } = old.fixed[index];
    return {
      requestedInFlight: inFlight,
      observedPeak: windows.length ? Math.max(...windows.map(w => w.maxInFlight)) : null,
      reachedWindows: reached,
      planned: r.recipe.requests * r.recipe.windows,
      dispatched: windows.reduce((sum, w) => sum + w.dispatched, 0),
      ...values,
      ...(timings ? { firstVisible: point.source ? { clock: point.source, slowestMedianMs: point.first } : null } : {}),
    };
  });
  return {
    ...old,
    schema: "first-llm-studio.device-observation.v2",
    // v1 folded missing telemetry and a real high-pressure reading into false.
    // Preserve these independently, including when the guard stops a window.
    pressureObserved: r.pressure?.peak != null,
    pressureCoverage: r.pressure?.peak == null ? "none" : r.pressure.missing ? "partial" : "complete",
    pressurePeak: r.pressure?.peak ?? null,
    stoppedForPressure: r.stopped === "memory-pressure",
    complete: old.complete && fixed.every((point, i) =>
      point.reachedWindows === r.recipe.windows && curve[i].kept !== null) &&
      (r.recipe.rate === null || !!traffic),
    windowsComplete: old.complete,
    fixed,
    scheduled: traffic && old.scheduled ? {
      ...old.scheduled,
      queueRejections: traffic.full,
      ...(timings ? { perMinuteBasis: "including-drain", onSchedulePerMinute: traffic.onSchedule } : {}),
    } : old.scheduled,
  };
}
