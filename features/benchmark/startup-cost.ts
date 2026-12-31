import { parseDeviceReceipt, type Receipt } from "./device-receipt";
import { publicTasks } from "./device-tasks";
import { compareStartup } from "./startup-check";
import { startupPair, type PairIssue, type StartupPair } from "./startup-pairs";

export type CostIssue = PairIssue | "duplicateArtifact" | "engine" | "input";
export type Goal = "total" | "first";
type Times = { cold: number; warm: number };
type Comparison = { base: Times; candidate: Times };

function quality(receipt: Receipt) {
  const w = receipt.warmup,
    stage = receipt.stages[0];
  return {
    probe: !w.correct ? ("wrong" as const) : w.timely ? ("pass" as const) : ("late" as const),
    firstWindow: { passed: stage.correctTimely, planned: stage.planned },
  };
}
function qualityCheck(a: Receipt, b: Receipt) {
  const base = quality(a),
    candidate = quality(b);
  return {
    base,
    candidate,
    review: candidate.probe !== "pass" || candidate.firstWindow.passed < base.firstWindow.passed,
  };
}

// Optional CLI clock fields exist in full v2 summaries. Accept earlier
// summaries without them, but reject contradictions between available clocks.
type ProbeClock = Receipt["warmup"] &
  Partial<
    Record<"plannedMs" | "enqueuedMs" | "dispatchedMs" | "endedMs" | "queueMs" | "serviceMs", number | null>
  >;
const micros = (ms: number) => Math.round(ms * 1000);
function validClock(w: ProbeClock, recipe: Receipt["recipe"]) {
  const elapsed = w.elapsedMs;
  if (elapsed == null || elapsed < 0.001 || elapsed > recipe.maxSeconds * 1000) return false;
  if ((w.plannedMs ?? 0) !== 0 || (w.enqueuedMs ?? 0) !== 0) return false;
  const onTime = elapsed <= recipe.deadlineMs;
  if (w.timely !== onTime || (w.firstVisibleMs != null && w.firstVisibleMs < 0.001)) return false;
  const end = w.endedMs ?? elapsed;
  if (Math.abs(micros(end) - micros(elapsed)) > 1) return false;
  const dispatch = w.dispatchedMs ?? w.queueMs;
  if (dispatch != null && (dispatch > end || dispatch > elapsed)) return false;
  if (w.queueMs != null && Math.abs(micros(w.queueMs) - micros(dispatch!)) > 1) return false;
  if (
    w.serviceMs != null &&
    (micros(w.serviceMs) > micros(end) + 1 ||
      (dispatch != null && Math.abs(micros(end) - micros(dispatch) - micros(w.serviceMs)) > 1))
  )
    return false;
  if (
    w.firstDeltaMs != null &&
    (w.firstDeltaMs > end ||
      (dispatch != null && w.firstDeltaMs < dispatch) ||
      (w.serviceMs != null && micros(end) - micros(w.firstDeltaMs) > micros(w.serviceMs) + 1))
  )
    return false;
  return w.firstVisibleMs == null || w.firstVisibleMs <= end;
}

function align(base: StartupPair, candidate: StartupPair) {
  const a = base.cold,
    b = candidate.cold;
  const receipts = [a, base.warm, b, candidate.warm];
  if (new Set(receipts.map((r) => r.runId)).size !== 4) return { issue: "same" } as const;
  const finished = (pair: StartupPair) => Date.parse(pair.warm.startedAt) + pair.warm.elapsedMs;
  if (finished(base) > Date.parse(b.startedAt) && finished(candidate) > Date.parse(a.startedAt))
    return { issue: "overlap" } as const;

  if (a.artifact?.status !== "catalog-match" || b.artifact?.status !== "catalog-match")
    return { issue: "model" } as const;
  if (a.artifact.digest === b.artifact.digest) return { issue: "duplicateArtifact" } as const;
  if (a.artifact.version !== b.artifact.version) return { issue: "engine" } as const;
  if (compareStartup(a, b).scope.host !== "same") return { issue: "host" } as const;
  if (a.recipeSha256 !== b.recipeSha256 || JSON.stringify(a.recipe) !== JSON.stringify(b.recipe))
    return { issue: "recipe" } as const;
  if (a.pressure?.sensor !== b.pressure?.sensor) return { issue: "pressure" } as const;
  if (a.residency?.before.others !== b.residency?.before.others) return { issue: "others" } as const;

  // Token counts may differ across tokenizers. Verify the public prompt itself instead.
  const prompt = publicTasks(a.recipe)[0].prompt;
  const chars = Array.from(prompt).length,
    bytes = new TextEncoder().encode(prompt).length;
  for (const r of receipts) {
    const w = r.warmup;
    if (w.inputChars !== chars || w.inputBytes !== bytes || w.thinkingRequested !== false)
      return { issue: "input" } as const;
    if (!validClock(w, r.recipe)) return { issue: "clock" } as const;
  }
  const comparable = receipts.every(
    ({ warmup: w }) =>
      w.source === a.warmup.source && w.transport != null && w.transport === a.warmup.transport,
  );
  function times({ metrics }: StartupPair, goal: Goal): Times | null {
    const { cold, warm, delta } = metrics[goal];
    return cold == null || warm == null || delta == null ? null : { cold, warm };
  }
  const firstBase = times(base, "first"),
    firstCandidate = times(candidate, "first");
  return {
    report: {
      sameName: a.modelHash === b.modelHash,
      quantization: { base: a.artifact.quantization, candidate: b.artifact.quantization },
      deadlineMs: a.recipe.deadlineMs,
      total: { base: times(base, "total")!, candidate: times(candidate, "total")! },
      first: comparable && firstBase && firstCandidate ? { base: firstBase, candidate: firstCandidate } : null,
      quality: { cold: qualityCheck(a, b), warm: qualityCheck(base.warm, candidate.warm) },
    },
  } as const;
}

export type CostReport = NonNullable<ReturnType<typeof align>["report"]>;
export async function readCostCandidate(
  base: StartupPair,
  files: File[],
): Promise<{ issue: CostIssue } | { report: CostReport }> {
  if (files.length !== 2) return { issue: "count" };
  try {
    const [left, right] = await Promise.all(files.map(parseDeviceReceipt));
    const next = startupPair(left, right);
    if ("issue" in next) return next;
    return align(base, next.pair);
  } catch {
    return { issue: "invalid" };
  }
}

export function costDelta(a: number, b: number) {
  return (micros(b) - micros(a)) / 1000;
}
function weighted(t: Times, requests: number, cold: number) {
  return cold * micros(t.cold) + (requests - cold) * micros(t.warm);
}

// The difference is affine in cold starts. Work in microseconds so an integer
// break-even point cannot drift into the faster or slower interval.
function intervals(times: Comparison, requests: number) {
  const gap = (n: number) => weighted(times.candidate, requests, n) - weighted(times.base, requests, n);
  const offset = gap(0),
    slope = gap(1) - offset;
  const starts = new Set([0]);
  if (slope) {
    const boundary = -offset / slope;
    if (boundary > 0 && boundary <= requests) starts.add(Math.ceil(boundary));
    if (Number.isInteger(boundary) && boundary >= 0 && boundary < requests) starts.add(boundary + 1);
  }
  const cuts = [...starts].sort((a, b) => a - b);
  return cuts.map((from, i) => ({
    from,
    to: (cuts[i + 1] ?? requests + 1) - 1,
    outcome: gap(from) < 0 ? ("less" as const) : gap(from) > 0 ? ("more" as const) : ("tie" as const),
  }));
}

export function dailyWait(report: CostReport, goal: Goal, total: string, cold: string) {
  const times = report[goal];
  if (!times) return { issue: "unavailable" } as const;
  if (!/^[1-9]\d{0,4}$/.test(total) || Number(total) > 10000) return { issue: "requests" } as const;
  if (!/^(0|[1-9]\d{0,4})$/.test(cold) || Number(cold) > Number(total)) return { issue: "cold" } as const;
  const requests = Number(total),
    starts = Number(cold);
  const base = weighted(times.base, requests, starts),
    candidate = weighted(times.candidate, requests, starts);
  // A short first-text wait cannot tell us if all requests finish today.
  const dayMs = 86_400_000;
  const completion = (side: Times) => {
    const totalMs = weighted(side, requests, starts) / 1000;
    return { totalMs, exceedsDay: totalMs > dayMs };
  };
  return {
    estimate: {
      completion: { base: completion(report.total.base), candidate: completion(report.total.candidate) },
      goal,
      requests,
      cold: starts,
      warm: requests - starts,
      baseMs: base / 1000,
      candidateMs: candidate / 1000,
      candidateMinusBaseMs: (candidate - base) / 1000,
      coldStartRanges: intervals(times, requests),
    },
  } as const;
}

export function shareDailyWait(
  report: CostReport,
  estimate: NonNullable<ReturnType<typeof dailyWait>["estimate"]>,
) {
  return {
    schema: "studio.daily-wait.v1",
    method: "single-probe-per-state-serial-estimate",
    deadlineMs: report.deadlineMs,
    quality: report.quality,
    probeMs: report[estimate.goal],
    estimate,
  };
}
