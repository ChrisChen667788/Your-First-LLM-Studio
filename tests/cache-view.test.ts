import assert from "node:assert/strict";
import test from "node:test";
import { cacheWindow } from "@/features/benchmark/device-cache";
import { cacheDelta, cacheSelection, cacheShare, slices } from "@/features/benchmark/cache-view";
import type { DeviceRow } from "@/features/benchmark/device-breakdown";

function row(cachedTokens: number | null, overrides: Partial<DeviceRow> = {}): DeviceRow {
  return {
    index: 321,
    promptTokens: 512,
    cachedTokens,
    status: "success",
    plannedMs: 10,
    dispatchedMs: 13,
    firstDeltaMs: 14,
    firstVisibleMs: 21,
    endedMs: 50,
    source: "observed",
    correct: true,
    timely: true,
    ...overrides,
  };
}
test("36 · selection partitions successful rows, leaving missing counters distinct from misses", () => {
  const rows = [row(512), row(12), row(0), row(null), row(8, { status: "timeout" }), row(513)];
  assert.deepEqual(
    slices.map((k) => cacheSelection(rows, k).count),
    [5, 2, 1, 1, 1, 2],
  );
  assert.equal(cacheSelection(rows, "unknown").cached, null);
  assert.equal(cacheSelection(rows, "miss").cached, 0);
  assert.equal(cacheSelection(rows, "miss").uncached, 512);
  assert.equal(cacheSelection(rows, "full").uncached, 0);
});
test("37 · totals exclude unknown counts while quality includes all selected successful responses", () => {
  const rows = [row(20), row(0, { timely: false }), row(null), row(15, { correct: false })];
  assert.deepEqual(cacheSelection(rows, "all"), {
    count: 4,
    reported: 3,
    input: 1536,
    cached: 35,
    uncached: 1501,
    onTime: 2,
  });
  assert.equal(cacheSelection(rows, "hit").onTime, 1);
  assert.equal(cacheSelection([row(4, { promptTokens: Number.MAX_SAFE_INTEGER }), row(16)], "hit").input, null);
  assert.equal(cacheSelection(rows, "full").uncached, null);
});
test("38 · differences retain direction, zero and missing clock values across equal lengths", () => {
  const w = cacheWindow([
    row(0),
    row(2, { firstVisibleMs: 16.25, endedMs: 57 }),
    row(1, { promptTokens: 64, source: "replay" }),
    row(0, { promptTokens: 64 }),
  ]);
  const [a, b] = w.groups;
  assert.equal(cacheDelta(a, "first"), null);
  assert.equal(cacheDelta(a, "total"), 0);
  assert.equal(cacheDelta(b, "first"), -4.75);
  assert.equal(cacheDelta(b, "total"), 7);
});
test("39 · exported counts cannot change with filtering and do not include lengths, answers or times", () => {
  const rows = [row(100, { answer: "private" }), row(0), row(null)];
  const w = cacheWindow(rows);
  const share = cacheShare(w);
  assert.deepEqual(share, {
    schema: "first-llm-studio.prompt-cache.v1",
    scope: "window",
    planned: 3,
    succeeded: 3,
    known: 2,
    full: 0,
    partial: 1,
    miss: 1,
    unknown: 1,
    matched: 2,
    pairedLengths: 1,
  });
  cacheSelection(rows, "unknown");
  assert.deepEqual(cacheShare(cacheWindow(rows)), share);
  assert.doesNotMatch(JSON.stringify(share), /private|321|512|100|firstVisible|elapsed/);
});
