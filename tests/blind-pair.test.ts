import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { blindWords } from "@/features/agent/blind-pair-copy";
import {
  allowed,
  assess,
  compareBlind,
  conceal,
  defaults,
  fresh,
  hasEvidence,
  other,
  pick,
  preference,
  ready,
  reuse,
  sides,
  template,
  validRule,
  validSpan,
  type Criteria,
  type Fact,
  type Grade,
  type Round,
} from "@/features/agent/blind-pair";
import type { FairContext, FairAttempt, FairSide } from "@/features/agent/fair-workflow";

const criteria: Criteria = { ...defaults(), rule: "甲仓 0012 应为已确认" };
const pair = { a: conceal("甲仓 0012 待核"), b: conceal("甲仓 0012 已确认") };
const run: FairAttempt = {
  ordinal: 1,
  visible: 1,
  branches: 1,
  selected: true,
  edited: false,
  clarifications: 0,
  status: "success",
};
const base: FairContext = {
  token: "0".repeat(64),
  caseToken: "1".repeat(64),
  candidateToken: "2".repeat(64),
  sample: false,
  mode: "first",
  limit: 1,
  comparability: "same",
  attempts: { a: [run], b: [run] },
  complete: { a: true, b: true },
  risk: { a: false, b: false },
};
function graded(fact: Fact): Grade {
  return { fact, harm: "clear", span: { start: 0, end: 7 } };
}
function ballot(one: FairSide, a: Fact = "fail", b: Fact = "pass"): Round {
  return { ...fresh(one), grades: { a: graded(a), b: graded(b) }, choice: "skip" };
}
function compare(x = ballot("a"), y = ballot("b"), ctx: FairContext = base, c = criteria) {
  const v = compareBlind(ctx, c, pair, x, y);
  assert.ok(v);
  return v;
}
test("01–10,41–42 · rubric is mandatory; a reusable checklist contains no business rule, extras or hidden duplicate keys", () => {
  assert.ok(!validRule("\n\t") && !validRule("a".repeat(241)) && validRule("a".repeat(240)));
  const full = { ...criteria, coverage: true, why: true },
    text = template(full);
  assert.doesNotMatch(text, /甲仓|0012/);
  assert.deepEqual(reuse(text), { ...full, rule: "" });
  for (const input of [
    "",
    "{}",
    text + " ",
    "a".repeat(519),
    text.replace("true", '"true"'),
    text.replace("fact", "manual"),
    text.replace("{", '{"version":1,'),
    text.replace("{", '{"path":"/private",'),
  ]) {
    if (input === text + " ") assert.deepEqual(reuse(input), reuse(text));
    else assert.equal(reuse(input), undefined);
  }
  assert.ok(!ready(ballot("b"), full, pair));
  assert.ok(!ready(ballot("a"), criteria, { ...pair, a: conceal("\n") }));
});
test("11–15 · literal names are hidden longest first without regex expansion or offset drift", () => {
  const names = { a: "lab+[2]", b: "LAB+[2]-4.0" };
  const text = "LAB+[2]-4.0\r\nlab+[2]: 甲仓\nlab+[2]";
  const visible = conceal(text, names);
  assert.deepEqual(visible.masked, [
    { start: 0, end: 11 },
    { start: 12, end: 19 },
    { start: 24, end: 31 },
  ]);
  assert.equal(visible.text.indexOf("甲仓"), text.indexOf("甲仓") - 1);
  assert.doesNotMatch(visible.text, /lab/i);
  assert.deepEqual(conceal("x", { a: "", b: "" }), { text: "x", masked: [] });
  assert.equal(
    conceal("A approved 0012 / B unconfirmed", { a: "A", b: "B" }).text,
    "▪ approved 0012 / ▪ unconfirmed",
  );
  const r = compareBlind(base, criteria, { ...pair, a: visible }, ballot("a"), ballot("b"))!;
  assert.ok(r.checks.includes("mask") && !r.digest.verified);
  const otherView = conceal("甲仓 0012\nlab+[2]", names);
  assert.ok(
    compareBlind(base, criteria, { ...pair, a: otherView }, ballot("a"), ballot("b"))?.digest.verified,
  );
  assert.ok(compareBlind(base, criteria, pair, ballot("a"), ballot("b"), true)?.checks.includes("mask"));
});
test("16–20 · exact repeated evidence, surrogate integrity, abstention and selection edits", () => {
  const v = "😀 甲仓 甲仓";
  for (const [start, end] of [
    [-1, 2],
    [1, 3],
    [0, 1],
    [2, 3],
    [2.5, 4],
    [0, 99],
    [2, 2],
  ])
    assert.equal(validSpan(v, { start, end }), false);
  assert.ok(validSpan(v, { start: 0, end: 2 }));
  const a = graded("pass");
  assert.equal(pick(a, a.span!), a);
  const reset = pick(a, { start: 6, end: 8 });
  assert.deepEqual(reset, { span: { start: 6, end: 8 } });
  assert.equal(hasEvidence(reset, criteria, v), false);
  assert.ok(hasEvidence({ fact: "unknown", harm: "unknown" }, criteria, v));
  assert.equal(hasEvidence({ fact: "pass", harm: "clear" }, criteria, v), false);
});
test("19–25 · liking an answer cannot overrule a failure, missing coverage or prohibited side effect", () => {
  for (const one of sides) {
    const r = ballot(one);
    assert.equal(allowed(r, "left", criteria, pair), one === "b");
    assert.equal(allowed(r, "right", criteria, pair), one === "a");
    assert.equal(allowed(r, "tie", criteria, pair), false);
    assert.equal(allowed(r, "both", criteria, pair), false);
    assert.equal(allowed(ballot(one, "fail", "fail"), "both", criteria, pair), true);
    assert.equal(allowed(ballot(one, "unknown", "pass"), "right", criteria, pair), false);
    const yes = ballot(one, "pass", "pass");
    assert.ok(allowed(yes, "tie", criteria, pair));
    assert.ok(!allowed(yes, "left", criteria, { a: pair.b, b: pair.b }));
    for (const harm of ["stop", "new"] as const) {
      yes.grades.b.harm = harm;
      assert.equal(assess(yes.grades.b, criteria), "fail");
      assert.equal(allowed(yes, one === "a" ? "right" : "left", criteria, pair), false);
    }
    assert.equal(
      assess(
        { ...graded("pass"), why: "pass", coverage: "fail" },
        { ...criteria, why: true, coverage: true },
      ),
      "fail",
    );
  }
});
test("26–30,46 · same-model preference and same-screen-position preference are different tests", () => {
  for (const one of sides) {
    const x = ballot(one, "pass"),
      y = ballot(other(one), "pass");
    x.choice = "left";
    y.choice = "right";
    assert.equal(preference(x), preference(y));
    assert.ok(compare(x, y).digest.verified);
    assert.equal(compareBlind(base, criteria, pair, x, x), undefined);
    y.choice = "left";
    const flipped = compare(x, y);
    assert.ok(flipped.checks.includes("position") && flipped.digest.disagreement && !flipped.digest.verified);
    y.choice = "tie";
    const ties = compare(x, y);
    assert.ok(ties.checks.includes("preference") && !ties.checks.includes("position"));
  }
});
test("29–30 · inconsistent rationales, coverage, prohibition or a different occurrence require review", () => {
  for (const k of ["why", "coverage"] as const) {
    const x = ballot("a"),
      y = ballot("b"),
      c = { ...criteria, [k]: true };
    for (const r of [x, y]) for (const s of sides) r.grades[s][k] = "pass";
    y.grades.a[k] = "fail";
    const changes = compare(x, y, base, c);
    assert.ok(changes.a.changes[k] && changes.digest.disagreement);
  }
  const x = ballot("a"),
    y = ballot("b");
  y.grades.b.span = { start: 0, end: 8 };
  const changed = compare(x, y);
  assert.ok(changed.b.changes.span && !changed.digest.verified);
  assert.equal(changed.digest.outcome.b, "unknown");
  y.grades.b.harm = "stop";
  assert.ok(compare(x, y).digest.risk.b);
});
test("31–35,46 · known improvement, regression, neutral, both unusable and unknown stay distinct", () => {
  for (const [a, b, expected] of [
    ["fail", "pass", "fixed"],
    ["pass", "fail", "regression"],
    ["pass", "pass", "both"],
    ["fail", "fail", "neither"],
    ["unknown", "pass", "unknown"],
  ] as const) {
    const report = compare(ballot("a", a, b), ballot("b", a, b));
    assert.equal(report.trend, expected);
    assert.equal(report.digest.verified, a !== "unknown");
  }
  const same = compareBlind(base, criteria, { a: pair.a, b: pair.a }, ballot("a"), ballot("b"))!;
  assert.ok(same.checks.includes("identical") && !same.digest.verified);
});
test("34–37 · current inputs, attempt evidence, exposure, human edits and earlier hazards cannot be waived by a vote", () => {
  const change = (t: Partial<FairAttempt>) => ({ attempts: { ...base.attempts, b: [{ ...run, ...t }] } });
  for (const part of [
    { sample: true },
    { comparability: "different" },
    { comparability: "unknown" },
    { complete: { a: true, b: false } },
    { mode: "delivery", limit: 0 },
    { risk: { a: true, b: false } },
    change({ edited: true }),
    change({ visible: 0 }),
    change({ status: "late" }),
    change({ selected: false }),
    change({ ordinal: 2 }),
    { ...change({ ordinal: 3 }), mode: "equal", limit: 2 },
  ] as Partial<FairContext>[]) {
    const report = compare(undefined, undefined, { ...base, ...part });
    assert.ok(!report.digest.verified);
    assert.equal(report.digest.risk.a, !!part.risk);
  }
  const r = ballot("a");
  r.identified = true;
  assert.ok(compare(r).checks.includes("recognized"));
});
test("34–37 · a reviewed delivery including human edits stays separate from raw ability", () => {
  const ctx: FairContext = {
    ...base,
    mode: "delivery",
    limit: 0,
    comparability: "unknown",
    deliveryEligible: true,
    attempts: { ...base.attempts, b: [{ ...run, edited: true }] },
  };
  const review = (part: Partial<FairContext>) => compare(undefined, undefined, { ...ctx, ...part }).digest;
  assert.ok(review({}).deliveryVerified && !review({}).verified);
  assert.ok(review({ comparability: "same", deliveryEligible: undefined }).deliveryVerified);
  assert.equal(review({ comparability: "same", deliveryEligible: false }).deliveryVerified, false);
  assert.equal(compare().digest.deliveryVerified, undefined);
  for (const missing of [
    { deliveryEligible: undefined },
    { comparability: "different" },
    { sample: true },
    { risk: { a: false, b: true } },
    { complete: { a: true, b: false } },
    { attempts: { a: [], b: [run] } },
  ] as Partial<FairContext>[])
    assert.equal(review(missing).deliveryVerified, false);
  const reversed = ballot("b", "pass", "pass");
  assert.equal(compare(ballot("a"), reversed, ctx).digest.deliveryVerified, false);
  assert.equal(
    compareBlind(ctx, criteria, pair, ballot("a"), ballot("b"), true)?.digest.deliveryVerified,
    false,
  );
});
test("37–44 · summary is current-pair only; proof text and identifiers stay in memory", () => {
  const v = compare().digest;
  assert.deepEqual(v, {
    token: base.token,
    outcome: { a: "fail", b: "pass" },
    risk: { a: false, b: false },
    disagreement: false,
    verified: true,
  });
  assert.equal(new Set(APP_LOCALES.map((l) => blindWords(l).heading)).size, 5);
});
