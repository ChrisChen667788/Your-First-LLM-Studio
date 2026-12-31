import { inputBand } from "./portable-durations";
import type { PortableSide } from "./portable-types";

// One frozen scope at a time. Only client instants share the clock origin.
// Upstream and manual are durations. Cache refers to whole-answer reuse.
export type WaitRun = {
  side: PortableSide;
  line: number;
  critical: boolean;
  digest: string;
  clock: string;
  request: string;
  started: number;
  sent?: number | null;
  firstByte?: number | null;
  reasoning?: number | null;
  reasoningLine?: number | null;
  visible?: number | null;
  visibleLine?: number | null;
  ended?: number | null;
  preflight: boolean;
  cache: "fresh" | "hit" | "unknown";
  upstream?: number | null;
  queue?: number | null;
  manual?: number | null;
  input?: number | null;
  pass: boolean;
  repaired: boolean;
  complete: boolean;
  status: string;
};

export type WaitTask = {
  side: PortableSide;
  line: number;
  critical: boolean;
  runs: WaitRun[];
  first?: number;
  firstUsable?: number;
  usable?: number;
  repaired?: number;
  elapsed?: number;
  active?: number;
  manual?: number;
  failed?: number;
  onTime: "yes" | "no" | "unknown";
  action: "logs" | "retry" | "none";
  slowCritical: boolean;
  conflict: boolean;
};
export type WaitTotals = {
  total: number;
  lower: number;
  upper: number;
  passed: number;
  failed: number;
  repaired: number;
  fresh: number;
  hit: number;
  unknown: number;
  preflight: number;
};
export type WaitAnalysis = {
  rows: WaitTask[];
  A: WaitTotals;
  B: WaitTotals;
  pairs: number;
  delta?: number;
  duplicates: number;
  conflicts: number;
  slowest?: { line: number; A: WaitTotals; B: WaitTotals };
};

const passed = (r: WaitRun) => !r.preflight && r.complete && r.pass;
const fixed = (r: WaitRun) => !r.preflight && r.complete && !r.pass && r.repaired;
const valid = (n: number) => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;

// Preserve all disputed evidence for inspection. Never let a later file overwrite
// a prior measurement or reassign a response to a different side.
function groupRuns(runs: readonly WaitRun[]) {
  const byRequest = new Map<string, WaitRun>();
  const byDigest = new Map<string, WaitRun>();
  const disputed = new Set<WaitRun>();
  const groups = new Map<string, WaitRun[]>();
  let duplicates = 0;
  function signature(r: WaitRun) {
    return JSON.stringify([
      r.side,
      r.line,
      r.critical,
      r.digest,
      r.clock,
      r.started,
      r.sent,
      r.firstByte,
      r.reasoning,
      r.reasoningLine,
      r.visible,
      r.visibleLine,
      r.ended,
      r.preflight,
      r.cache,
      r.upstream,
      r.queue,
      r.manual,
      r.input,
      r.pass,
      r.repaired,
      r.complete,
      r.status,
    ]);
  }
  for (const run of runs) {
    const request = byRequest.get(run.request);
    // Blocked requests and timeouts without any response have the same empty log.
    const empty = run.preflight || run.status === "timeout";
    const copy = empty ? undefined : byDigest.get(run.digest);
    const existing = request ?? copy;
    if (existing && (!copy || copy === existing) && signature(existing) === signature(run)) {
      byRequest.set(run.request, existing);
      duplicates++;
      continue;
    }
    for (const prior of [request, copy]) {
      if (prior) {
        disputed.add(prior);
        disputed.add(run);
      }
    }
    if (!request) byRequest.set(run.request, run);
    if (!copy && !empty) byDigest.set(run.digest, run);
    const key = run.side + run.line;
    const group = groups.get(key) ?? [];
    group.push(run);
    groups.set(key, group);
  }
  return { groups, disputed, duplicates };
}

function validRun(r: WaitRun) {
  if (!r.clock || !r.request || !valid(r.started)) return false;
  let prior = r.started;
  for (const t of [r.sent, r.firstByte, r.visible, r.ended]) {
    if (t == null) continue;
    if (!valid(t) || t < prior) return false;
    prior = t;
  }
  return r.manual == null || (valid(r.manual) && (r.ended == null || valid(r.ended + r.manual)));
}

// Input is ordered by start on one clock. A missing end gives no duration.
function union(runs: WaitRun[]) {
  if (!runs.length) return;
  let stop = 0,
    ms = 0;
  for (const r of runs) {
    if (r.ended == null) return;
    ms += Math.max(0, r.ended - Math.max(stop, r.started));
    stop = Math.max(stop, r.ended);
  }
  return ms;
}

function task(runs: WaitRun[], disputed: Set<WaitRun>, firstLimit: number, finishLimit: number): WaitTask {
  const { side, line, clock, critical } = runs[0];
  const conflict = runs.some((r) => disputed.has(r) || !validRun(r) || r.clock !== clock || r.critical !== critical);
  const successes = runs.filter(passed);
  const row: WaitTask = {
    side,
    line,
    critical,
    runs,
    conflict,
    onTime: successes.length ? "unknown" : "no",
    action: "logs",
    slowCritical: false,
  };
  if (conflict) return row;
  runs.sort((a, b) => a.started - b.started || a.request.localeCompare(b.request));
  const origin = runs[0].started;
  const failures = runs.filter((r) => !passed(r));
  row.active = union(runs);
  row.failed = union(failures);
  if (row.active !== undefined) row.elapsed = Math.max(...runs.map((r) => r.ended!)) - origin;
  row.slowCritical =
    critical &&
    failures.some(
      (r) =>
        (r.visible != null && r.visible - origin > firstLimit) || (r.ended != null && r.ended - origin > finishLimit),
    );

  const visible = runs.filter((r) => r.visible != null || r.visibleLine != null || r.complete);
  if (visible.length && visible.every((r) => r.visible != null))
    row.first = Math.min(...visible.map((r) => r.visible!)) - origin;
  if (successes.length && successes.every((r) => r.ended != null)) {
    const first = successes.sort((a, b) => a.ended! - b.ended! || (a.visible ?? Infinity) - (b.visible ?? Infinity))[0];
    row.usable = first.ended! - origin;
    if (first.visible != null) row.firstUsable = first.visible - origin;
  }
  const repairs = runs.filter(fixed);
  if (repairs.length && repairs.every((r) => r.ended != null && r.manual != null)) {
    const finish = (r: WaitRun) => r.ended! + r.manual!;
    const first = repairs.reduce((a, b) => (finish(a) < finish(b) ? a : b));
    row.repaired = finish(first) - origin;
    row.manual = first.manual!;
  }

  // Both deadlines must be satisfied by one original answer. Early text on
  // a failed request cannot rescue a late first character on a retry.
  const within = (r: WaitRun) => {
    // A timestamp gap does not erase an already observed deadline miss.
    const earliestText = r.visible ?? r.firstByte ?? r.sent ?? r.started;
    return earliestText - origin <= firstLimit && (r.ended ?? earliestText) - origin <= finishLimit;
  };
  if (successes.some((r) => within(r) && r.ended != null && r.visible != null)) row.onTime = "yes";
  else if (!successes.some(within)) row.onTime = "no";

  const missing = runs.some(
    (r) =>
      r.ended == null ||
      r.status === "timeout" ||
      r.status === "interrupted" ||
      (!r.preflight && (r.cache !== "fresh" || r.input == null)) ||
      ((r.complete || r.visibleLine != null) && r.visible == null) ||
      (fixed(r) && r.manual == null),
  );
  if (!missing && !runs.some((r) => r.preflight)) row.action = successes.length ? "none" : "retry";
  return row;
}

function totals(rows: WaitTask[], disputed: Set<WaitRun>): WaitTotals {
  const passedTasks = rows.filter((r) => r.runs.some(passed)).length;
  // Separate clocks still allow counting individual requests, never a span.
  const attempts = rows.flatMap((r) => r.runs).filter((r) => !disputed.has(r) && validRun(r));
  const count = (kind: WaitRun["cache"]) => attempts.filter((r) => !r.preflight && r.cache === kind).length;
  return {
    total: rows.length,
    lower: rows.filter((r) => r.onTime === "yes").length,
    upper: rows.filter((r) => r.onTime !== "no").length,
    passed: passedTasks,
    failed: rows.length - passedTasks,
    repaired: rows.filter((r) => r.runs.some(fixed)).length,
    fresh: count("fresh"),
    hit: count("hit"),
    unknown: count("unknown"),
    preflight: attempts.filter((r) => r.preflight).length,
  };
}

function comparable(row: WaitTask) {
  if (row.usable === undefined || row.conflict) return;
  const bands = new Set(
    row.runs.map((r) => (!r.preflight && r.cache === "fresh" && r.input != null ? inputBand(r.input) : undefined)),
  );
  if (bands.size === 1) return [...bands][0];
}

export function analyzeWait(runs: readonly WaitRun[], firstLimit: number, finishLimit: number): WaitAnalysis {
  if (!valid(firstLimit) || !valid(finishLimit)) throw new RangeError("deadline");
  const { groups, disputed, duplicates } = groupRuns(runs);
  const rows = [...groups.values()]
    .map((g) => task(g, disputed, firstLimit, finishLimit))
    .sort((x, y) => x.line - y.line || x.side.localeCompare(y.side));
  const A = rows.filter((r) => r.side === "A");
  const B = rows.filter((r) => r.side === "B");
  const other = new Map(B.map((r) => [r.line, r]));
  const differences: number[] = [];
  for (const left of A) {
    const right = other.get(left.line);
    const band = comparable(left);
    if (right && band && band === comparable(right)) differences.push(right.usable! - left.usable!);
  }
  // One question removed on both sides, including unsuccessful waits.
  const slow = rows.filter((r) => r.elapsed !== undefined).sort((a, b) => b.elapsed! - a.elapsed!)[0];
  return {
    rows,
    A: totals(A, disputed),
    B: totals(B, disputed),
    duplicates,
    conflicts: rows.filter((r) => r.conflict).length,
    pairs: differences.length,
    delta: differences.length ? differences.reduce((sum, n) => sum + n / differences.length, 0) : undefined,
    slowest: slow && {
      line: slow.line,
      A: totals(
        A.filter((r) => r.line !== slow.line),
        disputed,
      ),
      B: totals(
        B.filter((r) => r.line !== slow.line),
        disputed,
      ),
    },
  };
}

// No rows, timing values, trial identifiers, hashes or labels in shared data.
export function waitSummary(
  { A, B, pairs, duplicates, conflicts }: WaitAnalysis,
  scope?: Record<PortableSide, readonly number[]>,
) {
  function counts(
    { total, lower, upper, passed, failed, repaired, fresh, hit, unknown, preflight }: WaitTotals,
    side: PortableSide,
  ) {
    const missing = scope ? Math.max(0, scope[side].length - total) : 0;
    return {
      total: total + missing,
      ...(scope ? { timed: total, missing, attempts: fresh + hit + unknown + preflight } : {}),
      lower,
      upper: upper + missing,
      passed,
      failed,
      repaired,
      fresh,
      hit,
      unknown,
      preflight,
    };
  }
  return JSON.stringify(
    { format: "studio.wait-counts.v1", A: counts(A, "A"), B: counts(B, "B"), pairs, duplicates, conflicts },
    null,
    2,
  );
}
