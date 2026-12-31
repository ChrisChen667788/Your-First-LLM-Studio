import test from "node:test";
import assert from "node:assert/strict";
import {
  unionSeconds,
  inspectTime,
  readTrace,
  retest,
  simulate,
  timeExample,
  type Trace,
} from "@/features/agent/crossover-time";
import type { Task } from "@/features/agent/crossover-types";

const task = (id: string, n: number): Task => ({
  id,
  name: id,
  baseline: "baseline",
  required: ["summary"],
  frequency: [n, n],
  observed: n,
  days: { Wednesday: n },
  coverage: "observed",
  fixed: id === "incident",
  critical: false,
  forbidden: [],
});
const scope = { tasks: [task("incident", 1), task("routine", 12)], candidate: "second", selected: "routine" };
const raw = () => timeExample(scope);
const load = (data: Trace) => readTrace(JSON.stringify(data), scope);
const result = (data: Trace) => inspectTime(load(data), scope);

test("11 · clock order and explicit order survive shuffled logs. Unknown order remains unproved", () => {
  const x = raw();
  const order = x.jobs.map((j) => j.id);
  x.jobs.reverse();
  assert.deepEqual(
    result(x).ordered?.map((j) => j.id),
    order,
  );
  x.calibrated = false;
  assert.equal(result(x).ordered, undefined);
  assert.equal(result(x).overhead.extra, undefined);
  assert.equal(result(x).background, undefined);
  assert.equal(simulate(x, "batch"), undefined);
  x.order = order;
  assert.deepEqual(
    result(x).ordered?.map((j) => j.id),
    order,
  );
  assert.equal(result(x).steps?.length, 3);
  assert.equal(result(x).observed, undefined);
  x.order = order.slice(1);
  assert.throws(() => load(x));
});

test("12,39 · account for both legs and deduplicate copies. No inferred return trip", () => {
  const x = raw();
  x.changes.push({ ...x.changes[0] });
  x.jobs[0].requests = 3;
  assert.equal(result(x).steps?.length, 3);
  assert.equal(result(x).additional, 30);
  assert.equal(result(x).observed, 93);
  x.changes.splice(1, 1);
  const r = result(x);
  assert.equal(r.firstMissing?.from, "B");
  assert.equal(r.firstMissing?.to, "A");
  assert.equal(r.overhead.extra, undefined);
  assert.equal(r.overhead.incomplete, true);
  assert.equal(simulate(load(x), "queue"), undefined);
  const plan = retest(load(x), scope);
  assert.deepEqual(
    plan.segment.map((j) => j.id),
    ["j1", "j2"],
  );
  assert.equal(plan.count, 4);
  assert.equal(plan.target, "j2");
});

test("13,28 · require joint instance residency and a joint peak. Estimates are separate", () => {
  const x = raw();
  assert.equal(result(x).overhead.space, "measured");
  x.space!.jointPeak = 25;
  assert.equal(result(x).overhead.space, "insufficient");
  x.residence[0].span = [0, 10];
  assert.equal(result(x).coResident, false);
  assert.equal(result(x).overhead.space, "estimate");
  delete x.space!.estimate;
  assert.equal(result(x).overhead.space, "unknown");
  x.calibrated = false;
  x.residence[0].span = [0, 20];
  assert.equal(result(x).coResident, false);
});

test("14–16 · concurrent waits count once. Queue cause requires separate proof", () => {
  const x = raw();
  const [a, b] = x.jobs;
  b.submit = 11;
  b.queued = 11;
  const r = result(x);
  assert.deepEqual(r.rows[1].overlaps, [a.id]);
  assert.equal(r.rows[1].job.queuedBehind, undefined);
  assert.equal(r.observed, 93);
  assert.equal(r.additional, 20);
  assert.equal(r.shared, true);
  assert.equal(r.overhead.incomplete, true);
  b.queuedBehind = a.id;
  assert.equal(result(x).rows[1].job.queuedBehind, a.id);
  b.queuedBehind = "j12";
  assert.throws(() => load(x));
});

test("15–16 · background loading only contributes blocking intervals outside existing waits", () => {
  const x = raw();
  x.changes[0].blocked = [8, 10];
  const b = x.jobs[1];
  b.submit = 22;
  assert.equal(result(x).additional, 19.5);
  b.foreground = false;
  const z = result(x);
  assert.equal(z.additional, 12);
  assert.equal(z.background, 11.5);
  assert.equal(z.taskWait, 54);
  assert.equal(z.observed, 66);
  assert.equal(
    unionSeconds([
      [5, 12],
      [1, 3],
      [2, 6],
      [1, 3],
      [12, 15],
      [9, 10],
    ]),
    14,
  );
  assert.throws(() => unionSeconds([[2, 1]]));
  assert.throws(() => unionSeconds([[0, Infinity]]));
});

test("17–18 · no assumed zero effort. A deadline is checked at final delivery, not first response", () => {
  const x = raw();
  x.jobs[1].review = { confirmed: true, read: 1, check: 2, fix: 4 };
  x.jobs[1].due = x.jobs[1].usable + 1;
  x.jobs[1].delivered = x.jobs[1].usable + 2;
  assert.equal(result(x).review, 7);
  assert.deepEqual(
    result(x).late.map((j) => j.id),
    ["j2"],
  );
  x.jobs[1].review!.confirmed = false;
  assert.equal(result(x).review, undefined);
  delete x.jobs[1].review;
  assert.equal(result(x).review, undefined);
  assert.equal(result(x).overhead.incomplete, true);
});

test("19–20,46 · identical jobs, 12 × 1.5 s savings vs 3 or 1 switches at 10 s", () => {
  const x = load(raw());
  const before = JSON.stringify(x);
  const original = result(x);
  const queue = simulate(x, "queue")!;
  const batch = simulate(x, "batch")!;
  assert.equal(queue.switches, 3);
  assert.equal(batch.switches, 1);
  assert.equal(batch.wait, 73);
  assert.equal(queue.wait, 93);
  assert.deepEqual(batch.jobs.map((j) => j.id).sort(), x.jobs.map((j) => j.id).sort());
  assert.equal(12 * 6 + 9 - original.observed!, -12);
  assert.equal(12 * 6 + 9 - batch.wait, 8);
  assert.equal(before, JSON.stringify(x));
  x.jobs[0].due = 18;
  assert.equal(simulate(x, "batch"), undefined);
  x.jobs[0].due = 900;
  x.jobs[0].movable = false;
  assert.equal(simulate(x, "batch"), undefined);
  x.jobs[0].movable = true;
  x.jobs[1].requires = [x.jobs[0].id];
  assert.equal(simulate(x, "batch"), undefined);
});

test("19,39 · missing or inconsistent direction costs never create a cheaper simulation", () => {
  const x = raw();
  x.changes[2].blocked = undefined;
  assert.equal(result(x).overhead.incomplete, true);
  assert.equal(simulate(x, "batch"), undefined);
  x.changes[2].blocked = [34, 42];
  assert.equal(simulate(x, "batch"), undefined);
  x.jobs[2].earliest = x.jobs[2].submit + 1;
  assert.throws(() => load(x));
});

test("27,42 · plans remain bound to both configurations, task IDs, declared frequency and candidate", () => {
  const x = raw();
  assert.throws(() => readTrace(JSON.stringify(x), { ...scope, candidate: "third" }));
  assert.throws(() => readTrace(JSON.stringify(x), { ...scope, selected: "incident" }));
  const r = inspectTime(x, { ...scope, tasks: [task("incident", 1), task("routine", 9)] });
  assert.equal(r.covered, false);
  assert.equal(r.overhead.extra, undefined);
  x.baselines[0].model = "different";
  assert.throws(() => load(x));
  assert.throws(() => readTrace(JSON.stringify({ ...raw(), path: "/private" }), scope));
  const text = JSON.stringify(raw());
  assert.throws(() => readTrace(text.replace('"unit":"s"', '"unit":"ms","unit":"s"'), scope));
  assert.throws(() => readTrace(text.replace('"unit":"s"', '"unit":"ms"'), scope));
});
