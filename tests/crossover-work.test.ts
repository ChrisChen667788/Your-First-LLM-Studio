import test from "node:test";
import assert from "node:assert/strict";
import {
  assessJob,
  dayCount,
  readWorkWeek,
  tally,
  toDraft,
  validateWork,
  weeklyRange,
  workDrafts,
  workExample,
} from "@/features/agent/crossover-work";
import type { Task } from "@/features/agent/crossover-types";

const tasks: Task[] = ["incident", "routine"].map((id, i) => ({
  id,
  name: id,
  baseline: "local",
  required: i ? ["body", "citations"] : ["hold"],
  frequency: i ? [12, 12] : [1, 1],
  observed: 0,
  days: {},
  coverage: "estimate",
  fixed: !i,
  critical: !i,
  forbidden: i ? [] : ["proposal"],
  incident: !i,
}));
const work = {
  kind: "original",
  id: "one",
  task: "routine",
  attempts: ["draft", "first_edit", "final"],
  confirmed: "final",
  delivered: ["body"],
};
const day = { date: "2026-01-05", authorized: true, tracked: ["incident", "routine"], missing: [], jobs: [work] };
const payload = (days: unknown[]) =>
  JSON.stringify({ format: "studio.workweek.v1", unit: "week", sample: false, days });
const ledger = (days: unknown[]) => readWorkWeek(payload(days), tasks);
test("01–02 · a decision, its four cells and a multi-pass edit yield two distinct jobs", () => {
  const incident = {
    kind: "original",
    id: "issue",
    task: "incident",
    attempts: ["A0", "B0", "A1", "B1"],
    delivered: [],
  };
  const [d] = ledger([{ ...day, jobs: [work, incident] }]);
  assert.equal(dayCount(d, "routine"), 1);
  assert.equal(dayCount(d, "incident"), 1);
  assert.deepEqual(d.jobs[0].attempts, ["draft", "first_edit", "final"]);
  assert.equal(d.jobs[0].confirmed, "final");
  assert.equal(assessJob(d.jobs[1], []).complete, false);
  assert.throws(() => ledger([{ ...day, jobs: [{ ...work, confirmed: "first_edit" }] }]));
});
test("03 · independent deliveries count separately, copied exports and reconsidered grades do not", () => {
  const other = { ...work, id: "two", attempts: ["another"], confirmed: "another" };
  const regrade = { ...work, kind: "regrade", delivered: ["body", "citations"] };
  const [d] = ledger([{ ...day, jobs: [regrade, { ...work, kind: "copy" }, work, work, other] }]);
  assert.equal(dayCount(d, "routine"), 2);
  assert.equal(d.copies, 3);
  assert.deepEqual(d.jobs[0].delivered, work.delivered);
  for (const extra of [
    { ...work, id: "alias" },
    { ...work, delivered: ["another"] },
    { ...regrade, id: "orphan" },
    { ...other, attempts: ["another", "another"] },
  ])
    assert.throws(() => ledger([{ ...day, jobs: [work, extra] }]));
  assert.throws(() => ledger([day, { ...day, date: "2026-01-06" }]));
});
test("04 · authorized zero, missing, untracked and unavailable days remain different", () => {
  const rows = ledger([
    day,
    { ...day, tracked: [], missing: ["incident"], date: "2026-01-06", jobs: [] },
    { ...day, tracked: [], authorized: false, date: "2026-01-07", jobs: [] },
  ]);
  assert.deepEqual(
    rows.map((r) => dayCount(r, "incident")),
    [0, "missing", "private"],
  );
  assert.equal(dayCount(rows[1], "routine"), "untracked");
  assert.deepEqual(
    tally(
      rows,
      rows.slice(0, 2).map((r) => r.date),
      "incident",
    ),
    { observed: 0, days: { "2026-01-05": 0 }, gap: true },
  );
  for (const selected of [[], [rows[2].date], [day.date, day.date], ["unknown"]])
    assert.throws(() => tally(rows, selected, "routine"));
  assert.throws(() => ledger([{ ...day, authorized: false }]));
  assert.throws(() => ledger([{ ...day, tracked: ["incident"] }]));
  assert.throws(() => ledger([{ ...day, missing: ["routine"] }]));
});
test("05–06 · a measured 12:1 week keeps its distribution after regrading, then estimates are additive", () => {
  const jobs = Array.from({ length: 12 }, (_, i) => ({
    ...work,
    id: "doc" + i,
    attempts: ["text" + i],
    confirmed: "text" + i,
  }));
  const event = { ...work, id: "incident", task: "incident" };
  const log = ledger([
    { ...day, jobs: [event, ...jobs, ...Array.from({ length: 10 }, () => ({ ...event, kind: "regrade" }))] },
  ]);
  const original = workDrafts(tasks.map(toDraft), log, [day.date]);
  const v = validateWork(original);
  assert.ok(v.valid);
  assert.deepEqual(
    v.tasks.map((t) => t.frequency),
    [
      [1, 1],
      [12, 12],
    ],
  );
  assert.deepEqual(
    v.tasks.map((t) => t.observed),
    [1, 12],
  );
  const later = validateWork([original[0], { ...original[1], low: "2", high: "4" }]);
  assert.deepEqual(later.tasks[1].frequency, [14, 16]);
  assert.equal(later.tasks[1].coverage, "estimate");
  assert.equal(later.tasks[1].observed, 12);
  const absent = ledger([{ ...day, tracked: ["routine"] }]);
  const skipped = workDrafts(tasks.map(toDraft), absent, [day.date]);
  assert.equal(validateWork(skipped).tasks[0].coverage, "missing");
  assert.equal(validateWork([{ ...skipped[0], covered: true }, skipped[1]]).tasks[0].coverage, "estimate");
});
test("07 · one week, integral frequencies only, one unambiguous instrument", () => {
  assert.deepEqual(weeklyRange("8", "12"), [8, 12]);
  assert.deepEqual(weeklyRange("0", "0"), [0, 0]);
  for (const input of ["-1", "1.5", "1d", "1e3", "day", "", "13", " 3", "0x2"])
    assert.equal(weeklyRange(input, "12"), undefined);
  for (const bad of [
    payload([day]).replace('"week"', '"day"'),
    payload([day]).replace('"unit":', '"unit":"week","unit":'),
    payload([{ ...day, origin: "extra" }]),
    payload([{ ...day, date: "2026-02-30" }]),
    payload([day, { ...day, jobs: [], date: "2026-01-12" }]),
  ])
    assert.throws(() => readWorkWeek(bad, tasks));
});
test("08 · missing outputs cannot become complete on confirmation or a high regrade", () => {
  const r = ledger([day])[0].jobs[0];
  assert.deepEqual(assessJob(r, tasks[1].required), { missing: ["citations"], complete: false });
  assert.equal(assessJob({ ...r, delivered: ["body", "citations"] }, tasks[1].required).complete, true);
});
test("09–10 · frozen requirements, original baseline and private restrictions survive a separate scenario", () => {
  const draft = tasks.map(toDraft);
  const frozen = validateWork(draft);
  const snapshot = JSON.stringify(frozen.tasks);
  const edited = validateWork([
    draft[0],
    { ...draft[1], task: { ...draft[1].task, baseline: "new" }, required: "body" },
  ]);
  assert.equal(edited.tasks[0].fixed, true);
  assert.deepEqual(edited.tasks[0].forbidden, ["proposal"]);
  assert.equal(edited.tasks[1].baseline, "new");
  assert.equal(JSON.stringify(frozen.tasks), snapshot);
  for (const d of [
    { required: " " },
    { required: "body\nbody" },
    { low: "13" },
    { task: { ...tasks[1], baseline: " " } },
    { task: { ...tasks[1], name: "Incident" } },
  ])
    assert.equal(validateWork([draft[0], { ...draft[1], ...d }]).valid, false);
});
test("sample rows never produce real day counts or carry private evidence", () => {
  const demo = workExample(tasks);
  assert.doesNotMatch(demo, /citations|local|hold/);
  const file = readWorkWeek(demo, tasks);
  const simulated = validateWork(workDrafts(tasks.map(toDraft), file, [day.date]));
  assert.deepEqual(
    simulated.tasks.map((t) => [t.observed, t.days, t.coverage]),
    [
      [0, {}, "estimate"],
      [0, {}, "estimate"],
    ],
  );
});

test("08 · only selected, authorized originals contribute missing outputs, never samples or undone imports", () => {
  const file = ledger([
    day,
    { ...day, date: "2026-01-06", jobs: [{ ...work, id: "second", attempts: ["second"], confirmed: undefined }] },
  ]);
  const snapshot = tasks.map(toDraft);
  const selected = workDrafts(snapshot, file, [day.date]);
  assert.deepEqual(validateWork(selected, [file[0]]).tasks[1].recordedMissing, ["citations"]);
  const both = workDrafts(
    snapshot,
    file,
    file.map((d) => d.date),
  );
  assert.deepEqual(validateWork(both, file).tasks[1].recordedMissing?.sort(), ["body", "citations"]);
  assert.equal(validateWork(selected, [{ ...file[0], sample: true }]).tasks[1].recordedMissing, undefined);
  assert.equal(validateWork(snapshot).tasks[1].recordedMissing, undefined);
});
