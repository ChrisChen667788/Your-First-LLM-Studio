import test from "node:test";
import assert from "node:assert/strict";
import {
  compareRegistration,
  correctionEffect,
  costSchema,
  costWeek,
  disputed,
  grade,
  pauseClock,
  register,
  resumeClock,
  startClock,
  totalOperations,
  type CostEvent,
  type Mark,
  type Mode,
  type Observation,
  type Pair,
} from "@/features/agent/revision-cost";
import type { Entry } from "@/features/agent/workload-records";
import type { Category } from "@/features/agent/workload-types";

const epoch = new Date(2026, 0, 6, 10).getTime();
const truth: Mark[] = ["same", "same", "same", "changed"];
function finish(mode: Mode, start: number, duration: number): Observation {
  const clock = startClock(start, 0);
  const events: CostEvent[] = (
    mode === "manual" ? (["select", "select", "select", "select"] as const) : (["check", "select"] as const)
  ).map((type, i) => ({ type, at: start + i + 1 }));
  const end = pauseClock(register(clock, "submit"), events, start + duration);
  return { ...grade(truth, [...truth]), sameFiles: true, active: end.spans, counts: end.counts };
}
function exercise(first: Mode, begin = epoch): Pair {
  const manual = finish("manual", first === "manual" ? begin : begin + 11000, 10000);
  const assisted = finish("assisted", first === "assisted" ? begin : begin + 11000, 6000);
  return { first, fields: 4, practiceControlled: true, manual, assisted, actual: "assisted" };
}
const category = (n = 2): Category => ({
  id: "weekly",
  name: "A",
  frequency: [n, n],
  original: "A",
  planned: "B",
  parts: 4,
  fixed: false,
  critical: false,
});
const job = (id: string): Entry => ({
  id,
  slot: 1,
  task: "weekly",
  day: 1,
  extra: false,
  result: "planned",
  attempt: "tried",
  costs: { wait: 10, read: 10, handoff: 1, human: 2, redo: 10 },
  reference: { source: "paired", seconds: 30 },
  risk: false,
});

test("26 · no savings for an incomplete pair, no unchecked answer key", () => {
  const one = { ...exercise("assisted"), manual: undefined };
  assert.deepEqual(compareRegistration(one), { limit: "incomplete" });
  assert.ok(costSchema.safeParse({ pair: one }).success);
  assert.equal(costSchema.safeParse({ pair: { ...one, first: "manual" } }).success, false);
  assert.throws(() => grade([], []));
  assert.throws(() => grade(["uncertain"], ["same"]));
  assert.throws(() => grade(truth, ["changed"]));
});
test("27–29 · only active events, no double pause or replay, unknown time after interruption or rollover", () => {
  let clock = startClock(epoch, 1);
  const events: CostEvent[] = [
    { type: "input", at: epoch - 1 },
    { type: "input", at: epoch + 1 },
    { type: "reselect", at: epoch + 2 },
    { type: "revise", at: epoch + 3 },
    { type: "check", at: epoch + 4 },
    { type: "inspect", at: epoch + 5 },
  ];
  clock = pauseClock(clock, events, epoch + 1000);
  assert.equal(pauseClock(clock, events, epoch + 1500), clock);
  assert.equal(register(clock, "submit"), clock);
  events.push({ type: "input", at: epoch + 1600 });
  clock = resumeClock(clock, epoch + 2000, events.length);
  assert.equal(resumeClock(clock, epoch + 2010, 0), clock);
  events.push({ type: "fill", at: epoch + 2020 }, { type: "undo", at: epoch + 2100 });
  const done = pauseClock(register(clock, "submit"), events, epoch + 2400);
  assert.deepEqual(done.spans, [
    [epoch, epoch + 1000],
    [epoch + 2000, epoch + 2400],
  ]);
  assert.deepEqual(done.counts, {
    select: 0,
    input: 1,
    revise: 1,
    check: 1,
    reselect: 1,
    inspect: 1,
    fill: 1,
    undo: 1,
    submit: 1,
  });
  assert.equal(done.unknown, false);
  for (const bad of [
    pauseClock(clock, events, epoch + 2300, true),
    pauseClock(clock, events, epoch + 86400000),
    pauseClock(clock, events, epoch - 3),
  ]) {
    assert.equal(bad.unknown, true);
    assert.deepEqual(bad.spans, []);
  }
});
test("30 · missed, mismatched and open fields are distinct. Practice, material, or timing gaps suppress claims", () => {
  assert.deepEqual(grade(truth, ["", "added", "uncertain", "changed"]), { missed: 1, wrong: 1, open: 1 });
  const pair = exercise("manual");
  for (const [patch, limit] of [
    [{ wrong: 1 }, "accuracy"],
    [{ missed: 1 }, "accuracy"],
    [{ open: 1 }, "accuracy"],
    [{ sameFiles: false }, "files"],
    [{ active: undefined }, "time"],
    [{ active: pair.manual?.active }, "time"],
  ] as const) {
    assert.equal(compareRegistration({ ...pair, assisted: { ...pair.assisted!, ...patch } }).limit, limit);
  }
  assert.equal(compareRegistration({ ...pair, practiceControlled: false }).limit, "practice");
});
test("31 · one debit per timed registration union in the same weekly cohort", () => {
  const a = job("a"),
    b = { ...job("b"), slot: 2 };
  const report = costWeek(
    [a, b, a, { ...a, id: "trial", trial: true }, { ...b, id: "extra", slot: undefined, extra: true }],
    [category()],
    {
      a: { pair: exercise("assisted") },
      b: { pair: exercise("assisted", epoch + 4000) },
      trial: { pair: exercise("manual") },
    },
    {},
  );
  assert.equal(report.gross, -6);
  assert.equal(report.overhead, 10);
  assert.equal(report.paired, 2);
  assert.equal(report.net, -16);
  const partial = costWeek(
    [a, { ...b, reference: undefined }],
    [category()],
    { a: { pair: exercise("assisted") }, b: { pair: exercise("manual") } },
    {},
  );
  assert.equal(partial.paired, 1);
  assert.equal(partial.pairedNet, -9);
  assert.equal(partial.net, undefined);
  assert.equal(partial.gross, undefined);
});
test("32 · keep manual-only, incomplete and unpaired work in the recorded denominator", () => {
  const list = ["a", "b", "c"].map((id, i) => ({ ...job(id), slot: i + 1 }));
  const report = costWeek(
    list,
    [category(3)],
    { a: { pair: exercise("manual") }, c: { pair: exercise("assisted") } },
    { a: { versions: 3, checked: 4, total: 4 }, c: { versions: 2, checked: 1, total: 3 } },
  );
  assert.deepEqual(
    report.groups.map((x) => [x.scope, x.count, x.pairs, x.faster]),
    [
      ["complete", 1, 1, 1],
      ["missing", 1, 0, 0],
      ["partial", 1, 1, 1],
    ],
  );
  assert.equal(report.net, undefined);
  assert.equal(report.gross, -9);
});
test("33 · isolate one attribution without changing timing or overwriting a known risk", () => {
  const record = job("a");
  const snapshot = structuredClone(record);
  const v = disputed(record, category(), 4, true)!;
  assert.equal(v.charged.verdict, "risk");
  assert.equal(v.excluded.net, 1);
  assert.equal(v.excluded.verdict, "gain");
  assert.equal(v.sensitive, true);
  assert.equal(disputed({ ...record, risk: true }, category(), 4, true)?.excluded.verdict, "risk");
  assert.equal(disputed({ ...record, risk: undefined }, category(), 4, false)?.excluded.verdict, "unknown");
  assert.equal(disputed(record, category(), 11, true), undefined);
  assert.equal(disputed(record, { ...category(), id: "different" }, 4, true), undefined);
  assert.deepEqual(record, snapshot);
});
test("34 · extra context cannot become model credit", () => {
  const x = { requirements: "same", materials: "same", original: 4, candidate: 1 } as const;
  assert.deepEqual(correctionEffect(x), { type: "same", fewer: 3 });
  assert.deepEqual(correctionEffect({ ...x, materials: "extra" }), { type: "extra", fewer: 3 });
  assert.deepEqual(correctionEffect({ ...x, requirements: "different" }), { type: "unknown" });
  assert.equal(costSchema.safeParse({ correction: { ...x, candidate: -1 } }).success, false);
});
test("44 · reject raw events, input text and inconsistent results in local summaries", () => {
  const pair = exercise("manual");
  const m = pair.manual!;
  for (const patch of [
    { events: [] },
    { text: "private" },
    { missed: 4, wrong: 1 },
    { counts: { ...m.counts, submit: 0 } },
    {
      active: [
        [4, 10],
        [5, 12],
      ],
    },
  ]) {
    assert.equal(costSchema.safeParse({ pair: { ...pair, manual: { ...m, ...patch } } }).success, false);
  }
  assert.equal(costSchema.safeParse({ pair, started: epoch }).success, false);
});
test("46,48 · alternating order, synthetic 4 checks vs one group plus one change, same final submission", () => {
  for (const first of ["manual", "assisted"] as const) {
    const p = costSchema.parse({ pair: exercise(first) }).pair!;
    assert.equal(totalOperations(p.manual!), 5);
    assert.equal(totalOperations(p.assisted!), 3);
    assert.deepEqual(compareRegistration(p), { actions: 2, seconds: 4 });
  }
});
test("31–32 · one unpaired log stays in total overhead and group membership is frozen at the original review", () => {
  const p = exercise("manual");
  const a = job("a"),
    b = { ...job("b"), slot: 2, reference: undefined };
  const x = costWeek(
    [a, b],
    [category()],
    {
      a: { pair: { ...p, range: { scope: "partial", versions: 2 } } },
      b: { pair: exercise("assisted", epoch + 20000) },
    },
    { a: { versions: 3, total: 6, checked: 6 } },
  );
  assert.equal(x.totalOverhead, 12);
  assert.equal(x.overhead, 6);
  assert.equal(x.pairedNet, -9);
  assert.equal(x.net, undefined);
  assert.deepEqual(x.groups[0], {
    task: "weekly",
    versions: 2,
    scope: "partial",
    count: 1,
    pairs: 1,
    faster: 1,
  });
  assert.equal(compareRegistration({ ...p, first: "assisted" }).limit, "time");
});
