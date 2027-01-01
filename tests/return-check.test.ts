import { test } from "node:test";
import assert from "node:assert/strict";
import { APP_LOCALES } from "@/lib/i18n";
import {
  addPlan,
  assessChance,
  backupLimit,
  checkJournal,
  dayOf,
  differences,
  emptyJournal,
  keyOf,
  localKey,
  observe,
  queue,
  readJournal,
  setVisit,
  summaryFor,
  visitsIn,
  type Chance,
  type Journal,
  type Observation,
  type Task,
} from "@/features/agent/return-check-ledger";
import { commit, planMerge, privateCopy, undo, writeChecked } from "@/features/agent/return-check-archive";
import { returnWords } from "@/features/agent/return-check-copy";
import type { TrialDigest } from "@/features/agent/locate-bridge";
import { minimumOpportunities } from "@/features/benchmark/follow-up";
const today = dayOf(Date.parse("2024-02-27T23:53:00Z"));
const end = today + 3;
const original: TrialDigest = {
  sample: false,
  issue: "status",
  verdict: "candidate",
  paired: 6,
  wins: 2,
  losses: 0,
  pending: 0,
  blocked: 0,
};
const address = { person: 1, opportunity: 1 };
const key = { ...address, number: 1 };
const plan: Task = {
  number: 1,
  start: today,
  term: 3,
  planned: "all",
  hazard: false,
  summary: original,
  scope: "incident",
  independent: true,
  budget: 20,
};
const clean: Observation = { day: end, use: "all", environment: "same", harm: "no", seconds: 12 };
const initial = addPlan(emptyJournal(false), address, plan, today);
const observed = observe(initial, key, clean, end);
const planned = observed.chances[0].tasks[0];
const routine: Task = { ...planned, scope: "routine", number: 2 };
function group(...tasks: Task[]): Chance {
  return { ...address, tasks };
}
function result(patch: Partial<Task> = {}, extra: Partial<Observation> = {}) {
  return assessChance(group(planned, { ...routine, ...patch, actual: { ...clean, ...extra } }), end);
}
test("9.360 · manual plans carry no verdict. Reject contaminated digests and mismatched modes", () => {
  assert.equal(summaryFor(undefined, false), undefined);
  assert.deepEqual(summaryFor(original, false), original);
  assert.equal(summaryFor(original, true), undefined);
  for (const patch of [
    { wins: -1 },
    { wins: 5, losses: 2 },
    { blocked: 1.1 },
    { issue: "text" },
    { answer: "private" },
    { paired: 1e20 },
  ]) {
    assert.equal(summaryFor({ ...original, ...patch }, false), undefined);
  }
  const book = addPlan(emptyJournal(true), address, { ...plan, summary: undefined }, today);
  assert.equal(queue(book)[0].t.summary, undefined);
  assert.throws(() => addPlan(emptyJournal(true), address, plan, today));
  assert.throws(() => setVisit(book, address, { kind: "self", confirmed: true }));
});
test("9.361 · a switch has one entry per task. Separate people and later opportunities remain distinct", () => {
  assert.throws(() => addPlan(initial, address, plan, today));
  assert.equal(keyOf({ person: 1, opportunity: 11 }) === keyOf({ person: 11, opportunity: 1 }), false);
  const next = addPlan(
    addPlan(initial, { ...address, person: 2 }, plan, today),
    { ...address, opportunity: 2 },
    plan,
    today,
  );
  assert.equal(next.chances.length, 3);
  const c = assessChance(group(planned, { ...routine, independent: false }), end);
  assert.equal(c.independent, 1);
  assert.equal(c.related, 1);
  assert.equal(c.paired, 12);
  assert.deepEqual(c.categories, ["incident"]);
  assert.equal(c.signal, "coverage");
  assert.throws(() => addPlan(initial, { person: 0, opportunity: 2 }, plan, today));
  assert.throws(() => addPlan(initial, address, { ...plan, number: 1.2 }, today));
});
test("9.362 · lock a prediction before observing. Unknown time, zero and cap equality differ", () => {
  assert.deepEqual(
    [undefined, 0, 20, 21].map((seconds) => differences({ ...planned, actual: { ...clean, seconds } }).over),
    [undefined, false, false, true],
  );
  assert.equal(differences({ ...planned, budget: undefined }).over, undefined);
  assert.equal(differences({ ...planned, budget: 0, actual: { ...clean, seconds: 0 } }).over, false);
  assert.throws(() => addPlan(emptyJournal(false), address, planned, today));
  for (const patch of [{ term: 0 }, { term: 366 }, { budget: -1 }, { budget: 2.1 }, { start: end }]) {
    assert.throws(() => addPlan(emptyJournal(false), address, { ...plan, ...patch }, today));
  }
  assert.throws(() => observe(initial, key, clean, today - 1));
  assert.throws(() => observe(initial, { ...key, number: 8 }, clean, end));
  assert.equal(initial.chances[0].tasks[0].actual, undefined);
  assert.equal(planned.planned, "all");
  assert.equal(planned.start, today);
});
test("9.363 · due date crosses leap day; prioritize overdue entries, including early provisional reviews", () => {
  assert.equal(end, dayOf(Date.parse("2024-03-01T00:00Z")));
  const early = observe(initial, key, clean, today + 1);
  const next = addPlan(early, address, { ...plan, number: 3, start: today + 1 }, today + 1);
  const old = addPlan(next, address, { ...plan, number: 2, term: 1, start: today + 1 }, today + 1);
  const done = observe(old, { ...key, number: 2 }, clean, end);
  const rows = queue(done, end);
  assert.deepEqual(
    rows.map((x) => x.id),
    ["1.1.1", "1.1.3", "1.1.2"],
  );
  assert.deepEqual(
    rows.map((x) => x.info.state),
    ["due", "later", "reviewed"],
  );
  assert.equal(rows[0].info.early, true);
  assert.equal(rows[0].info.comparable, false);
  for (const use of ["lost", "refused", "unused"] as const) {
    const entry = observe(initial, key, { use, environment: "unknown", harm: "unknown" }, end);
    const info = queue(entry, end)[0].info;
    assert.equal(info.complete, false);
    assert.equal(info.change, "missing");
    assert.throws(() => observe(initial, key, { use, environment: "unknown", harm: "no" }, end));
  }
});
test("9.364 · distinguish scope, rollback and drift. Replacing an observation preserves pre-trial evidence", () => {
  const replaced = observe(observed, key, { ...clean, use: "rollback", environment: "changed" }, end + 1);
  assert.equal(planned.actual!.use, "all");
  const update = queue(replaced)[0];
  assert.equal(update.info.change, "rollback");
  assert.equal(update.info.comparable, false);
  assert.deepEqual(update.t.summary, planned.summary);
  assert.deepEqual(undo(commit({ book: observed }, replaced)), { book: observed });
  assert.equal(differences({ ...planned, planned: "some" }).change, "expanded");
  assert.equal(differences({ ...planned, actual: { ...clean, use: "some" } }).change, "reduced");
  assert.equal(differences({ ...planned, planned: "unknown" }).change, "unclear");
  assert.equal(differences({ ...planned, actual: { ...clean, harm: "unknown" } }).change, "unclear");
});
test("9.365 · repeat success cannot cancel a rollback, excessive review or prohibited action", () => {
  const ok = result();
  assert.equal(ok.signal, "consider");
  assert.equal(ok.comparable, 2);
  assert.equal(ok.matched, 2);
  for (const x of [
    { summary: undefined },
    { summary: { ...original, pending: 1 } },
    { summary: { ...original, losses: 1 } },
    { budget: undefined },
    { planned: "unknown" as const },
  ]) {
    assert.equal(result(x).signal, "check");
  }
  assert.equal(result({}, { environment: "changed" }).signal, "check");
  assert.equal(result({}, { seconds: 30 }).signal, "over");
  assert.equal(result({}, { use: "keep" }).signal, "split");
  assert.equal(result({ hazard: true }, { use: "rollback" }).signal, "stop");
  assert.equal(result({ summary: { ...original, blocked: 1 } }).signal, "stop");
  assert.equal(result({ independent: false }, { harm: "yes" }).signal, "stop");
  const rolled = result({}, { use: "rollback", environment: "changed" });
  assert.equal(rolled.signal, "rollback");
  assert.equal(rolled.comparable, 1);
  assert.equal(rolled.conflict, true);
  assert.equal(rolled.rollbacks, 1);
});
function opportunities() {
  let j = emptyJournal(false);
  for (const [i, kind] of (
    ["self", "reminded", "assisted", "declined", "self", "none", "lost", "self"] as const
  ).entries()) {
    const a = { person: 1, opportunity: i + 1 };
    j = addPlan(j, a, plan, today);
    j = setVisit(j, a, { kind, confirmed: i < 4 }, end);
  }
  return addPlan(j, { person: 2, opportunity: 1 }, plan, today);
}
test("9.366, 9.369 · 48 · four pending threshold, five confirmed personal chances and one-step reversal", () => {
  assert.equal(minimumOpportunities, 5);
  const four = addPlan(opportunities(), address, { ...plan, number: 2, start: end }, end);
  const earlier = visitsIn(four);
  assert.equal(earlier.remaining, 1);
  assert.equal(earlier.rate, undefined);
  assert.deepEqual(earlier.totals, {
    self: 1,
    reminded: 1,
    assisted: 1,
    declined: 1,
    none: 1,
    lost: 1,
    pending: 1,
    unconfirmed: 2,
  });
  const five = setVisit(four, { person: 1, opportunity: 5 }, { kind: "self", confirmed: true });
  assert.equal(visitsIn(five).rate, 2 / 5);
  assert.equal(visitsIn(setVisit(five, address, { kind: "declined", confirmed: true })).rate, 1 / 5);
  assert.equal(visitsIn(undo(commit({ book: four }, five)).book).rate, undefined);
  assert.throws(() => setVisit(four, address, { kind: "lost", confirmed: true }));
  assert.equal(visitsIn(emptyJournal(false)).eligible, 0);
});
function storage() {
  let val: string | null = null;
  return {
    getItem(k: string) {
      assert.equal(k, localKey);
      return val;
    },
    setItem(k: string, v: string) {
      assert.equal(k, localKey);
      val = v;
    },
    removeItem(k: string) {
      assert.equal(k, localKey);
      val = null;
    },
  };
}
test("9.367 · optimistic save rejects stale writes and deletes. No silent individual records from sample data", () => {
  const store = storage();
  assert.throws(() => writeChecked(store, null, emptyJournal(true)));
  assert.equal(store.getItem(localKey), null);
  const first = writeChecked(store, null, initial);
  assert.equal(first.conflict, false);
  assert.deepEqual(readJournal(first.raw!, false), initial);
  const second = writeChecked(store, first.raw!, observed);
  assert.equal(second.conflict, false);
  assert.equal(writeChecked(store, first.raw!, initial).conflict, true);
  assert.equal(writeChecked(store, first.raw!, null).conflict, true);
  assert.equal(store.getItem(localKey), second.raw);
  assert.deepEqual(writeChecked(store, second.raw!, null), { conflict: false, raw: null });
  assert.throws(() =>
    writeChecked(
      {
        ...store,
        setItem() {
          throw Error("quota");
        },
      },
      null,
      initial,
    ),
  );
  assert.throws(() => writeChecked({ ...store, setItem() {} }, null, initial));
});
test("9.368 · file shape, duplicates, bounds, mode and chronology fail closed", () => {
  const raw = privateCopy(observed);
  assert.throws(() => readJournal(raw, true));
  assert.throws(() => readJournal(raw, false, end - 1));
  assert.throws(() => readJournal(" ".repeat(backupLimit + 1), false));
  assert.throws(() =>
    readJournal(raw.replace('"sample":false', '"sam\\u0070le":true,"sample":false'), false),
  );
  for (const value of [
    { ...observed, path: "/private" },
    { ...observed, chances: [...observed.chances, ...observed.chances] },
    { ...observed, chances: [group(planned, planned)] },
    { ...observed, chances: [group({ ...planned, actual: { ...clean, day: today - 1 } })] },
    { ...observed, chances: [group({ ...planned, summary: { ...original, sample: true } })] },
  ]) {
    assert.throws(() => checkJournal(value, false));
  }
});
test("9.368 · mixed conflicts block the whole file; valid additions import once. No transferred confirmations", () => {
  const file = opportunities();
  const imported = planMerge(emptyJournal(false), JSON.stringify(file));
  assert.equal(imported.added, 9);
  assert.equal(imported.visits, 8);
  assert.equal(visitsIn(imported.merged!).eligible, 0);
  assert.equal(visitsIn(file).eligible, 4);
  assert.equal(privateCopy(file).includes('"confirmed":true'), false);
  const repeated = planMerge(file, privateCopy(file));
  assert.equal(repeated.existing, 9);
  assert.equal(repeated.merged, undefined);
  const conflict = planMerge(observed, privateCopy(file));
  assert.deepEqual(conflict.conflicts, ["1.1.1"]);
  assert.equal(conflict.added, 8);
  assert.equal(conflict.merged, undefined);
  const wrong = setVisit(file, address, { kind: "lost", confirmed: false });
  assert.deepEqual(planMerge(file, privateCopy(wrong)).conflicts, ["1.1"]);
  assert.deepEqual(undo(commit({ book: initial }, imported.merged!)), { book: initial });
});
test("9.369 · 46 · practice scope, rollback and missing outcome are distinct and never count as visits", () => {
  const j: Journal = checkJournal(
    {
      schema: initial.schema,
      sample: true,
      chances: [
        group(
          { ...planned, summary: undefined },
          { ...routine, summary: undefined, actual: { ...clean, use: "rollback", environment: "changed" } },
          {
            ...plan,
            summary: undefined,
            number: 3,
            actual: { day: end, use: "unused", environment: "unknown", harm: "unknown" },
          },
        ),
      ],
    },
    true,
  );
  const x = assessChance(j.chances[0]);
  assert.equal(x.missing, 1);
  assert.equal(x.matched, 1);
  assert.equal(x.comparable, 1);
  assert.equal(x.rollbacks, 1);
  assert.equal(x.signal, "rollback");
  assert.equal(visitsIn(j).rate, undefined);
});
test("9.369 · 47 · labels cover five locales without empty controls", () => {
  assert.equal(new Set(APP_LOCALES.map((l) => returnWords(l).title)).size, 5);
  for (const locale of APP_LOCALES) assert.ok(Object.values(returnWords(locale)).every((s) => s.trim()));
});
