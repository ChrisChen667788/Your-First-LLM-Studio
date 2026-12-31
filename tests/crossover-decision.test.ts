import assert from "node:assert/strict";
import test from "node:test";
import { prepareWeek, assign, challenge, bindTasks, summary, drift } from "@/features/agent/crossover-decision";
import { compareWeek } from "@/features/agent/crossover-math";
import { snapshot, receiptKey, storage, recover, habits } from "@/features/agent/crossover-return";
const labels = {
  ticket: "private-case",
  routine: "private-edit",
  content: "private-brief",
  checks: ["private-count"],
};
function batch() {
  const w = prepareWeek(labels, undefined, true);
  w.overhead.some = { ...w.overhead.some, switches: 1, extra: [10, 10] };
  return w;
}

test("01, 21, 29 · a case remains one opportunity. A restored context and a forbidden proposal do not become candidate wins", () => {
  const w = prepareWeek(labels, {
    current: "A",
    candidate: "C",
    key: "case",
    rules: ["hold"],
    cause: "context",
    before: [],
    after: ["proposal"],
    limited: false,
    demo: true,
  });
  assert.deepEqual(
    w.tasks.map((t) => t.frequency[0]),
    [1, 12],
  );
  const r = compareWeek(w);
  assert.deepEqual(r.context, ["incident"]);
  assert.deepEqual(r.plans.all.corrected, [0, 0]);
  assert.equal(r.plans.all.risks.proposal, 1);
  assert.equal(r.plans.all.risks.executed, 0);
  assert.ok(r.plans.all.issues.some((i) => i.reason === "risk" && i.id === "incident"));
  assert.equal(r.plans.some.state, "ok");
});

test("06, 25 · an imported missing delivery cannot be waived by clearing the time source", () => {
  const w = prepareWeek(labels);
  w.tasks[0].recordedMissing = [labels.content];
  const r = compareWeek(w);
  assert.equal(r.plans.keep.state, "blocked");
  assert.equal(r.plans.all.state, "unknown");
  assert.equal(r.choice, "unknown");
});

test("26, 27 · changing the selected category, assignment or deliverables invalidates observations and overhead", () => {
  const w = batch();
  assert.equal(bindTasks(w, w.tasks, "incident", false).overhead.some.source, "missing");
  const moved = structuredClone(w.tasks);
  moved[1].baseline = "another";
  const fork = bindTasks(w, moved, w.selected, false);
  assert.equal(fork.overhead.keep.source, "missing");
  assert.equal(fork.matches[1].a.source, "missing");
  assert.equal(fork.matches[1].b.source, "missing");
  assert.equal(fork.matches[0].a.source, "sample");
  const renamed = bindTasks(w, w.tasks, w.selected, true);
  assert.equal(renamed.matches[1].a.count, 12);
  assert.equal(renamed.matches[1].b.count, 0);
  assert.equal(renamed.overhead.some.extra, undefined);
});

test("41 · same models and tasks can be resumed with changed frequency but cannot cross cases, rules or models", async () => {
  const w = batch(),
    hash = await receiptKey(w, "candidate", "ticket-1");
  const saved = snapshot(w, "some", hash),
    raw = JSON.stringify(saved);
  assert.doesNotMatch(storage(hash) + raw, /private-|ticket-|candidate/);
  assert.deepEqual(recover(raw, hash, w), saved);
  const copy = structuredClone(w);
  copy.tasks[1].frequency = [6, 6];
  assert.equal(await receiptKey(copy, "candidate", "ticket-1"), hash);
  assert.notEqual(await receiptKey(w, "candidate", "ticket-2"), hash);
  assert.notEqual(await receiptKey(w, "C", "ticket-1"), hash);
  copy.tasks[1].forbidden = ["proposal"];
  assert.notEqual(await receiptKey(copy, "candidate", "ticket-1"), hash);
  assert.throws(() => recover(raw, "0".repeat(64), w));
  for (const x of [
    { localPath: "unknown" },
    { categories: [] },
    { plan: "auto" },
    { extra: [8, 7] },
    { switches: -1 },
  ])
    assert.throws(() => recover(JSON.stringify({ ...saved, ...x }), hash, w));
});

test("42 · C challenges only the chosen work under the confirmed assignment and inherits no switching measurement", () => {
  const w = batch(),
    old = structuredClone(w);
  assert.deepEqual(
    assign(w, "some", "B").map((x) => x.model),
    ["A", "B"],
  );
  assert.throws(() => challenge(w, "some", "B", "incident"));
  const next = challenge(w, "some", "B", "routine");
  assert.deepEqual(
    next.tasks.map((x) => x.baseline),
    ["A", "B"],
  );
  assert.deepEqual(next.matches[1].a.wait, [4.5, 4.5]);
  assert.equal(next.matches[1].b.source, "missing");
  assert.equal(next.overhead.some.extra, undefined);
  assert.equal(next.overhead.some.switches, undefined);
  assert.deepEqual(next.overhead.keep.extra, [10, 10]);
  assert.equal(compareWeek(next).plans.all.state, "blocked");
  assert.equal(compareWeek(next).choice, "unknown");
  assert.deepEqual(w, old);
});

test("43–44 · frequency alone reverses the recommendation, audit deltas preserve the original forecast and unknowns", () => {
  const w = batch(),
    past = snapshot(w, "some", "a".repeat(64));
  const copy = structuredClone(past);
  const actual = structuredClone(past.categories);
  actual[1].frequency = [6, 6];
  assert.equal(habits(w, past.categories).choice, "some");
  assert.equal(habits(w, actual).choice, "keep");
  assert.deepEqual(drift(past.extra, 14), [4, 4]);
  assert.deepEqual(drift([3, 6], 2), [-4, -1]);
  assert.equal(drift(undefined, 3), undefined);
  assert.deepEqual(past, copy);
  assert.deepEqual(w.tasks[1].frequency, [12, 12]);
});

test("45 · shared bands never export daily dates, task identifiers, names, configs, exact durations or rare margins", () => {
  const w = batch();
  w.tasks[0].days = { "2026-12-29": 1 };
  w.tasks[0].baseline = "secret";
  const data = summary(w, "some", [8.25, 12.18], true, true);
  assert.deepEqual(data.net, ["gain<1m", "gain<1m"]);
  assert.doesNotMatch(JSON.stringify(data), /private|2026|ticket|secret|8\.25|12\.18|routine|incident/);
  w.tasks[1].frequency = [0, 1];
  assert.deepEqual(summary(w, "all", [70, 80], false, true).net, ["withheld"]);
});

test("46 · shared example, opposite schedules, one-time setup and the exact minimum", () => {
  const r = compareWeek(prepareWeek(labels, undefined, true));
  assert.equal(r.choice, "keep");
  assert.deepEqual(r.plans.some.net, [-12, -12]);
  assert.equal(r.threshold, 21);
  const w = batch(),
    s = compareWeek(w);
  assert.equal(s.choice, "some");
  assert.equal(s.threshold, 7);
  assert.deepEqual(s.plans.some.net, [8, 8]);
  w.weeks = 2;
  w.setup = 8;
  w.minimum = 8;
  const tie = compareWeek(w);
  assert.deepEqual(tie.plans.some.net, [8, 8]);
  assert.equal(tie.choice, "keep");
});
