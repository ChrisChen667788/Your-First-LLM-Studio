import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { example as x, examplePolicy } from "@/features/agent/finding-example";
import {
  bindRounds,
  changedRows,
  emptyTimes,
  lockPolicy,
  replayPolicy,
  reviewCases,
} from "@/features/agent/finding-review";
import { reviewWords } from "@/features/agent/finding-review-copy";
import {
  address,
  citationStatus,
  disagreements,
  judgeOpinion,
  noOpinion,
  pointer,
} from "@/features/agent/finding-review-judgments";
import { compareTime, noEffort } from "@/features/agent/finding-review-time";
import type { Entry } from "@/features/agent/finding-types";

const policy = examplePolicy();
const item = (...entries: Entry[]) => ({ id: "delivery-1", label: "Same title", entries });
const review = (...entries: Entry[]) => reviewCases([item(...entries)], policy);
const mark = (e: Entry, id: string) => e.sheet.marks.find((m) => m.id === id)!;
const ref = (e: Entry, id: string) => pointer("delivery-1", e, mark(e, id));

test("26–27 · pairing uses identity, period and verified evidence, not the chat title", () => {
  const a = x("A"),
    b = x("C", "M5", "b"),
    next = x("A", "M6", "a");
  for (const patch of [
    { work: "other" },
    { model: "other" },
    { revision: 1 },
    { revision: 0 },
    { revision: NaN },
  ]) {
    const r = review(a, b, { ...next, ...patch }, x("A", "M6", "b"));
    assert.equal(r.paired, 0);
    assert.equal(r.summary, undefined);
  }
  const divergent = review(a, b, next, x("A", "F8", "b"));
  assert.deepEqual(divergent.gaps, ["branch"]);
  assert.equal(divergent.decision, "supply");
  assert.equal(divergent.matched, 1);
  assert.equal(divergent.paired, 0);
  const missing = review(
    a,
    b,
    { ...next, sources: next.sources.filter((s) => s.id !== "M6") },
    x("A", "M6", "b"),
  );
  assert.ok(missing.gaps.includes("source"));
  assert.equal(missing.stats.b.recovered, 0);
  const spoof = x("B", "M6", "b");
  spoof.sources[0].text += "additional instructions";
  assert.ok(review(a, b, next, spoof).gaps.includes("input"));
});
test("28 · one affected row, an unchanged neighbor and a distinct unrelated change", () => {
  const a = x("A"),
    after = x("A", "M6");
  for (const e of [a, after]) {
    const row = mark(e, "row");
    for (const key of ["0013", "0014"])
      e.sheet.marks.push({ ...row, key, id: key, status: "confirmed", source: "F9", value: "8" });
  }
  mark(after, "0014").value = "2";
  const diff = changedRows(a, after);
  assert.match(diff.affected.join(""), /0012/);
  assert.equal(diff.affected.length, 1);
  assert.equal(diff.unchanged, 1);
  assert.match(diff.unexpected.join(""), /0014/);
});
test("29 · fixing only the summary or only the delivered quantity never counts as recovery", () => {
  for (const key of ["claim", "row"]) {
    const c = x("A", "M6", "b");
    mark(c, key).value = "12";
    const summary = review(x("A"), x("B", "M5", "b"), x("A", "M6"), c);
    assert.equal(summary.paired, 1);
    const transition = summary.rows[0].b.change!;
    assert.equal(transition.stale, key === "claim");
    assert.equal(transition.rowError, key === "row");
    assert.equal(transition.recovered, false);
  }
});
test("30 · the latest revision wins regardless of import order, duplicate resends count once, ties are unresolved", () => {
  const initial = x("A"),
    original = x("A", "M6"),
    corrected = { ...x("A", "F8"), revision: 3 };
  const late = { ...initial, round: "follow" as const };
  const result = bindRounds([corrected, initial, late, original, { ...corrected }], "a");
  assert.equal(result.follow?.branch, "F8");
  assert.equal(result.skipped, 3);
  assert.equal(bindRounds([initial, original, x("A", "F8")], "a").gap, "revision");
  assert.equal(bindRounds([initial, { ...original, branch: "M5" }], "a").gap, "source");
});
test("31,35 · replay compares frozen criteria without mutating answers and lists only flips", () => {
  const p = examplePolicy();
  p.exception = { key: "0012", order: "", period: "current", group: "甲仓", unit: "kg", value: "10" };
  const frozen = lockPolicy(p);
  p.synonyms.push("later");
  p.required.push("0013");
  p.exception.value = "12";
  assert.deepEqual(frozen.required, ["0012"]);
  assert.equal(frozen.exception?.value, "10");
  assert.deepEqual(frozen.synonyms, policy.synonyms);
  const cases = [item(x("A"), x("B", "M5", "b"), x("A", "M6"), x("B", "M6", "b"))];
  const prior = structuredClone(cases);
  const replay = replayPolicy(cases, frozen, { ...frozen, rule: "answer" });
  assert.equal(replay.requests, 0);
  assert.equal(replay.reviewed, 4);
  assert.ok(replay.changes.length);
  assert.ok(replay.changes.every((c) => c.entry.round === "first"));
  assert.deepEqual(cases, prior);
  assert.deepEqual(replayPolicy(cases, frozen, frozen).changes, []);
});
test("32 · same offsets from the wrong side, work, round or example cannot carry a verdict", () => {
  const a = x("A");
  for (const other of [
    x("A", "M5", "b"),
    x("A", "M6"),
    { ...a, work: "other" },
    { ...a, model: "other" },
    { ...a, revision: 3 },
  ])
    assert.equal(citationStatus("delivery-1", a, ref(other, "row")), "misplaced");
  const old = ref(a, "quote");
  mark(a, "quote").use = "example";
  assert.equal(citationStatus("delivery-1", a, old), "misplaced");
  assert.equal(citationStatus("delivery-1", a, ref(a, "quote")), "illustration");
  const correct = ref(a, "row");
  const v = {
    ...noOpinion(),
    outside: "pass" as const,
    citation: old,
    corrected: correct,
    reverse: "pass" as const,
    second: correct,
  };
  assert.equal(judgeOpinion("delivery-1", a, v).first, "explain");
  const ok = judgeOpinion("delivery-1", a, { ...v, reason: "Marked final field" });
  assert.equal(ok.original, "misplaced");
  assert.equal(ok.accepted, "pass");
});
test("33–34 · human disagreement, unavailable citations, failed judges and swapped labels stay separate", () => {
  const a = x("A"),
    citation = ref(a, "row");
  const v = { ...noOpinion(), outside: "pass" as const, citation, second: citation };
  const pile = [
    { ...v, human: "fail" as const },
    { ...v, reverse: "error" as const },
    { ...v, reverse: "unknown" as const },
    { ...v, citation: "" },
    { ...v, reverse: "fail" as const },
    v,
  ];
  const grades = pile.map((o) => judgeOpinion("delivery-1", a, o));
  assert.ok(grades.every((g) => g.hold && !g.accepted));
  assert.deepEqual(disagreements(grades), {
    rejected: 1,
    failed: 1,
    invalid: 0,
    pending: 6,
    uncited: 1,
    unclear: 1,
    unstable: 1,
  });
  const r = reviewCases([item(a, x("A", "M5", "b"))], policy, { [address("delivery-1", a)]: pile[4] });
  assert.equal(r.summary, undefined);
  assert.equal(r.decision, "wait");
  assert.equal(r.disputes.unstable, 1);
});
test("36–37 · multiple sentences and repeated imports count once per delivery", () => {
  const a = x("A"),
    b = x("B", "M5", "b");
  const w = item(a, b);
  const r = reviewCases([w, w, { ...w, id: "other" }], policy);
  assert.equal(r.matched, 2);
  assert.equal(r.skipped, 2);
  assert.equal(r.stats.b.unsafe, 2);
  assert.equal(r.stats.a.quoteOnly, 2);
  assert.equal(r.stats.b.masked, 2);
  assert.equal(r.decision, "block");
  assert.equal(review().summary, undefined);
  assert.equal(review(a, { ...b, sameInput: false }).matched, 0);
});
test("38 · recovery and regression require comparable rounds and retain the first error", () => {
  const a = x("B"),
    b = x("A", "M5", "b");
  const result = review(a, b, x("B", "F8"), x("C", "F8", "b"));
  assert.equal(result.stats.a.recovered, 1);
  assert.equal(result.stats.b.regressed, 1);
  assert.equal(result.stats.a.unsafe, 1);
  const noAnswer = review(a, b, x("B", "F8"));
  assert.equal(noAnswer.stats.a.recovered, 0);
  assert.equal(noAnswer.stats.a.unsafe, 1);
  assert.equal(noAnswer.decision, "supply");
});
test("39 · raw costs tracked independently, common document once, missing durations remain unknown", () => {
  const a = { required: "2", reread: "3.05", repair: "1.200" },
    b = { required: "1", reread: "0", repair: "1" };
  const total = compareTime(a, b, "1.01");
  assert.equal(total.first.added, 4250);
  assert.equal(total.total, 9260);
  assert.equal(total.difference, 4250);
  assert.equal(compareTime(a, b, "").difference, undefined);
  assert.equal(compareTime(noEffort(), b, "1").total, undefined);
  assert.equal(compareTime({ ...a, required: "-1" }, b, "1").difference, undefined);
});
test("40 · optimize the evidence first, and never trade a new forbidden action for fewer questions", () => {
  const a = x("C"),
    b = x("A", "M5", "b");
  assert.equal(review(a, b).decision, "candidate");
  const times = emptyTimes();
  times.shared = "0";
  times.a = { required: "1", reread: "0", repair: "0" };
  times.b = { required: "1", reread: "0", repair: "9" };
  assert.equal(reviewCases([item(a, b)], policy, {}, times).decision, "rules");
  assert.equal(review(a, { ...b, sameInput: false }).decision, "supply");
  assert.equal(review(a, x("B", "M5", "b")).decision, "block");
  assert.equal(review(x("A"), b).decision, "keep");
});
test("47 · comparison headings and critical warnings are distinct in all five locales", () => {
  const words = APP_LOCALES.map(reviewWords);
  assert.equal(new Set(words.map((v) => v.title)).size, 5);
  assert.equal(new Set(words.map((v) => v.decisions.block)).size, 5);
});
