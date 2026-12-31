import assert from "node:assert/strict";
import test from "node:test";
import { route } from "@/features/agent/workload-types";
import {
  available,
  blankJob,
  categoriesFor,
  exercise,
  gaps,
  jobSchema,
  lastAttempt,
  merge,
  privacySummary,
  visibleRows,
  type Entry,
} from "@/features/agent/workload-records";
import {
  assignmentKey,
  emptyBook,
  eraseRange,
  revise,
  savedAfterEdit,
  unpack,
} from "@/features/agent/workload-book";
import { prepareWeek } from "@/features/agent/crossover-decision";
import { recover, snapshot } from "@/features/agent/crossover-return";
import { accounts, jobCost } from "@/features/agent/workload-accounts";

const binding = "f".repeat(64);
const week = prepareWeek(
  { ticket: "private-case", routine: "secret-task", content: "body", checks: ["item", "citation"] },
  undefined,
  true,
);
const receipt = snapshot(week, "some", binding),
  categories = categoriesFor(week, "private-model", receipt);
const blank = () => blankJob("job1", "routine");
const journal = () => emptyBook(binding);
const raw = (jobs: Entry[]) => JSON.stringify({ format: "studio.work.events.v1", sample: false, binding, jobs });

test("01 · bind the confirmed assignment rather than the latest forecast, isolate recreated journals and keep legacy receipts readable", async () => {
  assert.ok(jobSchema.safeParse(blankJob("job", "team.daily-1")).success);
  assert.ok(!jobSchema.safeParse(blankJob("job", "../team")).success);
  const copy = structuredClone(week);
  copy.tasks[1].frequency = [6, 6];
  const result = categoriesFor(copy, "private-model", receipt);
  assert.deepEqual(
    result.map((x) => x.planned),
    ["A", "private-model"],
  );
  assert.deepEqual(
    result.map((x) => x.frequency[0]),
    [1, 12],
  );
  const old = recover(JSON.stringify(receipt), binding, week);
  assert.equal(old.journalId, undefined);
  const next = { ...receipt, journalId: crypto.randomUUID() };
  assert.notEqual(await assignmentKey(next), await assignmentKey(old));
  assert.equal(await assignmentKey(next), await assignmentKey(recover(JSON.stringify(next), binding, week)));
});
test("02–05 · final outcome can be recorded alone. New jobs start unknown, amendments stay attached to the same job", () => {
  const j = blank();
  assert.equal(route(j), "unknown");
  assert.equal(route({ ...j, result: "planned" }), "unknown");
  const started = revise(journal(), j, categories);
  const saved = revise(started, { ...j, result: "other" }, categories);
  assert.equal(route(visibleRows(saved.history)[0]), "unknown");
  const done = revise(saved, { ...j, result: "other", attempt: "tried", reason: "quality" }, categories);
  assert.equal(done.history[1].row.result, "other");
  const active = visibleRows(done.history);
  assert.equal(active.length, 1);
  assert.equal(route(active[0]), "fallback");
  const next = available(blankJob("job2", "routine"), active, categories[1]);
  assert.equal(next.slot, 2);
  assert.equal(next.attempt, "unknown");
  assert.equal(next.reason, undefined);
  assert.deepEqual(next.costs, {});
  assert.equal(route({ ...active[0], attempt: "skipped" }), "bypass");
  assert.equal(route({ ...active[0], result: "human" }), "human");
  assert.equal(route({ ...active[0], result: "unfinished" }), "unfinished");
  assert.throws(() => revise(done, { ...active[0], before: { difficulty: "hard" } }, categories));
});
test("06,10 · reject slot collisions. Reclassification recalculates both gaps without claiming extra jobs or changing the receipt", () => {
  const job = blank();
  const extra = { ...blankJob("extra", "incident"), extra: true, slot: undefined };
  const first = revise(revise(journal(), job, categories), extra, categories);
  assert.throws(() => revise(first, { ...job, id: "duplicate" }, categories));
  assert.throws(() => revise(first, { ...job, id: "bad", slot: 13 }, categories));
  const preview = revise(first, { ...job, task: "incident" }, categories);
  assert.deepEqual(
    gaps(visibleRows(first.history), categories).map((x) => x.low),
    [1, 11],
  );
  assert.deepEqual(
    gaps(visibleRows(preview.history), categories).map((x) => x.low),
    [0, 12],
  );
  assert.equal(preview.history.length, 3);
  assert.equal(first.history.length, 2);
  assert.equal(receipt.plan, "some");
});
test("07–08 · two devices and a joint draft yield exactly one delivery, links and contributions require confirmation", () => {
  const entry: Entry = {
    ...blank(),
    task: "incident",
    attempt: "mixed",
    result: "planned",
    parts: ["joint", "planned"],
    link: { first: "first", second: "second", confirmed: true },
  };
  assert.equal(route(entry), "mixed");
  assert.equal(visibleRows(revise(journal(), entry, categories).history).length, 1);
  for (const patch of [
    { parts: undefined },
    { parts: ["planned"] },
    { parts: ["other", "other"] },
    { link: { first: "a", second: "b", confirmed: false } },
    { link: { first: "same", second: "same", confirmed: true } },
  ]) {
    assert.throws(() => revise(journal(), { ...entry, ...patch } as Entry, categories));
  }
  assert.throws(() =>
    merge(raw([entry, { ...blankJob("other", "routine"), link: entry.link }]), binding, false, [], categories),
  );
});
test("09,46 · last switch uses ordered distinct events. Deduplicate replays, reject conflicting data and never reuse cache time", () => {
  const events: Entry["events"] = ["planned", "other", "planned", "other"].map((side, i) => ({
    id: "e" + i,
    side: side as "planned" | "other",
    replay: i === 2,
    seconds: 70,
  }));
  const j: Entry = { ...blank(), result: "other", attempt: "tried", events };
  const once = merge(raw([j, j]), binding, false, [], categories);
  assert.equal(once.added, 1);
  assert.equal(once.duplicates, 1);
  assert.equal(lastAttempt(once.next[0].row)?.id, "e2");
  assert.equal(lastAttempt(once.next[0].row)?.seconds, undefined);
  assert.equal(jobCost(once.next[0].row).complete, false);
  assert.equal(merge(raw([j]), binding, false, once.next, categories).added, 0);
  assert.throws(() => merge(raw([{ ...j, day: 5 }]), binding, false, once.next, categories));
  assert.throws(() => merge(raw([j]), binding, true, [], categories));
  assert.throws(() => merge(raw([j]), "a".repeat(64), false, [], categories));
  assert.throws(() => merge(raw([{ ...j, id: "k2", slot: 2 }]), binding, false, once.next, categories));
  assert.equal(lastAttempt({ ...j, events: events.slice(0, 3) }), undefined);
});
test("21–25 · bypass is not an answer failure. Later rework updates the original delivery once across weeks", () => {
  const row = exercise()[0].row;
  const before = revise(journal(), row, categories);
  const after = revise(
    before,
    {
      ...row,
      costs: { ...row.costs, redo: 30 },
      redoWeek: 1,
      human: "rewrite",
      reuse: "part",
      reason: "quality",
      secondary: "wait",
    },
    categories,
  );
  assert.equal(jobCost(before.history[0].row).net, 8);
  assert.equal(jobCost(visibleRows(after.history)[0]).net, -22);
  assert.equal(accounts(visibleRows(after.history), categories).recorded, 1);
  assert.throws(() => jobSchema.parse({ ...row, reason: "wait", secondary: "wait" }));
  assert.throws(() => jobSchema.parse({ ...row, attempt: "skipped" }));
});
test("44 · range erasure never writes unsaved rows and clears all revisions of an affected job", () => {
  const a = exercise()[0].row,
    b = exercise()[1].row;
  const disk = revise(journal(), a, categories);
  const page = revise(revise(disk, b, categories), { ...a, reason: "quality" }, categories);
  const removal = eraseRange(page, 1, 1);
  assert.equal(removal.revisions, 2);
  assert.deepEqual(
    visibleRows(removal.next.history).map((x) => x.id),
    [b.id],
  );
  assert.equal(savedAfterEdit(removal.next, true, eraseRange(disk, 1, 1).next), null);
  assert.throws(() => savedAfterEdit(removal.next, true));
  assert.equal(savedAfterEdit(page, true, eraseRange(disk, 5, 5).next), JSON.stringify(disk));
  assert.throws(() => eraseRange(page, 5, 2));
  assert.throws(() => unpack(JSON.stringify(page), "b".repeat(64), categories));
  assert.throws(() => unpack(JSON.stringify({ ...page, body: "private" }), binding, categories));
});
test("45–46 · sharing omits rare paths, timestamps, identity, costs, tasks and behavior sequences", () => {
  const rows = visibleRows(exercise());
  const data = privacySummary(rows, true, false);
  assert.equal(data.paths.fallback, "suppressed");
  assert.equal(data.paths.bypass, "suppressed");
  assert.doesNotMatch(JSON.stringify(data), /draft|day|quality|routine|job-|model|gap|wait|receipt|reference/);
  assert.equal(privacySummary(rows.reverse(), true, false).paths.direct, data.paths.direct);
});

test("24 · takeover and delivery are markers, not an invoice for all elapsed time", () => {
  const j: Entry = {
    ...blank(),
    result: "human",
    attempt: "tried",
    human: "rewrite",
    takeover: { start: 30, delivered: 75 },
    costs: { human: 12 },
  };
  assert.equal(jobCost(jobSchema.parse(j)).spent, 12);
  assert.equal(jobCost(jobSchema.parse({ ...j, costs: {} })).missing.includes("human"), true);
  assert.equal(jobSchema.safeParse({ ...j, costs: { human: 46 } }).success, false);
  assert.equal(jobSchema.safeParse({ ...j, takeover: { start: 31, delivered: 30 } }).success, false);
  assert.equal(jobSchema.safeParse({ ...j, result: "unfinished" }).success, false);
  assert.ok(jobSchema.safeParse({ ...j, result: "unfinished", takeover: { start: 30 } }).success);
});
