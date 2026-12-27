import assert from "node:assert/strict";
import test from "node:test";
import type { DeviceRow } from "../features/benchmark/device-breakdown";
import { cacheClass, cacheWindow } from "../features/benchmark/device-cache";

function row(promptTokens: number | null, cachedTokens?: number | null, fields: Partial<DeviceRow> = {}): DeviceRow {
  return {
    index: 0, status: "success", correct: true, timely: true, plannedMs: 5, dispatchedMs: 8,
    firstDeltaMs: 9, firstVisibleMs: 10, endedMs: 15, source: "observed", promptTokens, cachedTokens, ...fields,
  };
}

test("32.1–3 | unissued work, dispatch failures, timeouts and cancellations preserve the window denominator", () => {
  const failures = (["queue-full", "unsent", "cancelled", "timeout", "http-error", "truncated"] as const)
    .map((status) => row(30, 0, {
      status, correct: false, timely: false,
      ...(status === "queue-full" || status === "unsent" ? { dispatchedMs: null } : {}),
    }));
  const w = cacheWindow([...failures, row(30, 4)]);
  assert.equal(w.unsent, 2);
  assert.equal(w.queueFull, 1);
  assert.equal(w.failed, 2);
  assert.equal(w.timeouts, 1);
  assert.equal(w.cancelled, 1);
  assert.equal(w.planned, w.succeeded + w.unsent + w.failed + w.cancelled + w.timeouts);
  assert.ok(failures.every((r) => cacheClass(r) === "excluded"));
  assert.equal(w.known, 1);
  assert.equal(w.matched, 0);
  assert.equal(w.promptTokens, 30);
  assert.equal(w.coverage, 1);
  assert.equal(cacheWindow(failures).coverage, null);
});

test("32.4–5 | empty windows, missing input and zero-length prompts do not manufacture misses", () => {
  const empty = cacheWindow([]);
  assert.equal(empty.coverage, null);
  assert.equal(empty.weightedShare, null);
  assert.equal(empty.cachedTokens, null);
  assert.equal(empty.promptTokens, null);
  const legacy = row(null);
  delete legacy.cachedTokens;
  const rows = [legacy, row(null, 0), row(0, 0), row(0, 50)];
  assert.ok(rows.every((r) => cacheClass(r) === "unknown"));
  const w = cacheWindow(rows);
  assert.equal(w.missingInput, 2);
  assert.equal(w.missingCache, 0);
  assert.equal(w.zeroInput, 2);
  assert.equal(w.overInput, 0);
  assert.equal(w.miss, 0);
  assert.equal(w.known, 0);
  assert.equal(w.coverage, 0);
  assert.equal(w.weightedShare, null);
});

test("33.1–3 | reject unsafe or missing counters and cache values larger than the prompt", () => {
  const malformed = [-1, NaN, Infinity, 0.125, Number.MAX_SAFE_INTEGER + 1];
  const rows = [
    ...malformed.map((x) => row(x, 0)), ...malformed.map((x) => row(16, x)),
    row(16, null), row(16), row(16, 17),
  ];
  const w = cacheWindow(rows);
  assert.equal(w.invalidInput, 5);
  assert.equal(w.invalidCache, 5);
  assert.equal(w.missingCache, 2);
  assert.equal(w.overInput, 1);
  assert.ok(rows.every((r) => cacheClass(r) === "unknown"));
  assert.equal(w.succeeded, w.invalidInput + w.invalidCache + w.missingCache + w.overInput);
  assert.equal(w.known, 0);
  assert.equal(w.cachedTokens, null);
  assert.deepEqual(w.groups, []);
});

test("33.4–5 | distinguish explicit zero, partial and complete reuse, including known zero share", () => {
  const rows = [row(80, 0), row(80, 1), row(80, 79), row(80, 80), row(80, null)];
  const w = cacheWindow(rows);
  assert.deepEqual(rows.map(cacheClass), ["miss", "partial", "partial", "full", "unknown"]);
  assert.deepEqual([w.miss, w.partial, w.full, w.known], [1, 2, 1, 4]);
  assert.equal(w.coverage, 4 / 5);
  assert.equal(w.known, w.miss + w.partial + w.full);
  const zero = cacheWindow(rows.slice(0, 1));
  assert.equal(zero.weightedShare, 0);
  assert.equal(zero.cachedTokens, 0);
});

test("34.1–2 | token-weighted share uses the same known population and guards summed precision", () => {
  const w = cacheWindow([row(900, 900), row(100, 0), row(700), row(800, 900), row(0, 0)]);
  assert.equal(w.cachedTokens, 900);
  assert.equal(w.promptTokens, 1000);
  assert.equal(w.weightedShare, 0.9);
  assert.equal(w.matched, 0);
  const large = Number.MAX_SAFE_INTEGER;
  const overflow = cacheWindow([row(large, large), row(large, 0)]);
  assert.equal(overflow.known, 2);
  assert.equal(overflow.matched, 2);
  assert.equal(overflow.weightedShare, null);
  assert.equal(overflow.cachedTokens, null);
  assert.equal(overflow.promptTokens, null);
});

test("34.3–5 | only identical reported lengths with both sides form comparisons, not forced pairs", () => {
  const rows = [
    row(90, 10), row(100, 70), row(50, 0), row(50, 50), row(90, 90), row(90, 0),
    row(101, 0), row(100, null), row(50, 1, { answer: "keep this private" }),
  ].map((r, index) => Object.freeze({ ...r, index }));
  const w = cacheWindow(rows);
  assert.deepEqual(w.groups.map((g) => g.promptTokens), [50, 90]);
  assert.equal(w.matched, 6);
  assert.equal(w.known, 8);
  for (const g of w.groups) {
    assert.equal(g.hit.succeeded, 2);
    assert.equal(g.miss.succeeded, 1);
  }
  assert.deepEqual(cacheWindow(rows.slice().reverse()), w);
  assert.deepEqual(rows.map((r) => r.index), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.doesNotMatch(JSON.stringify(w), /private|answer|index|httpStatus|source|plannedMs/);
});

test("35.1–2 | first visible text needs an observed stream, total keeps buffered completions and queue time", () => {
  const { hit, miss } = cacheWindow([
    row(16, 1, { source: "upstream", firstVisibleMs: 12 }),
    row(16, 2, { source: "observed", firstVisibleMs: 14 }),
    row(16, 4, { source: "replay" }), row(16, 5, { source: undefined }),
    row(16, 0, { source: "non-stream", firstDeltaMs: null, firstVisibleMs: null }),
  ]).groups[0];
  assert.deepEqual(hit.first, { count: 2, p50: 7 });
  assert.deepEqual(hit.total, { count: 4, p50: 10 });
  assert.deepEqual(miss.first, { count: 0, p50: null });
  assert.deepEqual(miss.total, { count: 1, p50: 10 });
});

test("35.3 | invalid clocks do not distort timing populations or silently remove known usage", () => {
  const { hit, miss } = cacheWindow([
    row(16, 1, { plannedMs: null }), row(16, 2, { dispatchedMs: 4 }),
    row(16, 3, { firstDeltaMs: null }), row(16, 4, { firstVisibleMs: 8 }),
    row(16, 5, { firstVisibleMs: 16 }), row(16, 6, { endedMs: Infinity }),
    row(16, 7, { firstVisibleMs: -1 }), row(16, 0, { dispatchedMs: 16 }),
  ]).groups[0];
  assert.equal(hit.succeeded, 7);
  assert.equal(hit.first.count, 0);
  assert.equal(hit.total.count, 4);
  assert.equal(miss.succeeded, 1);
  assert.equal(miss.total.count, 0);
  assert.equal(miss.total.p50, null);
});

test("35.4 | independent nearest-rank medians use millisecond precision from the receipt", () => {
  const { hit, miss } = cacheWindow([
    row(100, 1, { firstVisibleMs: 14, endedMs: 21 }),
    row(100, 1, { firstVisibleMs: 10, endedMs: 91 }),
    row(100, 1, { firstVisibleMs: 13.2346, endedMs: 15.1 }),
    row(100, 0, { firstVisibleMs: 13.0123, endedMs: 23.4008 }),
    row(100, 0, { firstVisibleMs: 25, endedMs: 100 }),
  ]).groups[0];
  assert.deepEqual(hit.first, { count: 3, p50: 8.235 });
  assert.deepEqual(hit.total, { count: 3, p50: 16 });
  assert.deepEqual(miss.first, { count: 2, p50: 8.012 });
  assert.deepEqual(miss.total, { count: 2, p50: 18.401 });
});

test("35.5 | successful but late or wrong responses stay in the correct group", () => {
  const { hit, miss } = cacheWindow([
    row(40, 1), row(40, 5, { correct: false }), row(40, 40, { timely: false }),
    row(40, 0, { correct: false, timely: false }), row(40, 0, { timely: false }),
  ]).groups[0];
  assert.deepEqual([hit.succeeded, hit.correct, hit.correctTimely], [3, 2, 1]);
  assert.deepEqual([miss.succeeded, miss.correct, miss.correctTimely], [2, 1, 0]);
  assert.equal(hit.first.count, 3);
  assert.equal(miss.total.count, 2);
});
