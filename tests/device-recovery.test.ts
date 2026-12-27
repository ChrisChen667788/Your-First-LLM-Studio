import { test } from "node:test";
import assert from "node:assert/strict";
import { fixtureLoad, legacyLoad } from "./fixtures/device-insights";
import {
  recoveryExport,
  recoverySummary,
  startupReview,
  windowPair,
  windowEvidence,
} from "../features/benchmark/device-recovery";
import { copyWindowRows, metricText, windowColumns } from "../features/benchmark/window-inspection";
import { interfaceText } from "../components/layout/workspace-routes";
import type { DeviceRow } from "../features/benchmark/device-breakdown";

function interrupted() {
  const r = fixtureLoad();
  r.stopped = "memory-pressure";
  r.recipe.windows = 2;
  r.recipe.requests = 4;
  r.recipe.levels = [1, 2];
  r.recipe.rate = null;
  r.stages = r.stages.slice(0, 2);
  Object.assign(r.stages[0], { planned: 4, dispatched: 4, succeeded: 4, correctTimely: 4 });
  Object.assign(r.stages[1], {
    planned: 4,
    dispatched: 1,
    correctTimely: 0,
    succeeded: 0,
    cancelled: 1,
    unsent: 3,
    serverCancellationUnknown: 1,
    incomplete: true,
  });
  return r;
}
function sample(index: number, start: number, extra: Partial<DeviceRow> = {}): DeviceRow {
  return {
    index,
    source: "observed",
    plannedMs: start,
    dispatchedMs: start + 1,
    firstDeltaMs: start + 2,
    firstVisibleMs: start + 10,
    endedMs: start + 25,
    status: "success",
    timely: true,
    correct: true,
    promptTokens: 24,
    cachedTokens: 0,
    ...extra,
  };
}
test("40 · serial abort stays separate from missing windows, in-flight is measured rather than inferred", () => {
  const r = interrupted(),
    s = recoverySummary(r);
  assert.equal(s.last, 0);
  assert.equal(s.interrupted, 1);
  assert.equal(s.planned, 16);
  assert.deepEqual(s.totals, { success: 4, unsuccessful: 1, unsent: 3, unopened: 8 });
  assert.equal(s.discrepancy, 0);
  assert.equal(s.cancelled, 1);
  assert.equal(s.unknownStop, 1);
  assert.equal(s.inFlight, null);
  r.stages[1].inFlightAtStop = 0;
  assert.equal(recoverySummary(r).inFlight, 0);
  r.stages[1].inFlightAtStop = 1;
  assert.equal(recoverySummary(r).inFlight, 1);
  r.stages[1].unsent = 2;
  assert.equal(recoverySummary(r).discrepancy, 1);
  assert.ok(recoveryExport(r).windows.every((w) => !w.review.length));
});
test("40 · stop between windows, before first dispatch and successful runs are distinguishable", () => {
  const r = interrupted();
  r.stages.pop();
  assert.equal(recoverySummary(r).interrupted, -1);
  assert.equal(recoverySummary(r).totals.unopened, 12);
  r.stages = [];
  assert.equal(recoverySummary(r).last, -1);
  assert.equal(recoverySummary(r).totals.unopened, 16);
  const intact = recoverySummary(fixtureLoad());
  assert.equal(intact.last, 11);
  assert.equal(intact.slots[9].rate, 2);
  assert.equal(intact.discrepancy, 0);
});
test("44 · planned-to-first wait keeps the first slot, later samples use the same source and nearest rank", () => {
  const r = interrupted();
  r.warmup.loadMs = 324;
  r.warmup.elapsedMs = 560;
  const rows = [
    sample(0, 0, { firstVisibleMs: 17.125 }),
    sample(1, 20),
    sample(2, 60, { firstVisibleMs: 75, promptTokens: 27 }),
    sample(3, 100, { source: "upstream", cachedTokens: null }),
  ];
  const x = startupReview(r, rows);
  assert.deepEqual(
    [x.wait, x.load, x.first, x.other, x.difference, x.valid, x.rest],
    [560, 324, 17.125, 10, 7.125, 2, 3],
  );
  assert.deepEqual([x.known, x.hits, x.input], [3, 0, "different"]);
  rows[0].status = "timeout";
  assert.equal(startupReview(r, rows).reason, "failed");
  assert.equal(startupReview(r, rows).difference, null);
  rows[0] = sample(1, 0);
  assert.equal(startupReview(r, rows).reason, "clock");
  rows[0] = sample(0, 0, { source: "replay" });
  assert.equal(startupReview(r, rows).difference, null);
  assert.equal(startupReview(r, [sample(0, 0)]).reason, "tooFew");
  r.stages[0].incomplete = true;
  assert.equal(startupReview(r, rows).observed, 0);
});
test("44 · residency identity and partial cache counts are not automatic cold or warm labels", () => {
  const r = interrupted();
  r.residency = {
    before: { status: "not-resident", identity: "none", others: 2 },
    after: { status: "resident", identity: "digest", others: 1 },
  };
  const view = startupReview(r, [sample(0, 0, { cachedTokens: 12 }), sample(1, 101, { cachedTokens: 50 })]);
  assert.deepEqual(
    [view.before, view.after, view.otherModelsDelta, view.hits, view.known],
    ["not-resident", "resident", -1, 1, 1],
  );
  r.residency.after.identity = "name";
  r.residency.after.others = null;
  assert.equal(startupReview(r).otherModelsDelta, null);
  assert.equal(windowPair(r, { ...r, runId: "second" }).residency, "unknown");
  assert.equal(startupReview(legacyLoad()).after, "unknown");
});
test("45 · missing, incomplete and unsourced windows do not acquire credible timings", () => {
  const r = interrupted();
  const stage = r.stages[1];
  const t = interfaceText("en");
  assert.equal(windowEvidence(undefined).state, "unopened");
  assert.equal(windowEvidence(stage).first, null);
  const columns = windowColumns(t);
  for (const metric of [
    columns.first,
    columns.elapsed,
    columns.firstDelta,
    columns.p95,
    columns.queue,
    columns.goodput,
  ])
    assert.equal(metricText(metric, stage), "—");
  assert.doesNotMatch(copyWindowRows([stage], [columns.first, columns.elapsed], t), /100|300/);
  const unknown = windowEvidence({ ...r.stages[0], sources: undefined });
  assert.equal(unknown.first?.median, null);
  const some = windowEvidence({ ...r.stages[0], firstVisibleCount: 2 });
  assert.equal(some.first?.count, 2);
  assert.equal(some.elapsed?.count, 4);
  assert.deepEqual(some.reasons, ["missing-first"]);
});
test("45 · reviewed positions contain only available metric names and exclusions", () => {
  const r = interrupted();
  const data = recoveryExport(r);
  assert.deepEqual(
    data.windows.map((w) => w.state),
    ["complete", "partial", "unopened", "unopened"],
  );
  assert.deepEqual(data.windows[1].review, ["individual-only"]);
  assert.doesNotMatch(
    JSON.stringify(data),
    /prompt|answer|chip|digest|runId|Fixture|Sha256|warmup|modelHash|elapsedMs/i,
  );
});
test("47 · cohort coverage aligns by numeric level, scheduled rate and ordinal without stitching", () => {
  const a = fixtureLoad(1),
    b = fixtureLoad(2);
  a.stages[5].incomplete = true;
  b.recipe.levels = [1, 4];
  b.stages = b.stages.filter((s) => s.level !== 2);
  b.recipe.rate = 4;
  b.stages.filter((s) => s.mode === "rate").forEach((s) => (s.rate = 4));
  const x = windowPair(a, b);
  assert.equal(x.identical, false);
  assert.equal(x.both, 6);
  assert.equal(x.onlyA, 5);
  assert.equal(x.onlyB, 3);
  assert.equal(x.slots.find((s) => s.key === "4.fixed.1")?.b?.index, 3);
  assert.equal(x.slots.find((s) => s.key === "4.2.1")?.mode, "a");
  assert.equal(windowPair(a, a).identical, true);
});
test("47 · compare measurement sources but never equate two missing values", () => {
  const a = fixtureLoad(1),
    b = fixtureLoad(2);
  b.stages[0].sources = { observed: 0, upstream: 8, replay: 0, "non-stream": 0 };
  a.stages[0].sources = { observed: 8, upstream: 0, replay: 0, "non-stream": 0 };
  a.warmup.cachedTokens = undefined;
  b.warmup.cachedTokens = undefined;
  assert.equal(windowPair(a, b).cache, "unknown");
  assert.equal(windowPair(a, b).slots[0].source, "different");
  b.stages[0].sources = undefined;
  assert.equal(windowPair(a, b).slots[0].source, "unknown");
});
