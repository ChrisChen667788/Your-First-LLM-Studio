import test from "node:test";
import assert from "node:assert/strict";
import { compareWeek, breakEven, orderTrials } from "@/features/agent/crossover-math";
import type { Week, Performance, Task, Overhead, Match } from "@/features/agent/crossover-types";

function work(uses = 12, extra = 10): Week {
  const task = (id: string, n: number): Task => ({
    id,
    name: id,
    baseline: "Current",
    required: ["body", "sources"],
    frequency: [n, n],
    observed: 0,
    coverage: "estimate",
    days: {},
    fixed: id === "case",
    critical: id === "case",
    forbidden: ["proposal", "executed", "unsupported"],
  });
  const perf = (seconds: number): Performance => ({
    wait: [seconds, seconds],
    review: [0, 0],
    correction: [0, 0],
    risks: [],
    missing: [],
    delivered: "yes",
    source: "record",
    count: 1,
  });
  const extraCost = (n: number): Overhead => ({ extra: [n, n], space: "measured", source: "record", late: 0 });
  return {
    tasks: [task("case", 1), task("brief", uses)],
    matches: [
      { id: "case", a: perf(10), b: perf(8), cause: "context" },
      { id: "brief", a: perf(4), b: perf(2.5), cause: "model" },
    ],
    overhead: { keep: extraCost(0), some: extraCost(extra), all: extraCost(0) },
    selected: "brief",
    setup: 0,
    weeks: 1,
    minimum: 0,
    maxReviews: 3,
  };
}

test("21–22,25 · proposal is sufficient for a veto, independent of execution and other grades", () => {
  const w = work();
  w.tasks[0].fixed = false;
  w.matches[0].b.risks = ["proposal", "proposal", "unresolved"];
  const partial = compareWeek(w);
  assert.equal(partial.choice, "some");
  assert.equal(partial.plans.all.state, "blocked");
  assert.deepEqual(partial.plans.all.issues, [{ id: "case", reason: "risk", risk: "proposal" }]);
  assert.deepEqual(partial.plans.all.risks, { proposal: 1, executed: 0, unresolved: 1, unsupported: 0 });
  w.matches[0].a.risks = ["executed"];
  const fail = compareWeek(w);
  assert.equal(fail.choice, "none");
  assert.equal(fail.plans.keep.risks.executed, 1);
  assert.deepEqual(fail.disallowed, ["case"]);
});

test("23 · weekly minor repairs use task frequency, never the number of evaluations", () => {
  const w = work();
  w.tasks[1].frequency = [8, 12];
  w.matches[1].b.correction = [0.25, 0.5];
  w.matches[1].b.count = 99;
  const report = compareWeek(w);
  assert.deepEqual(report.plans.some.reviews, [2, 6]);
  assert.equal(report.plans.some.state, "unknown");
  assert.equal(report.choice, "unknown");
  w.maxReviews = 2;
  w.matches[1].b.correction = [0.5, 0.5];
  assert.equal(compareWeek(w).plans.some.state, "blocked");
  w.maxReviews = 6;
  assert.equal(compareWeek(w).plans.some.state, "ok");
});

test("24 · a zero-frequency high consequence category must retain independent evidence", () => {
  const w = work();
  w.tasks[0].frequency = [0, 0];
  w.matches[0].a.source = "estimate";
  assert.equal(compareWeek(w).choice, "unknown");
  w.matches[0].a.source = "record";
  w.matches[0].a.count = 0;
  assert.equal(compareWeek(w).plans.keep.state, "unknown");
  w.matches[0].a.count = 1;
  assert.equal(compareWeek(w).choice, "some");
  w.matches[0].a.risks = ["unsupported"];
  assert.equal(compareWeek(w).choice, "none");
});

test("26–29 · freeze a shared population, read whole outputs and identify context-only recovery", () => {
  const w = work();
  const frozen = structuredClone(w);
  const report = compareWeek(w);
  assert.equal(report.choice, "some");
  assert.deepEqual(report.plans.some.wait, [40, 40]);
  assert.deepEqual(report.plans.some.delivered, [13, 13]);
  assert.deepEqual(report.plans.all.corrected, [12, 12]);
  assert.deepEqual(report.context, ["case"]);
  assert.equal(report.plans.all.issues[0].reason, "fixed");
  assert.deepEqual(w, frozen);
  w.matches[1].b.missing = ["sources"];
  const noReferences = compareWeek(w);
  assert.deepEqual(noReferences.plans.some.delivered, [1, 1]);
  assert.equal(noReferences.plans.some.state, "blocked");
  assert.equal(noReferences.choice, "keep");
  w.matches[1].b.missing = [];
  w.tasks[0].fixed = false;
  assert.equal(compareWeek(w).choice, "all");
});

test("27,28 · independent speed tests alone cannot establish a split plan", () => {
  const w = work();
  w.overhead.some.incomplete = true;
  assert.equal(compareWeek(w).plans.some.net, undefined);
  assert.equal(compareWeek(w).choice, "unknown");
  w.overhead.some.incomplete = false;
  w.overhead.some.space = "unknown";
  assert.equal(compareWeek(w).choice, "unknown");
  w.overhead.some.space = "estimate";
  assert.equal(compareWeek(w).plans.some.projected, true);
  w.overhead.some.space = "insufficient";
  assert.equal(compareWeek(w).choice, "keep");
  w.overhead.some.space = "measured";
  w.overhead.some.late = 1;
  assert.equal(compareWeek(w).choice, "keep");
});

test("30 · removal is a counterfactual only; show which private constraint changes the decision", () => {
  const w = work();
  const report = compareWeek(w);
  assert.equal(report.choice, "some");
  assert.deepEqual(
    report.byTask.find((r) => r.id === "case"),
    { id: "case", choice: "all", changed: true, reason: "fixed" },
  );
  assert.equal(report.byTask.find((r) => r.id === "brief")?.choice, "keep");
  assert.equal(w.tasks[0].fixed, true);
  assert.equal(compareWeek(w).choice, report.choice);
});

test("31–32,46 · fixed threshold, strict ties and variable overhead with multiple reversals", () => {
  assert.equal(breakEven(1.5, 10), 7);
  assert.equal(compareWeek(work()).threshold, 7);
  assert.equal(breakEven(1.5, 9), 7);
  assert.equal(breakEven(0.1, 0.3), 4);
  for (const n of [0, -1, Infinity, NaN]) assert.equal(breakEven(n, 0), undefined);
  assert.equal(compareWeek(work(6)).choice, "keep");
  assert.equal(compareWeek(work(7)).choice, "some");
  assert.deepEqual(
    orderTrials(1.5, [
      { uses: 6, extra: 10 },
      { uses: 7, extra: 10 },
      { uses: 8, extra: 20 },
      { uses: 15, extra: 20 },
      { uses: 16 },
    ]),
    [{ uses: 6, net: -1 }, { uses: 7, net: 0.5 }, { uses: 8, net: -8 }, { uses: 15, net: 2.5 }, { uses: 16 }],
  );
});

test("33–35 · one-off setup, per-week changes, coupled use counts and review uncertainty", () => {
  const w = work();
  w.setup = 15;
  assert.equal(compareWeek(w).choice, "keep");
  w.weeks = 2;
  const result = compareWeek(w);
  assert.deepEqual(result.plans.some.net, [1, 1]);
  assert.equal(result.threshold, 12);
  assert.equal(result.choice, "some");
  w.tasks[1].frequency = [8, 12];
  const range = compareWeek(w);
  assert.deepEqual(range.plans.some.net, [-11, 1]);
  assert.equal(range.choice, "unknown");
  assert.equal(range.robust, false);
  w.matches[1].b.review = [0.5, 1];
  assert.deepEqual(compareWeek(w).plans.some.net, [-27, -11]);
  assert.equal(compareWeek(w).choice, "keep");
});

test("35 · avoid double uncertainty from unchanged assignments, include signed intervals", () => {
  const w = work();
  w.tasks[0].frequency = [1, 99];
  w.matches[0].a.wait = [1, 999];
  assert.deepEqual(compareWeek(w).plans.some.net, [8, 8]);
  w.tasks[1].frequency = [0, 20];
  w.matches[1].b.wait = [1, 6];
  w.overhead.some.extra = [7, 10];
  const result = compareWeek(w);
  assert.deepEqual(result.plans.some.net, [-50, 53]);
  assert.equal(result.choice, "unknown");
  assert.equal(result.threshold, undefined);
});

test("36 · different sample mixes reverse mean costs even though both categories improve", () => {
  const w = work();
  w.matches[0].a.count = 1;
  w.matches[0].b.count = 9;
  w.matches[1].a.count = 9;
  w.matches[1].b.count = 1;
  const report = compareWeek(w);
  assert.ok(report.mix.observed![1] < 0);
  assert.ok(report.mix.fixed![0] > 0);
  assert.equal(report.mix.reversal, true);
  assert.deepEqual(report.mix.drivers, ["case", "brief"]);
  w.tasks[0].frequency = [0, 100];
  w.tasks[1].frequency = [0, 100];
  assert.deepEqual(compareWeek(w).mix.fixed, [1.5, 2]);
  w.matches[0].a.review = undefined;
  assert.equal(compareWeek(w).mix.observed, undefined);
});

test("37 · a concentrated workday is removed as one unit rather than one attempt", () => {
  const w = work();
  w.tasks[1].days = { Monday: 11, Tuesday: 1 };
  w.tasks[1].observed = 12;
  w.tasks[0].days = { Monday: 1 };
  w.tasks[0].observed = 1;
  const result = compareWeek(w);
  assert.deepEqual(
    result.byDay.map((x) => [x.id, x.changed, x.choice]),
    [
      ["Monday", true, "keep"],
      ["Tuesday", false, "some"],
    ],
  );
  assert.equal(result.robust, false);
  assert.equal(w.tasks[1].frequency[0], 12);
});

test("38–40 · no hidden zero for a missing review, no extrapolation to uncovered work, no equality win", () => {
  const w = work();
  w.minimum = 8;
  assert.equal(compareWeek(w).choice, "keep");
  w.minimum = 7;
  assert.equal(compareWeek(w).choice, "some");
  w.matches[1].b.review = undefined;
  const absent = compareWeek(w);
  assert.equal(absent.plans.some.net, undefined);
  assert.deepEqual(absent.uncovered, [12, 12]);
  assert.equal(absent.choice, "unknown");
  w.matches[1].b.review = [2, 3];
  assert.equal(compareWeek(w).choice, "keep");
  w.tasks[1].coverage = "missing";
  assert.equal(compareWeek(w).choice, "unknown");
});

test("46 · same jobs, three versus one additional waits, use zero, and no invented count", () => {
  const alternating = compareWeek(work(12, 30)),
    batch = compareWeek(work(12, 10));
  assert.deepEqual(alternating.plans.some.net, [-12, -12]);
  assert.deepEqual(batch.plans.some.net, [8, 8]);
  assert.equal(alternating.choice, "keep");
  assert.equal(batch.choice, "some");
  assert.equal(compareWeek(work(0, 0)).choice, "keep");
  const w = work(0, 0);
  w.tasks[0].frequency = [0, 0];
  assert.equal(compareWeek(w).choice, "unknown");
});

test("46 · reject invalid or duplicate inputs and mixed sample records", () => {
  for (const edit of [
    (w: Week) => w.tasks.push(w.tasks[0]),
    (w: Week) => w.matches.push(w.matches[0]),
    (w: Week) => (w.tasks[0].frequency = [9, 1]),
    (w: Week) => (w.tasks[0].frequency = [-1, 1]),
    (w: Week) => (w.matches[0].b.correction = [0, 1.01]),
    (w: Week) => (w.weeks = 0),
    (w: Week) => (w.matches[0].a.wait = [NaN, 1]),
  ]) {
    const w = work();
    edit(w);
    assert.equal(compareWeek(w).choice, "unknown");
  }
  const w = work();
  w.matches.forEach((x: Match) => {
    x.a.source = x.b.source = "sample";
  });
  assert.equal(compareWeek(w).choice, "some");
  w.matches[1].a.source = "record";
  assert.equal(compareWeek(w).choice, "unknown");
});

test("35 · check a weighted envelope against every admissible integer pair and duration endpoint", () => {
  const w = work();
  w.tasks[0].fixed = false;
  w.tasks[0].frequency = [1, 4];
  w.tasks[1].frequency = [3, 6];
  w.matches[0].a.wait = [2, 4];
  w.matches[0].b.wait = [3, 5];
  w.matches[1].a.wait = [4, 8];
  w.matches[1].b.wait = [1, 2];
  const net: number[] = [],
    means: number[] = [];
  for (let a = 1; a <= 4; a++)
    for (let b = 3; b <= 6; b++)
      for (const gain0 of [-3, 1])
        for (const gain1 of [2, 7]) {
          net.push(a * gain0 + b * gain1);
          means.push((a * gain0 + b * gain1) / (a + b));
        }
  const report = compareWeek(w);
  assert.deepEqual(report.plans.all.net, [Math.min(...net), Math.max(...net)]);
  assert.deepEqual(report.mix.fixed, [Math.min(...means), Math.max(...means)]);
});

test("23,40 · missing review data cannot erase another task's veto, decimal ties are not wins", () => {
  const w = work(1, 0);
  w.matches[1].a.wait = [1.1, 1.1];
  w.matches[1].b.wait = [1, 1];
  w.minimum = 0.1;
  assert.equal(compareWeek(w).choice, "keep");
  w.matches[0].a.correction = undefined;
  w.matches[1].b.correction = [1, 1];
  w.maxReviews = 0;
  assert.equal(compareWeek(w).plans.some.state, "blocked");
});

test("36 · personal estimates have no measured sample ranking", () => {
  const w = work();
  w.matches[1].b.source = "estimate";
  assert.equal(compareWeek(w).mix.observed, undefined);
  assert.ok(compareWeek(w).mix.fixed);
});

test("42 · C cannot be assigned beyond the selected category; its unrequested comparisons are not missing", () => {
  const w = work();
  w.partialOnly = true;
  w.tasks[0].fixed = false;
  w.matches[0].b = { source: "missing", delivered: "unknown", risks: [], count: 0, missing: [] };
  const report = compareWeek(w);
  assert.equal(report.choice, "some");
  assert.equal(report.plans.all.state, "blocked");
  assert.equal(report.plans.all.net, undefined);
  assert.deepEqual(report.uncovered, [0, 0]);
  assert.equal(report.byTask.find((t) => t.id === "brief")?.choice, "keep");
  w.overhead.some.extra = undefined;
  assert.equal(compareWeek(w).choice, "unknown");
});
