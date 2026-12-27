import type { DeviceRow } from "./device-breakdown";

type Reading = { count: number; p50: number | null };
export type CacheSide = {
  succeeded: number;
  correct: number;
  correctTimely: number;
  first: Reading;
  total: Reading;
};
export type CacheGroup = { promptTokens: number; hit: CacheSide; miss: CacheSide };
type Known = { kind: "miss" | "partial" | "full"; prompt: number; cached: number };
type Unknown = "missingInput" | "invalidInput" | "zeroInput" | "missingCache" | "invalidCache" | "overInput";

// Each successful request has one outcome. Check the denominator first, so
// an older record missing both counters cannot be charged to two exclusions.
export function counters(row: DeviceRow): Known | Unknown {
  const { promptTokens: prompt, cachedTokens: cached } = row;
  if (prompt == null) return "missingInput";
  if (!Number.isSafeInteger(prompt) || prompt < 0) return "invalidInput";
  if (!prompt) return "zeroInput";
  if (cached == null) return "missingCache";
  if (!Number.isSafeInteger(cached) || cached < 0) return "invalidCache";
  if (cached > prompt) return "overInput";
  return { kind: cached === 0 ? "miss" : cached === prompt ? "full" : "partial", prompt, cached };
}

export function cacheClass(row: DeviceRow): Known["kind"] | "unknown" | "excluded" {
  if (row.status !== "success") return "excluded";
  const result = counters(row);
  return typeof result === "string" ? "unknown" : result.kind;
}

function side() {
  return { succeeded: 0, correct: 0, correctTimely: 0, first: [] as number[], total: [] as number[] };
}
type Samples = ReturnType<typeof side>;

function time(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0;
}

function record(sample: Samples, row: DeviceRow) {
  sample.succeeded++;
  if (row.correct) {
    sample.correct++;
    if (row.timely) sample.correctTimely++;
  }
  // Use the receipt's planned-to-event clock for both measures. A replay
  // or unlabelled legacy stream is not a measurement of first visible text.
  const { plannedMs: start, dispatchedMs: sent, firstDeltaMs: delta, firstVisibleMs: first, endedMs: end } = row;
  if (!time(start) || !time(sent) || !time(end) || start > sent || sent > end) return;
  const totalMs = Math.round((end - start) * 1000) / 1000;
  if (!Number.isFinite(totalMs)) return;
  sample.total.push(totalMs);
  if (
    (row.source === "observed" || row.source === "upstream") &&
    time(delta) && time(first) && sent <= delta && delta <= first && first <= end
  ) sample.first.push(Math.round((first - start) * 1000) / 1000);
}

// Match the nearest-rank convention in device-breakdown. Only sort private
// buffers, never the timeline supplied by the caller.
function reading(values: number[]): Reading {
  const count = values.length;
  values.sort((a, b) => a - b);
  return { count, p50: count ? values[Math.ceil(count / 2) - 1] : null };
}

function summarize({ succeeded, correct, correctTimely, first, total }: Samples): CacheSide {
  return { succeeded, correct, correctTimely, first: reading(first), total: reading(total) };
}

// Input is the full selected window, without warmup or table filters.
// Equal token counts do not imply equal prompts, load or available memory.
export function cacheWindow(rows: DeviceRow[]) {
  const outcomes = { planned: rows.length, unsent: 0, queueFull: 0, failed: 0, timeouts: 0, cancelled: 0, succeeded: 0 };
  const unknown: Record<Unknown, number> = {
    missingInput: 0, invalidInput: 0, zeroInput: 0, missingCache: 0, invalidCache: 0, overInput: 0,
  };
  const counts = { known: 0, miss: 0, partial: 0, full: 0 };
  let promptTokens = 0;
  let cachedTokens = 0;
  const buckets = new Map<number, { hit: Samples; miss: Samples }>();
  for (const row of rows) {
    if (row.status !== "success") {
      if (row.status === "queue-full" || row.status === "unsent") {
        outcomes.unsent++;
        if (row.status === "queue-full") outcomes.queueFull++;
      } else if (row.status === "cancelled") outcomes.cancelled++;
      else if (row.status === "timeout") outcomes.timeouts++;
      else outcomes.failed++;
      continue;
    }
    outcomes.succeeded++;
    const result = counters(row);
    if (typeof result === "string") {
      unknown[result]++;
      continue;
    }
    counts.known++;
    counts[result.kind]++;
    promptTokens += result.prompt;
    cachedTokens += result.cached;
    let bucket = buckets.get(result.prompt);
    if (!bucket) {
      bucket = { hit: side(), miss: side() };
      buckets.set(result.prompt, bucket);
    }
    record(result.kind === "miss" ? bucket.miss : bucket.hit, row);
  }

  const groups: CacheGroup[] = [];
  let matched = 0;
  for (const [length, { hit, miss }] of buckets) {
    if (!hit.succeeded || !miss.succeeded) continue;
    matched += hit.succeeded + miss.succeeded;
    groups.push({ promptTokens: length, hit: summarize(hit), miss: summarize(miss) });
  }
  groups.sort((a, b) => a.promptTokens - b.promptTokens);
  const safe = counts.known > 0 && Number.isSafeInteger(promptTokens) && Number.isSafeInteger(cachedTokens);
  return {
    ...outcomes,
    ...unknown,
    ...counts,
    coverage: outcomes.succeeded ? counts.known / outcomes.succeeded : null,
    promptTokens: safe ? promptTokens : null,
    cachedTokens: safe ? cachedTokens : null,
    weightedShare: safe ? cachedTokens / promptTokens : null,
    matched,
    groups,
  };
}

export type CacheWindow = ReturnType<typeof cacheWindow>;
