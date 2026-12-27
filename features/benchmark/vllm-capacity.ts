import { clocks, serveIdentity, type ServeRun, type ServeTiming } from "./vllm-serve";

export type ServeBudget = { deadline: number; first: number | null; decode: number | null; includeQueue: boolean };
export const serveProfiles: Record<"chat" | "batch" | "live", ServeBudget> = {
  chat: { deadline: 5000, first: 500, decode: null, includeQueue: false },
  batch: { deadline: 30000, first: null, decode: null, includeQueue: false },
  live: { deadline: 2000, first: 250, decode: 50, includeQueue: true },
};
export function budgetFromFields(
  deadline: string,
  first: string,
  decode: string,
  includeQueue: boolean,
): ServeBudget | null {
  const valid = (s: string) => /^\d{1,7}$/.test(s) && +s > 0 && +s <= 3600000;
  if (!valid(deadline) || (first && !valid(first)) || (decode && !valid(decode))) return null;
  return { deadline: +deadline, first: first ? +first : null, decode: decode ? +decode : null, includeQueue };
}

export function serveTraffic(run: ServeRun) {
  if (run.ramp) return "variable";
  if (run.rate === null || (run.rate === "inf" && !run.knownCap)) return "unknown";
  if (run.rate !== "inf") return "scheduled";
  return run.cap === null ? "unpaced" : "closed";
}

// Group statuses for sharing. Never attempt to parse free-form request errors
// or manufacture a mapping from a status count to individual request IDs.
export function failureGroups(run: ServeRun) {
  if (!run.failuresByStatus) return null;
  const groups = { busy:0, access:0, client:0, server:0, other:0, unknown:0 };
  for (const { code, count } of run.failuresByStatus) {
    const group = code === null ? "unknown"
      : code === 429 || code === 503 ? "busy"
      : [401,403,404].includes(code) ? "access"
      : code >= 500 ? "server" : code >= 400 ? "client" : "other";
    groups[group] += count;
  }
  return groups;
}

export function accounting(run: ServeRun) {
  return {
    failedRps: run.failed === null ? null : run.failed / run.seconds,
    observedRps: run.failed === null ? null : (run.completed + run.failed) / run.seconds,
    missing: run.failed === null ? null : run.requested - run.completed - run.failed,
    met: run.goodRps === null ? null : Math.round(run.goodRps * run.seconds),
    completion: run.completed / run.requested,
    avgInput: run.completed ? run.input / run.completed : null,
    avgOutput: run.completed ? run.output / run.completed : null,
  };
}

// Distributions are descriptive, never inferred from other clocks. Conservative
// sample caps use completed requests (not a claim about the number of ITLs).
export function reportedClocks(run: ServeRun) {
  return clocks.flatMap((clock) => {
    const d = run.summary[clock];
    if (Object.values(d).every((n) => n === null)) return [];
    return [
      {
        clock,
        mean: d.mean,
        p50: d.p50,
        p95: run.completed >= 20 ? d.p95 : null,
        p99: run.completed >= 100 ? d.p99 : null,
      },
    ];
  });
}

function withQueue(ms: number | null, queue: number | null) {
  return ms === null || queue === null ? null : ms + queue;
}
function assess(row: ServeTiming, budget: ServeBudget) {
  const queue = budget.includeQueue ? row.queue : 0;
  const elapsed = withQueue(row.service, queue);
  const firstElapsed = withQueue(row.first, queue);
  const late = elapsed !== null && elapsed > budget.deadline;
  const lateFirst = budget.first !== null && firstElapsed !== null && firstElapsed > budget.first;
  const slowDecode = budget.decode !== null && row.decode !== null && row.decode > budget.decode;
  const unknown =
    elapsed === null ||
    (budget.first !== null && firstElapsed === null) ||
    (budget.decode !== null && row.decode === null);
  const verdict = !row.ok ? "error" : late || lateFirst || slowDecode ? "miss" : unknown ? "unknown" : "pass";
  return { ...row, elapsed, firstElapsed, late, lateFirst, slowDecode, verdict } as const;
}

export function scoreRows(run: ServeRun, budget: ServeBudget) {
  const useQueue = budget.includeQueue && serveTraffic(run) === "scheduled" && run.cap !== null;
  if (!run.rows || (budget.includeQueue && !useQueue)) return null;
  return run.rows.map((row) => {
    const score = assess(row, budget);
    const queueLoss =
      useQueue && score.verdict === "miss" && assess(row, { ...budget, includeQueue: false }).verdict === "pass";
    const recoverable =
      score.late &&
      !score.lateFirst &&
      !score.slowDecode &&
      score.elapsed !== null &&
      (budget.first === null || score.firstElapsed !== null) &&
      (budget.decode === null || score.decode !== null);
    return { ...score, queueLoss, recoverAt: recoverable ? Math.ceil(score.elapsed!) : null };
  });
}

type Scored = NonNullable<ReturnType<typeof scoreRows>>[number];
function quantile(sorted: number[], percentile: number, minimum: number) {
  if (sorted.length < minimum) return null;
  const rank = (sorted.length - 1) * percentile;
  const low = sorted[Math.floor(rank)],
    high = sorted[Math.ceil(rank)];
  return low + (high - low) * (rank - Math.floor(rank));
}

export function aggregate(rows: Scored[], requested = rows.length) {
  const durations = rows.flatMap((r) => (r.elapsed === null ? [] : [r.elapsed])).sort((a, b) => a - b);
  const count = (predicate: (row: Scored) => boolean) => rows.filter(predicate).length;
  const opportunities = rows.flatMap((r) => (r.recoverAt === null ? [] : [r.recoverAt])).sort((a, b) => a - b);
  const pass = count((r) => r.verdict === "pass");
  const unknown = count((r) => r.verdict === "unknown");
  return {
    requested,
    pass,
    unknown,
    upper: pass + unknown,
    absent: requested - rows.length,
    errors: count((r) => !r.ok),
    misses: count((r) => r.verdict === "miss"),
    late: count((r) => r.late),
    lateFirst: count((r) => r.lateFirst),
    slowDecode: count((r) => r.slowDecode),
    queueLoss: count((r) => r.queueLoss),
    recoverAt: opportunities[0] ?? null,
    recoverCount: opportunities.filter((t) => t === opportunities[0]).length,
    measured: durations.length,
    peak: durations.at(-1) ?? null,
    p50: quantile(durations, 0.5, 1),
    p95: quantile(durations, 0.95, 20),
    p99: quantile(durations, 0.99, 100),
  };
}
export function replay(run: ServeRun, budget: ServeBudget) {
  const rows = scoreRows(run, budget);
  if (!rows) return null;
  const stats = aggregate(rows, run.requested);
  return { rows, stats, minRps: stats.pass / run.seconds, maxRps: stats.upper / run.seconds };
}

export function byLength(rows: Scored[], axis: "input" | "output", boundary: number) {
  if (!Number.isSafeInteger(boundary) || boundary <= 0 || boundary > 1e8) return null;
  return [
    rows.filter((r) => r[axis] !== null && r[axis] <= boundary),
    rows.filter((r) => r[axis] !== null && r[axis] > boundary),
    rows.filter((r) => r[axis] === null),
  ].map((group) => aggregate(group));
}

export const rowFilters = [
  "all",
  "miss",
  "unknown",
  "error",
  "late",
  "lateFirst",
  "slowDecode",
  "queueLoss",
] as const;
export type RowFilter = (typeof rowFilters)[number];
export function selectRows(
  rows: Scored[],
  filter: RowFilter,
  sort: "request" | "elapsed" | "queue" | "firstElapsed" | "decode",
) {
  const subset = rows.filter(
    (r) =>
      filter === "all" ||
      (filter === "miss" || filter === "unknown" || filter === "error" ? r.verdict === filter : r[filter]),
  );
  if (sort !== "request") subset.sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || a.request - b.request);
  return subset;
}

export function compareServe(a: ServeRun, b: ServeRun, budget: ServeBudget, confirmed: boolean) {
  const reasons: (
    "evidence" | "peak" | "traffic" | "tokenizer" | "backend" | "length" | "coverage" | "confirmation" | "timing" | "same"
  )[] = [];
  const { backend, tokenizer, model } = serveIdentity(a, b);
  if (!backend) reasons.push("backend");
  const bothFailed = !!a.failed && !!b.failed;
  const incompleteEvidence = [a,b].some(run => {
    const groups = failureGroups(run);
    return (run.failed === null && run.completed < run.requested) ||
      !!groups?.unknown || !!groups?.access || !run.completed;
  });
  if (incompleteEvidence || (bothFailed && !!a.failuresByStatus !== !!b.failuresByStatus))
    reasons.push("evidence");
  // Bucket peaks can exceed a concurrency cap when requests take turns in
  // the same second. Only actual overlap of successful spans can disprove it.
  if ([a,b].some(run => run.cap !== null && run.successOverlap !== null && run.successOverlap > run.cap))
    reasons.push("peak");
  if (!tokenizer) reasons.push("tokenizer");
  if (
    a.rate === null ||
    a.rate !== b.rate ||
    a.cap !== b.cap ||
    !a.knownCap ||
    !b.knownCap ||
    a.ramp ||
    b.ramp ||
    (a.rate !== "inf" && (a.burst === null || a.burst !== b.burst))
  )
    reasons.push("traffic");
  const left = replay(a, budget),
    right = replay(b, budget);
  if (!left || !right || left.stats.absent || right.stats.absent || a.requested !== b.requested)
    reasons.push("coverage");
  if (left && right && left.rows.some((r, i) => r.input === null || r.input !== right.rows[i]?.input))
    reasons.push("length");
  if (left?.stats.unknown || right?.stats.unknown) reasons.push("timing");
  if (
    left &&
    right &&
    a.seconds === b.seconds &&
    left.rows.length === right.rows.length &&
    left.rows.every((r, i) => {
      const s = right.rows[i];
      return (
        r.ok === s.ok &&
        r.input === s.input &&
        r.output === s.output &&
        r.queue === s.queue &&
        r.service === s.service &&
        r.first === s.first
      );
    })
  )
    reasons.push("same");
  if (!confirmed) reasons.push("confirmation");
  if (reasons.length > 0 || !left || !right) return { model, reasons, delta: null };
  const changes = left.rows.map((r, index) => {
    const s = right.rows[index];
    return {
      request: r.request,
      before: r.verdict,
      after: s.verdict,
      changed:
        r.verdict === "pass" && s.verdict !== "pass"
          ? "lost"
          : r.verdict !== "pass" && s.verdict === "pass"
            ? "gained"
            : null,
      ms: s.elapsed !== null && r.elapsed !== null ? s.elapsed - r.elapsed : null,
    };
  });
  return {
    model,
    reasons,
    delta: {
      pass: right.stats.pass - left.stats.pass,
      service: b.requestRps - a.requestRps,
      goodput: right.minRps - left.minRps,
      output: b.output - a.output,
      relative: left.minRps > 0 ? (right.minRps - left.minRps) / left.minRps : null,
      gains: changes.filter((r) => r.changed === "gained"),
      losses: changes.filter((r) => r.changed === "lost"),
    },
  };
}

// Standalone observation, never a device receipt or a replayable benchmark.
export function shareServe(
  a: ServeRun,
  b: ServeRun | null,
  budget: ServeBudget,
  confirmed: boolean,
  performance: boolean,
) {
  function portable(run: ServeRun) {
    const trial = replay(run, budget);
    return {
      traffic: serveTraffic(run),
      requested: run.requested,
      completed: run.completed,
      failed: run.failed,
      failureGroups: failureGroups(run),
      failureTotalDerived: run.failuresDerived,
      missing: accounting(run).missing,
      replay: trial
        ? {
            pass: trial.stats.pass,
            unknown: trial.stats.unknown,
            errors: trial.stats.errors,
            misses: trial.stats.misses,
            absent: trial.stats.absent,
            queueLoss: trial.stats.queueLoss,
          }
        : null,
      ...(performance
        ? {
            seconds: run.seconds,
            cap: run.cap,
            rate: run.rate,
            burst: run.burst,
            clocksMs: reportedClocks(run),
            completedRps: run.requestRps,
            observedRps: accounting(run).observedRps,
            failedRps: accounting(run).failedRps,
            bucketRequests: run.peak,
            successfulOverlap: run.successOverlap,
            bucketTokens: run.peakTokens,
            knownCap: run.knownCap,
            outputTps: run.outTps,
            replayRps: trial ? [trial.minRps, trial.maxRps] : null,
          }
        : {}),
    };
  }
  const comparison = b ? compareServe(a, b, budget, confirmed) : null;
  const delta = comparison?.delta;
  return {
    schema: "studio.serve-observation.v1",
    source: "vllm-bench-serve",
    correctness: "unmeasured",
    budgetMs: {
      deadline: budget.deadline,
      first: budget.first,
      decode: budget.decode,
      includeQueue: budget.includeQueue,
    },
    baseline: portable(a),
    candidate: b ? portable(b) : null,
    pair: !comparison
      ? null
      : !delta
        ? { blocked: comparison.reasons }
        : {
            inputsConfirmed: true,
            gained: delta.gains.length,
            lost: delta.losses.length,
            ...(performance ? { replayRpsChange: delta.goodput } : {}),
          },
  };
}
