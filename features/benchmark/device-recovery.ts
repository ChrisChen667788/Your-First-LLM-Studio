import { cacheClass } from "./device-cache";
import type { DeviceRow } from "./device-breakdown";
import type { Receipt, Stage } from "./device-receipt";

type Slot = { level: number; window: number; rate: number | null; index: number; stage?: Stage };
export function recoverySlots(r: Receipt): Slot[] {
  const { recipe } = r;
  const levels = recipe.levels.map((level) => ({ level, rate: null as number | null }));
  if (recipe.rate !== null) levels.push({ level: recipe.levels[recipe.levels.length - 1], rate: recipe.rate });
  return levels.flatMap(({ level, rate }, lane) =>
    Array.from({ length: recipe.windows }, (_, n) => {
      const index = lane * recipe.windows + n;
      return { level, rate, window: n + 1, index, stage: r.stages[index] };
    }),
  );
}
export function recoverySummary(r: Receipt) {
  const slots = recoverySlots(r);
  const totals = { success: 0, unsuccessful: 0, unsent: 0, unopened: 0 };
  let last = -1,
    interrupted = -1;
  for (const { stage: s, index } of slots) {
    if (!s) {
      totals.unopened += r.recipe.requests;
      continue;
    }
    if (s.incomplete) interrupted = index;
    else last = index;
    totals.success += s.succeeded;
    totals.unsuccessful += s.cancelled + s.failed + s.timeouts;
    totals.unsent += s.unsent;
  }
  const planned = slots.length * r.recipe.requests;
  const discrepancy = planned - Object.values(totals).reduce((a, b) => a + b, 0);
  const end = slots[interrupted]?.stage;
  // An aborted fetch need not have stopped work on the inference server.
  // Never impute outstanding requests from cancellation or timeout totals.
  return {
    slots,
    totals,
    planned,
    discrepancy,
    last,
    interrupted,
    inFlight: end?.inFlightAtStop ?? null,
    cancelled: end?.cancelled ?? null,
    unknownStop: end?.serverCancellationUnknown ?? null,
  };
}
export function windowEvidence(stage: Stage | undefined) {
  if (!stage) return { state: "unopened", reasons: ["unopened"], quality: null, elapsed: null, first: null } as const;
  if (stage.incomplete)
    return { state: "partial", reasons: ["partial"], quality: null, elapsed: null, first: null } as const;
  const reasons: ("empty" | "unsourced" | "no-first" | "missing-first" | "underfilled")[] = [];
  if (!stage.succeeded) reasons.push("empty");
  if (!stage.sources) reasons.push("unsourced");
  else if (!stage.firstVisibleCount) reasons.push("no-first");
  else if (stage.firstVisibleCount !== stage.succeeded) reasons.push("missing-first");
  if (stage.mode === "closed" && stage.maxInFlight < stage.level) reasons.push("underfilled");
  return {
    state: "complete",
    reasons,
    quality: { onTime: stage.correctTimely, planned: stage.planned },
    elapsed: { count: stage.succeeded, median: stage.p50Ms },
    first: {
      count: stage.sources ? stage.firstVisibleCount : 0,
      median: stage.sources ? stage.firstVisibleP50Ms : null,
    },
  } as const;
}

function firstTime(r: DeviceRow) {
  if (
    r.status !== "success" ||
    (r.source !== "observed" && r.source !== "upstream") ||
    r.plannedMs === null ||
    r.dispatchedMs === null ||
    r.firstDeltaMs === null ||
    r.firstVisibleMs === null ||
    r.endedMs === null ||
    !(
      r.plannedMs <= r.dispatchedMs &&
      r.dispatchedMs <= r.firstDeltaMs &&
      r.firstDeltaMs <= r.firstVisibleMs &&
      r.firstVisibleMs <= r.endedMs
    )
  )
    return null;
  return Math.round((r.firstVisibleMs - r.plannedMs) * 1000) / 1000;
}
export function startupReview(report: Receipt, rows?: DeviceRow[]) {
  const stage = report.stages[0];
  const source = stage && !stage.incomplete ? rows : undefined;
  // Slot zero is fixed even when the client reports an early failure.
  const head = source?.[0];
  const first = head?.index === 0 ? firstTime(head) : null;
  const rest = (source ?? []).slice(1).filter((r) => r.source === head?.source);
  const timings = rest
    .flatMap((r) => {
      const ms = firstTime(r);
      return ms === null ? [] : [ms];
    })
    .sort((a, b) => a - b);
  const other = timings[Math.ceil(timings.length / 2) - 1] ?? null;
  const prompts = source?.map((r) => r.promptTokens);
  const counts = prompts?.filter((n): n is number => n != null) ?? [];
  const input = counts.some((n) => n !== counts[0])
    ? "different"
    : counts.length && counts.length === prompts?.length && counts.length > 1
      ? "equal"
      : "unknown";
  const reported = source?.filter((r) => ["full", "partial", "miss"].includes(cacheClass(r))) ?? [];
  const reheated = reported.filter((r) => cacheClass(r) !== "miss").length;
  const before = report.residency?.before;
  const after = report.residency?.after;
  return {
    wait: report.warmup.elapsedMs,
    load: report.warmup.loadMs ?? null,
    success: report.warmup.status === "success",
    before: before?.status ?? report.residencyBeforeWarmup ?? "unknown",
    after: after?.status ?? "unknown",
    beforeIdentity: before?.identity ?? (report.residencyBeforeWarmup === "resident" ? "digest" : "none"),
    afterIdentity: after?.identity ?? "none",
    otherModelsDelta: before?.others != null && after?.others != null ? after.others - before.others : null,
    reason: !stage
      ? "unopened"
      : stage.incomplete
        ? "partial"
        : !source
          ? "details"
          : head?.status !== "success"
            ? "failed"
            : first === null
              ? "clock"
              : other === null
                ? "tooFew"
                : null,
    observed: source?.length ?? 0,
    known: reported.length,
    hits: reheated,
    input,
    first,
    other,
    difference: first === null || other === null ? null : Math.round((first - other) * 1000) / 1000 || 0,
    valid: timings.length,
    rest: Math.max(0, (source?.length ?? 0) - 1),
  } as const;
}

// This preview contains no per-request or machine metadata and cannot be
// imported as a measurement. Reasons refer only to reviewable observations.
export function recoveryExport(r: Receipt) {
  const { slots, totals, discrepancy } = recoverySummary(r);
  return {
    schema: "first-llm-studio.window-review.v1",
    scope: "single-run",
    totals,
    discrepancy,
    windows: slots.map(({ stage }, i) => {
      const evidence = windowEvidence(stage);
      return {
        position: i + 1,
        state: evidence.state,
        reasons: evidence.reasons,
        review: discrepancy
          ? []
          : evidence.state === "complete"
            ? [
                "counts",
                ...(evidence.elapsed.count ? ["elapsed"] : []),
                ...(evidence.first.count ? ["first-visible"] : []),
              ]
            : evidence.state === "partial"
              ? ["individual-only"]
              : [],
      };
    }),
  };
}
type PairSlot = { a?: Slot; b?: Slot; key: string };
type Conclusion = "unknown" | "different" | "equal";
const canCompare = (x: unknown, y: unknown): Conclusion =>
  x == null || y == null ? "unknown" : x === y ? "equal" : "different";
function residence(r: Receipt) {
  const s = startupReview(r);
  return s.beforeIdentity === "name" ||
    s.afterIdentity === "name" ||
    [s.before, s.after].some((v) => v !== "resident" && v !== "not-resident")
    ? null
    : [s.before, s.beforeIdentity, s.after, s.afterIdentity].join("/");
}
function warmCache(r: Receipt) {
  const w = r.warmup;
  if (
    !w.correct ||
    w.status !== "success" ||
    w.cachedTokens == null ||
    w.promptTokens == null ||
    w.promptTokens <= 0 ||
    w.cachedTokens > w.promptTokens
  )
    return null;
  return [w.promptTokens, w.cachedTokens].join("/");
}
export function streamSource(s?: Stage) {
  if (!s?.sources || !s.succeeded || s.incomplete) return null;
  return (["observed", "upstream", "replay", "non-stream"] as const).filter((k) => s.sources![k] > 0).join("/");
}
export function windowPair(a: Receipt, b: Receipt) {
  const identical = a.runId === b.runId;
  const sameRecipe = a.recipeSha256 === b.recipeSha256;
  const map = new Map<string, PairSlot>();
  for (const side of ["a", "b"] as const) {
    for (const slot of recoverySlots(side === "a" ? a : b)) {
      const key = [slot.level, slot.rate ?? "fixed", slot.window].join(".");
      const previous = map.get(key) ?? { key };
      map.set(key, { ...previous, [side]: slot });
    }
  }
  const slots = Array.from(map.values()).map(({ key, a, b }) => {
    const completeA = !!a?.stage && !a.stage.incomplete,
      completeB = !!b?.stage && !b.stage.incomplete;
    const mode = completeA && completeB ? "both" : completeA ? "a" : completeB ? "b" : "neither";
    return { key, a, b, mode, source: canCompare(streamSource(a?.stage), streamSource(b?.stage)) } as const;
  });
  return {
    identical,
    sameRecipe,
    slots,
    both: slots.filter((s) => s.mode === "both").length,
    onlyA: slots.filter((s) => s.mode === "a").length,
    onlyB: slots.filter((s) => s.mode === "b").length,
    residency: canCompare(residence(a), residence(b)),
    cache: canCompare(warmCache(a), warmCache(b)),
    sensor: canCompare(a.pressure?.sensor, b.pressure?.sensor),
  };
}
