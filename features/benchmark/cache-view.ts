import type { DeviceRow } from "./device-breakdown";
import { cacheClass, type CacheGroup, type CacheWindow } from "./device-cache";

export const slices = ["all", "hit", "miss", "full", "partial", "unknown"] as const;
export type CacheSlice = (typeof slices)[number];

// This selection is for browsing individual successful responses. It never
// removes observations from the same-length reference pair or the export.
export function cacheSelection(rows: DeviceRow[], slice: CacheSlice) {
  const selected = rows.filter((row) => {
    const kind = cacheClass(row);
    if (kind === "excluded") return false;
    return slice === "all" || slice === kind || (slice === "hit" && (kind === "partial" || kind === "full"));
  });
  const known = selected.filter((row) => cacheClass(row) !== "unknown");
  const input = known.reduce((sum, row) => sum + row.promptTokens!, 0);
  const cached = known.reduce((sum, row) => sum + row.cachedTokens!, 0);
  const measurable = known.length > 0 && Number.isSafeInteger(input) && Number.isSafeInteger(cached);
  return {
    count: selected.length,
    reported: known.length,
    input: measurable ? input : null,
    cached: measurable ? cached : null,
    uncached: measurable ? input - cached : null,
    onTime: selected.filter((row) => row.timely && row.correct).length,
  };
}

export function cacheDelta(group: CacheGroup, metric: "first" | "total") {
  const { hit, miss } = group;
  const a = hit[metric].p50,
    b = miss[metric].p50;
  return a == null || b == null ? null : Math.round((a - b) * 1000) / 1000 || 0;
}

export function cacheShare(w: CacheWindow) {
  // Deliberately independent of the current filter. No length histogram, raw
  // token counts, per-request timing, identity or actual output is forwarded.
  return {
    schema: "first-llm-studio.prompt-cache.v1",
    scope: "window",
    planned: w.planned,
    succeeded: w.succeeded,
    known: w.known,
    full: w.full,
    partial: w.partial,
    miss: w.miss,
    unknown: w.succeeded - w.known,
    matched: w.matched,
    pairedLengths: w.groups.length,
  };
}
