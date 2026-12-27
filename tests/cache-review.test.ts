import assert from "node:assert/strict";
import test from "node:test";
import {
  cachePairs,
  dispatchReview,
  pairedTiming,
  referenceWindows,
  type ReviewProps,
} from "../features/benchmark/cache-review";
import type { DeviceRow } from "../features/benchmark/device-breakdown";
import type { Receipt } from "../features/benchmark/device-receipt";

function row(index: number, fields: Partial<DeviceRow> = {}): DeviceRow {
  const t = index * 100;
  return {
    index,
    status: "success",
    correct: true,
    timely: true,
    plannedMs: t,
    dispatchedMs: t + 1,
    firstDeltaMs: t + 2,
    firstVisibleMs: t + 3,
    endedMs: t + 9,
    source: "observed",
    promptTokens: 20,
    cachedTokens: 5,
    answer: "PRIVATE-ANSWER",
    ...fields,
  };
}
function fixture(a: DeviceRow[], b: DeviceRow[]): ReviewProps {
  return {
    index: 1,
    logs: [a, b],
    report: {
      recipe: { id: "zh-receipt-amount.v1", requests: a.length, deadlineMs: 20 },
      stages: [1, 2].map((window) => ({
        window,
        mode: "closed",
        level: 1,
        rate: null,
        maxInFlight: 1,
        planned: a.length,
        incomplete: false,
      })),
      warmup: { status: "success" },
      stopped: null,
    } as unknown as Receipt,
  };
}

test("dispatch sequence preserves task numbers, excludes unsent, handles simultaneous starts and half-open intervals", () => {
  const rows = [
    row(2),
    row(1),
    row(3, { status: "unsent", dispatchedMs: null }),
    row(0, { endedMs: 101 }),
    row(4, { plannedMs: 100, dispatchedMs: 101 }),
  ];
  const w = dispatchReview(rows, 20);
  assert.equal(w.unsent, 1);
  assert.deepEqual(
    w.items.map((r) => [r.index, r.rank, r.tied, r.load]),
    [
      [0, 1, false, 1],
      [1, 2, true, 2],
      [4, 2, true, 2],
      [2, 4, false, 2],
    ],
  );
  assert.equal(w.comparisons, 0);
  assert.equal(rows[0].index, 2);
  assert.ok(!JSON.stringify(w).includes("PRIVATE"));
});
test("missing counters, zero denominator and failed rows break class transitions", () => {
  const rows = [
    row(0),
    row(1, { cachedTokens: 0 }),
    row(2, { promptTokens: null }),
    row(3, { cachedTokens: null }),
    row(4, { status: "timeout" }),
    row(5, { promptTokens: 0 }),
    row(6, { cachedTokens: 20 }),
    row(7, { cachedTokens: 20 }),
  ];
  const w = dispatchReview(rows, 20);
  assert.equal(w.mixed, true);
  assert.equal(w.longestGap, 2);
  assert.equal(w.comparisons, 2);
  assert.equal(w.switches, 1);
  assert.deepEqual(
    w.items.map((r) => r.reason),
    [null, null, "missingInput", "missingCache", "failed", "zeroInput", null, null],
  );
  assert.equal(w.items[1].changed, true);
});
test("comparison refuses incomplete windows, different loads and identity failures", () => {
  const props = fixture([row(0)], [row(0)]);
  assert.deepEqual(referenceWindows(props), [0]);
  for (const override of [
    { level: 2 },
    { mode: "rate" as const },
    { maxInFlight: 2 },
    { rate: 3 },
    { incomplete: true },
    { window: 2 },
  ]) {
    const report = { ...props.report, stages: [{ ...props.report.stages[0], ...override }, props.report.stages[1]] };
    assert.equal(cachePairs({ ...props, report }, 0), null);
  }
  props.report.artifact = { status: "changed" };
  assert.equal(cachePairs(props, 0), null);
  props.report.artifact = { status: "unknown" };
  props.report.warmup.status = "timeout";
  assert.equal(cachePairs(props, 0), null);
  props.report.warmup.status = "success";
  props.logs[0][0].status = "identity-missing";
  assert.equal(cachePairs(props, 0), null);
});
test("same task ID required, exclude failures without converting to wrong answers; reject duplicate and malformed prompts", () => {
  const p = fixture([row(1), row(0, { correct: false })], [row(0), row(1, { status: "timeout" })]);
  const pairs = cachePairs(p, 0)!;
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].corrected, true);
  p.logs[1][1] = row(0);
  assert.equal(cachePairs(p, 0), null);
  p.logs[1][1] = row(1, { inputBytes: 1 });
  assert.equal(cachePairs(p, 0), null);
});
test("separate missing input, cache count, changed lengths and partial hit token shifts", () => {
  const before = [5, 5, null, null, 5, 5, 5, 5].map((cachedTokens, i) =>
    row(i, { cachedTokens, promptTokens: i === 2 || i === 3 ? null : 20 }),
  );
  const after = [
    row(0, { promptTokens: null }),
    row(1, { cachedTokens: null }),
    row(2),
    row(3, { promptTokens: null }),
    row(4, { promptTokens: 21 }),
    row(5, { cachedTokens: 12 }),
    row(6, { cachedTokens: 2 }),
    row(7),
  ];
  const pairs = cachePairs(fixture(before, after), 0)!;
  assert.deepEqual(
    pairs.map((p) => p.state),
    ["lost", "unknown", "restored", "bothMissing", "length", "more", "less", "same"],
  );
  assert.equal(pairs.filter((p) => p.fixed).length, 1);
  assert.ok(!JSON.stringify(pairs).includes("PRIVATE"));
});
test("identical cache and nominal load cannot hide different dispatch concurrency or invalid timing", () => {
  const before = [row(0), row(1)];
  const pairs = cachePairs(fixture(before, [row(0, { endedMs: 130 }), row(1)]), 0)!;
  assert.deepEqual(
    pairs.map((p) => p.fixed),
    [true, false],
  );
  const broken = cachePairs(fixture(before, [row(0, { endedMs: 1 }), row(1)]), 0)!;
  assert.ok(!broken.some((p) => p.fixed));
});
test("paired medians use independent measured streams and planned-time denominators", () => {
  const before = [row(0), row(1, { endedMs: 170 }), row(2, { endedMs: 250 })];
  const after = [
    row(0, { endedMs: 50, source: "replay" }),
    row(1, { endedMs: 180, source: "non-stream" }),
    row(2, { endedMs: 209, dispatchedMs: 202, firstVisibleMs: 208 }),
  ];
  const pairs = cachePairs(fixture(before, after), 0)!;
  assert.deepEqual(pairedTiming(pairs, "total"), { n: 3, median: 10 });
  assert.deepEqual(pairedTiming(pairs, "first"), { n: 1, median: 5 });
  assert.deepEqual(pairedTiming(pairs, "queue"), { n: 3, median: 0 });
  assert.deepEqual(pairedTiming(pairs.slice(0, 2), "first"), { n: 0, median: null });
});
test("correctness can improve while deadlines worsen; map the first missed phase only", () => {
  const a = [row(0, { correct: false }), row(1), row(2), row(3), row(4, { timely: false, endedMs: 430 })];
  const b = [
    row(0, { timely: false, dispatchedMs: 21, firstDeltaMs: 22, firstVisibleMs: 23, endedMs: 24 }),
    row(1, { timely: false, firstVisibleMs: 121, endedMs: 123 }),
    row(2, { timely: false, endedMs: 230 }),
    row(3, { timely: false, endedMs: 330, source: "replay" }),
    row(4, { correct: false }),
  ];
  const pairs = cachePairs(fixture(a, b), 0)!;
  assert.deepEqual(
    pairs.map((p) => p.after.late),
    ["queue", "first", "tail", "service", null],
  );
  assert.ok(pairs[0].corrected && pairs[0].late);
  assert.ok(pairs[4].regressed && pairs[4].recovered);
});
