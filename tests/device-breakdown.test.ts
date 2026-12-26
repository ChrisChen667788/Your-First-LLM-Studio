import assert from "node:assert/strict";
import test from "node:test";
import { latencyPhases, matchesRow, misses, overdue, slowest, type DeviceRow } from "../features/benchmark/device-breakdown";
import type { Stage } from "../features/benchmark/device-receipt";

function task(index: number, fields: Partial<DeviceRow> = {}): DeviceRow {
  return { index, status: "success", correct: true, timely: true, plannedMs: 0, dispatchedMs: 1,
    firstDeltaMs: 2, firstVisibleMs: 3, endedMs: 5 + index, promptTokens: 6, ...fields };
}

test("per-phase percentiles measure distributions, not the difference between two medians", () => {
  const rows = [task(0, { dispatchedMs: 10, firstVisibleMs: 12, endedMs: 16 }),
    task(1, { dispatchedMs: 1, firstVisibleMs: 10, endedMs: 13 }),
    task(2, { dispatchedMs: 2, firstVisibleMs: 3, endedMs: 12 })];
  const p = latencyPhases(rows);
  assert.equal(p.dispatch.p50, 2);
  assert.equal(p.first.p50, 2);
  assert.equal(p.tail.p50, 4);
  assert.equal(p.total.p50, 13);
  assert.equal(p.service.p50, 10);
  const scale = Array.from({ length: 100 }, (_, i) => task(i));
  assert.equal(latencyPhases(scale.slice(0, 19)).total.p95, null);
  assert.equal(latencyPhases(scale.slice(0, 20)).total.p95, 23);
  assert.equal(latencyPhases(scale.slice(0, 99)).total.p99, null);
  assert.equal(latencyPhases(scale).total.p99, 103);
});

test("deadline crossing separates buffered rows, queue waits and partial timelines", () => {
  const rows = [
    task(0, { timely: false, dispatchedMs: 12, firstVisibleMs: 13, endedMs: 14 }),
    task(1, { timely: false, firstVisibleMs: 12, endedMs: 16 }),
    task(2, { timely: false, firstVisibleMs: 10, endedMs: 14 }),
    task(3, { timely: false, firstVisibleMs: null, firstDeltaMs: null, endedMs: 14 }),
    task(4, { timely: false, correct: false, status: "timeout", endedMs: 38 }),
  ];
  assert.deepEqual(overdue(rows, 10), { dispatch: 1, first: 1, tail: 1, service: 1 });
  assert.equal(latencyPhases(rows).first.count, 3);
  assert.equal(latencyPhases(rows).total.count, 4);
  assert.equal(slowest(rows)?.index, 1);
  assert.equal(slowest(rows.slice(4)), undefined);
  assert.equal(rows.filter(r => matchesRow(r, "late")).length, 4);
  assert.equal(rows.filter(r => matchesRow(r, "unfinished")).length, 1);
  assert.equal(rows.filter(r => matchesRow(r, "wrong")).length, 0);
});

test("a late wrong answer or a full queue cannot be charged twice", () => {
  const stage = { planned: 22, dispatched: 19, queueFull: 1, unsent: 3, succeeded: 17,
    correct: 10, timely: 9, correctTimely: 5 } as Stage;
  const breakdown = misses(stage);
  assert.deepEqual(breakdown, { wrong: 4, late: 5, both: 3, failed: 2, full: 1, unsent: 2 });
  assert.equal(Object.values(breakdown).reduce((a, b) => a + b) + stage.correctTimely, stage.planned);
});
