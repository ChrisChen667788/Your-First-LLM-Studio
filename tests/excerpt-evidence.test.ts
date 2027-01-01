import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { returnWords } from "@/features/agent/return-check-copy";
import {
  addPlan,
  assessChance,
  dayOf,
  emptyJournal,
  evidenceTotals,
  linkEvidence,
  linkedTask,
  observe,
  queue,
  readJournal,
  setVisit,
  unlinkEvidence,
  verifiedSupplement,
  visitsIn,
  type ExcerptSupplement,
  type Task,
} from "@/features/agent/return-check-ledger";
import { privateCopy, planMerge, writeChecked } from "@/features/agent/return-check-archive";

const today = dayOf(),
  identity = { person: 1, opportunity: 1 };
const delivery = { ...identity, number: 1 },
  alternative = { ...identity, number: 2 };
const original: Task = {
  number: 1,
  term: 7,
  start: today,
  scope: "incident",
  independent: true,
  planned: "some",
  hazard: false,
  budget: 12,
};
const source: ExcerptSupplement = {
  token: "a".repeat(64),
  regions: 2,
  gaps: 1,
  sameAttempt: true,
  matched: true,
};
const second = { ...source, token: "b".repeat(64), sameAttempt: false };
const cost = { prepare: 0, correct: 4 };
const first = addPlan(emptyJournal(false), identity, original);
const two = addPlan(first, identity, { ...original, number: 2, scope: "routine" });
const book = setVisit(
  observe(two, delivery, { use: "rollback", environment: "changed", harm: "no", seconds: 8 }),
  identity,
  { kind: "self", confirmed: true },
);
const linked = linkEvidence(book, delivery, source, cost, true);

test("9.377 · 37 · the same attempt under multiple exports maps to only one task in a trial", () => {
  const relinked = linkEvidence(linked, delivery, { ...source, regions: 4 }, { prepare: 5, check: 0 }, true);
  const trial = relinked.chances[0];
  assert.equal(linkedTask(trial, source.token)?.number, 1);
  assert.equal(evidenceTotals(trial).deliveries, 1);
  assert.equal(evidenceTotals(trial).regions, 4);
  assert.throws(() => linkEvidence(linked, alternative, source, {}, true), /duplicate/);
  assert.throws(() => linkEvidence(linked, delivery, second, {}, true), /task/);
  const different = { person: 1, opportunity: 2 };
  const other = addPlan(linked, different, original);
  assert.equal(linkEvidence(other, { ...different, number: 1 }, source, {}, true).chances.length, 2);
  const corrupt = JSON.parse(JSON.stringify(linked));
  corrupt.chances[0].tasks[1].evidence = corrupt.chances[0].tasks[0].evidence;
  assert.throws(() => readJournal(JSON.stringify(corrupt), false));
});

test("9.377 · 37–38 · a user must confirm a matched source, never with a practice record", () => {
  const practice = addPlan(emptyJournal(true), identity, original);
  assert.throws(() => linkEvidence(practice, delivery, source, {}, true));
  assert.throws(() => linkEvidence(book, delivery, source, {}, false));
  assert.throws(() => linkEvidence(book, { ...identity, number: 7 }, source, {}, true));
  for (const patch of [
    { token: "" },
    { token: "/Users/private" },
    { regions: 0 },
    { regions: 1.5 },
    { matched: false },
    { gaps: -1 },
    { sameAttempt: 2 },
    { answer: "not approved" },
    { planned: "all" },
    { proof: { status: "adopted" } },
  ]) {
    const invalid = { ...source, ...patch };
    assert.equal(verifiedSupplement(invalid), undefined);
    assert.throws(() => linkEvidence(book, delivery, invalid as ExcerptSupplement, cost, true));
  }
  assert.throws(() => addPlan(emptyJournal(false), identity, linked.chances[0].tasks[0]));
  assert.throws(() =>
    addPlan(emptyJournal(false), identity, { ...original, ...{ evidence: { ...source, effort: {} } } }),
  );
  assert.throws(() =>
    readJournal(
      JSON.stringify({ ...linked, sample: true, chances: [{ ...linked.chances[0], visit: undefined }] }),
      true,
    ),
  );
});

test("9.377 · 38–39 · attach and unlink preserve forecasts, actual costs, visits and unselected tasks", () => {
  assert.deepEqual(assessChance(linked.chances[0]), assessChance(book.chances[0]));
  assert.deepEqual(visitsIn(linked), visitsIn(book));
  assert.deepEqual(linked.chances[0].tasks[1], book.chances[0].tasks[1]);
  assert.equal(queue(linked).find((x) => x.t.number === 1)!.t.actual!.seconds, 8);
  assert.deepEqual(unlinkEvidence(linked, delivery, source.token), book);
  assert.throws(() => unlinkEvidence(linked, alternative, source.token));
  assert.throws(() => unlinkEvidence(linked, delivery, second.token));
  const both = linkEvidence(linked, alternative, second, {}, true);
  const kept = unlinkEvidence(both, delivery, source.token);
  assert.deepEqual(kept.chances[0].tasks[1], both.chances[0].tasks[1]);
  assert.equal(kept.chances[0].tasks[0].planned, "some");
});

test("9.377 · 39 · device persistence checks stale writers; backups and imported copies cannot grant links", () => {
  const copy = privateCopy(linked);
  assert.doesNotMatch(copy, /evidence|effort|token|regions|correct|aaaaaa/);
  assert.equal(linked.chances[0].tasks[0].evidence?.token, source.token);
  assert.equal(planMerge(linked, copy).existing, 2);
  assert.equal(planMerge(linked, copy).merged, undefined);
  const imported = planMerge(emptyJournal(false), copy).merged!;
  assert.equal(evidenceTotals(imported.chances[0]).deliveries, 0);
  assert.equal(visitsIn(imported).eligible, 0);
  assert.throws(() => planMerge(emptyJournal(false), JSON.stringify(linked)), /device_link/);
  let raw: string | null = null;
  const store = {
    getItem: () => raw,
    setItem: (_k: string, v: string) => {
      raw = v;
    },
    removeItem: () => {
      raw = null;
    },
  };
  const saved = writeChecked(store, null, linked);
  assert.ok(!saved.conflict);
  const active = readJournal(saved.raw!, false);
  assert.deepEqual(active.chances[0].tasks[0].evidence?.effort, cost);
  assert.ok(!writeChecked(store, saved.raw!, unlinkEvidence(active, delivery, source.token)).conflict);
  assert.ok(writeChecked(store, saved.raw!, linked).conflict);
  assert.doesNotMatch(store.getItem()!, /evidence/);
});

test("9.377 · 40 · unknown seconds, measured zero and partial sums are distinct", () => {
  const both = linkEvidence(linked, alternative, second, { check: 0, correct: 5 }, true);
  assert.deepEqual(evidenceTotals(both.chances[0]), {
    deliveries: 2,
    regions: 4,
    stages: [
      { field: "prepare", known: 0, missing: 1 },
      { field: "check", known: 0, missing: 1 },
      { field: "correct", known: 9, missing: 0 },
    ],
  });
  for (const bad of [-1, 0.1, 31536001, NaN, Infinity])
    assert.throws(() => linkEvidence(book, delivery, source, { prepare: bad }, true));
  assert.throws(() => linkEvidence(book, delivery, source, { ...cost, ...{ note: "private" } }, true));
  for (const locale of APP_LOCALES) {
    const labels = returnWords(locale);
    for (const field of [
      "attach",
      "unlink",
      "costHint",
      "linkPrivacy",
      "confirmLink",
      "prepare",
      "correct",
      "verifyTime",
    ] as const)
      assert.ok(labels[field].trim());
  }
});
