import test from "node:test";
import assert from "node:assert/strict";
import {
  continuityOf,
  parseSpans,
  recoveryKind,
  timeCost,
  timingSchema,
  type Timing,
} from "@/features/agent/workload-time";
import { gapReview } from "@/features/agent/workload-time-review";
import { jobCost } from "@/features/agent/workload-accounts";
import type { Category, Job } from "@/features/agent/workload-types";

const cat: Category = {
  id: "brief",
  name: "example",
  parts: 1,
  planned: "B",
  original: "A",
  frequency: [2, 2],
  fixed: false,
  critical: false,
};
const unchanged = { instance: "same", template: "same", service: "same", artifact: "same" } as const;
function observation(id: string, delayed = false): Job {
  const sent = delayed ? 90 : 6,
    usable = sent + (delayed ? 13 : 3);
  const timing: Timing = {
    ...unchanged,
    readable: 0,
    opened: 0,
    decided: 5,
    sent,
    connected: sent,
    ready: sent + 2,
    usable,
    blocks: [[sent, usable]],
    visible: "kept",
    resume: "continue",
    device: "local",
    setup: "same1",
    input: 53,
    output: "extract",
    stage: "draft",
    pace: delayed ? "gap" : "continuous",
  };
  return {
    id,
    task: "brief",
    day: 1,
    extra: false,
    result: "planned",
    attempt: "tried",
    timing,
    reference: { source: "paired", seconds: 12 },
    costs: { human: 0, handoff: 0, redo: 0 },
  };
}

test("11 · missing reading markers preserve the possible interval and never turn the whole gap into wait", () => {
  const r = timeCost({ readable: 4, decided: 33, sent: 37, away: [[23, 29]] });
  assert.deepEqual(r.readBounds, [0, 23]);
  assert.equal(r.gap, 33);
  assert.equal(r.read, undefined);
  assert.equal(r.wait, undefined);
  assert.deepEqual(timeCost({ opened: 4, decided: 10, blocks: [] }).readBounds, [6, 6]);
  assert.equal(timeCost({ opened: 4, decided: 10 }).read, undefined);
  assert.equal(timeCost({ opened: 4, sent: 41, blocks: [] }).wait, 0);
  assert.equal(timeCost({ decided: 11, sent: 22 }).readBounds, undefined);
});

test("12 · nested absences, overlapping meetings and intervals outside reading deduct at most once", () => {
  const r = timeCost({
    readable: 0,
    opened: 10,
    decided: 80,
    away: [
      [0, 9],
      [6, 16],
      [17, 40],
      [19, 22],
      [31, 50],
      [77, 100],
    ],
    blocks: [],
  });
  assert.equal(r.excluded, 42);
  assert.equal(r.read, 28);
  assert.deepEqual(parseSpans(" 6-16，17–40, 31～50 "), [
    [6, 16],
    [17, 40],
    [31, 50],
  ]);
  assert.throws(() => parseSpans("3-2"));
  assert.throws(() => parseSpans("1-7,"));
  assert.deepEqual(parseSpans("0"), []);
  assert.equal(parseSpans(" "), undefined);
});

test("13,26,46 · a single paid interval cannot count as reading, waiting and absence", () => {
  const timing: Timing = {
    readable: 1,
    opened: 2,
    decided: 22,
    sent: 28,
    away: [
      [3, 7],
      [4, 6],
    ],
    blocks: [
      [6, 10],
      [22, 25],
      [6, 8],
    ],
  };
  const r = timeCost(timing);
  assert.equal(r.wait, 6);
  assert.equal(r.read, 13);
  assert.equal(r.overlap, 3);
  assert.equal(r.excluded, 4);
  assert.equal(jobCost({ ...observation("a"), timing }).spent, 19);
  const away = timeCost({ opened: 0, decided: 1204, away: [[2, 1202]], blocks: [[1, 1203]] });
  assert.equal(away.read, 2);
  assert.equal(away.wait, 2);
});

test("14–15 · reasons remain explicit, normal gaps stay scoped to a task and no retention threshold is inferred", () => {
  const j = observation("1"),
    k = observation("2", true);
  k.timing!.cause = "disconnect";
  for (const cause of ["disconnect", "quit", "unknown"] as const) {
    k.timing!.cause = cause;
    const r = gapReview(
      [j, k, { ...j, id: "3", extra: true }, { ...j, id: "4", trial: true }, { ...j, id: "5", task: "other" }],
      cat,
    );
    assert.equal(r.count, 1);
    assert.deepEqual(r.range, [6, 6]);
    assert.equal(r.observations[1].cause, cause);
    assert.equal(r.extra, undefined);
    assert.ok(!("threshold" in r));
  }
  k.timing!.cause = "pause";
  assert.deepEqual(gapReview([j, k], cat).range, [6, 90]);
});

test("16 · unchanged model name or partial identity cannot prove uninterrupted recovery", () => {
  assert.equal(continuityOf({}).state, "unknown");
  for (const field of ["instance", "service", "artifact", "template"] as const) {
    const k = observation("b", true);
    k.timing![field] = "changed";
    assert.deepEqual(continuityOf(k.timing!).changed, [field]);
    assert.equal(gapReview([observation("a"), k], cat).links.length, 0);
    delete k.timing![field];
    assert.equal(continuityOf(k.timing!).state, "unknown");
    assert.equal(gapReview([observation("a"), k], cat).extra, undefined);
  }
});

test("17,19 · rereading visible text requires no new inference, readiness alone gives no usable output", () => {
  assert.equal(recoveryKind({ resume: "read", visible: "kept" }), "read");
  assert.equal(recoveryKind({ resume: "continue" }), "unknown");
  assert.equal(recoveryKind({ resume: "restart", visible: "lost" }), "restart");
  assert.equal(timeCost({ resume: "read", visible: "kept", sent: 5, usable: 9 }).response, undefined);
  assert.equal(timeCost({ sent: 3, connected: 5, ready: 8 }).response, undefined);
  assert.equal(timeCost({ connected: 5, ready: 8, sent: 9, usable: 16 }).response, 7);
  for (const bad of [
    { readable: 8, decided: 6 },
    { ready: 7, connected: 9 },
    { usable: 8, ready: 9 },
    { sent: 8, usable: 7 },
    { resume: "read", visible: "lost" },
    { device: "/path" },
    { output: "private text" },
    { answer: "secret" },
    { blocks: [[-1, 1]] },
    { away: [[10, 8]] },
    { input: 0 },
    { usable: Infinity },
    { opened: 604801 },
  ])
    assert.equal(timingSchema.safeParse(bad).success, false);
});

test("18 · mismatched device, stage, input size, setup or output requirement leaves only observations", () => {
  for (const edit of [
    { stage: "check" },
    { input: 54 },
    { device: "remote" },
    { output: "compose" },
    { setup: "different" },
    { resume: "restart" },
    { usable: undefined },
    { pace: "continuous" },
  ] as const) {
    const k = observation("b", true);
    const r = gapReview([observation("a"), { ...k, timing: { ...k.timing, ...edit } }], cat);
    assert.equal(r.observations.length, 2);
    assert.equal(r.links.length, 0);
    assert.equal(r.projected, undefined);
  }
});

test("20 · weighted delay attribution changes a category's time sign without charging a second recovery", () => {
  const a = observation("a"),
    b = observation("b", true);
  const initial = structuredClone(b);
  const r = gapReview([a, b], cat);
  assert.equal(r.actual, -2);
  assert.deepEqual(r.extra, [10, 10]);
  assert.deepEqual(r.projected, [8, 8]);
  assert.equal(r.flip, true);
  assert.deepEqual(b, initial);
  assert.equal(jobCost(b).spent, 18);
  const extra = observation("c");
  extra.timing!.usable = 11;
  extra.timing!.blocks = [[6, 11]];
  const many = gapReview([a, b, extra, { ...b, id: "d" }], { ...cat, frequency: [4, 4] });
  assert.deepEqual(many.extra, [16, 20]);
  assert.equal(many.links.length, 2);
  const partial = gapReview([a, b], { ...cat, frequency: [2, 3] });
  assert.equal(partial.actual, undefined);
  assert.equal(partial.projected, undefined);
  assert.equal(partial.flip, false);
  assert.equal(gapReview([a, { ...b, reference: undefined }], cat).actual, undefined);
});
