import assert from "node:assert/strict";
import { test } from "node:test";
import type { LocateSeed } from "@/features/agent/locate-bridge";
import {
  blankForm,
  exercise,
  header,
  line,
  makePlan,
  maxLength,
  readReceipts,
  rehearsal,
  seedBlock,
  template,
  type Form,
  type Plan,
  type Slot,
  type Scenario,
  type Grade,
} from "@/features/agent/trial-pair-plan";
import { inspect, nextSteps } from "@/features/agent/trial-pair-review";
import { trialWords } from "@/features/agent/trial-pair-copy";
import { trialReasons } from "@/features/agent/trial-pair-reasons";
import { APP_LOCALES } from "@/lib/i18n";

const seed: LocateSeed = {
  sample: true,
  issue: "status",
  accepted: 1,
  pending: 0,
  highRisk: 1,
  unmatched: 0,
  missingAnswers: 0,
  changedSource: false,
};
function plan(patch: Partial<Form> = {}): Plan {
  const out = makePlan({ ...exercise(), ...patch });
  if (typeof out === "string") throw new Error(out);
  return out;
}
const p = plan();
const trial = (scenario: Scenario) => inspect(seed, p, rehearsal(seed, p, scenario));
const graded = (f: (slot: Slot) => Grade, plan = p) =>
  inspect(seed, plan, plan.slots.map((s, i) => line(s, "x" + i, "fresh", f(s))).join("\n"));
const original = () => rehearsal(seed, p, "fixed").split("\n");
const slot = p.slots[0];
const first = line(slot, "r1", "fresh", "ok");

test("01–05 · unresolved location, different revision and no reorder permission gate the same work", () => {
  assert.equal(makePlan(blankForm()), "size");
  assert.equal(makePlan({ ...exercise(), reorderable: false }), "permission");
  assert.equal(seedBlock(seed), undefined);
  for (const change of [
    { pending: 1 },
    { missingAnswers: 1 },
    { unmatched: 1 },
    { accepted: 0 },
    { changedSource: true },
  ]) {
    const s = { ...seed, ...change };
    const result = inspect(s, p, rehearsal(seed, p, "fixed"));
    assert.equal(result.digest.verdict, "insufficient");
    assert.equal(result.reason, change.changedSource ? "materials" : "unresolved");
    assert.equal(nextSteps(result, "20").allocated.length, 0);
  }
  assert.throws(() => rehearsal({ ...seed, sample: false }, p, "fixed"));
});
test("06–08 · preserve Unicode aliases and leading zeroes; refuse duplicate aliases, hidden controls or absent target", () => {
  const x = plan({ rows: "0012\t甲仓\n12 乙倉" });
  assert.deepEqual(x.layouts[1].rows, ["甲仓", "0012", "12", "乙倉"]);
  for (const [rows, reason] of [
    ["0012 X", "size"],
    ["0012 乙 乙", "repeat"],
    ["0012 e\u0301 é", "repeat"],
    ["0012 a b\u202e", "alias"],
    ["A B C", "target"],
    ["0012 =B3 D", "alias"],
  ])
    assert.equal(makePlan({ ...exercise(), rows }), reason);
});
test("09–10 · 3 to 60 rows move one item only, original appears once even for even lists", () => {
  for (let n = 3; n <= 60; n++) {
    const ids = Array.from({ length: n }, (_, i) => String(i));
    for (const idx of new Set([0, Math.floor(n / 2), n - 1])) {
      const target = ids[idx];
      const q = plan({ rows: ids.join(" "), target });
      const positions = new Set([0, Math.floor((n - 1) / 2), n - 1, idx]);
      assert.equal(q.layouts.length, positions.size);
      assert.deepEqual(
        q.layouts.filter((x) => x.original).map((x) => x.rows),
        [ids],
      );
      for (const x of q.layouts) {
        assert.equal(x.rows[x.position - 1], target);
        assert.deepEqual(
          x.rows.filter((k) => k !== target),
          ids.filter((k) => k !== target),
        );
      }
    }
  }
});
test("11–15 · require builds and evidence aliases, bound repetitions and preserve the frozen permutation", () => {
  for (const patch of [{ A: "" }, { B: exercise().A }, { A: "=A11" }])
    assert.equal(makePlan({ ...exercise(), ...patch }), "models");
  for (const patch of [{ settings: "" }, { evidence: "rev 2" }])
    assert.equal(makePlan({ ...exercise(), ...patch }), "conditions");
  for (const rounds of ["0", "6", "1.0", " 1", "01", "a"])
    assert.equal(makePlan({ ...exercise(), rounds }), "rounds");
  const q = plan({ rows: "z y 0012 a b c d", rounds: "5" });
  assert.equal(q.slots.length, 40);
  assert.equal(new Set(q.slots.map((x) => x.id)).size, 40);
  assert.deepEqual(
    q.layouts.map((x) => x.position),
    [1, 4, 7, 3],
  );
});
test("16–20 · TSV template accepts empty rows, CRLF and partial results; malformed input cannot count", () => {
  const t = template(p);
  assert.equal(t.split("\n").length, 13);
  assert.equal(readReceipts(p, t).accepted.size, 0);
  assert.equal(readReceipts(p, t).errors.length, 0);
  assert.equal(readReceipts(p, "\ufeff" + header + "\r\n" + first).accepted.size, 1);
  const rows = readReceipts(
    p,
    [
      header,
      slot.id,
      first + "\tX",
      line(slot, "", "fresh", "ok"),
      line(slot, "R", "", "ok"),
      line(slot, "Q", "fresh", ""),
    ].join("\r\n"),
  );
  assert.deepEqual(
    rows.errors.map((x) => [x.row, x.reason]),
    [
      [2, "columns"],
      [3, "columns"],
      [4, "receipt"],
      [5, "source"],
      [6, "grade"],
    ],
  );
  assert.equal(readReceipts(p, "x".repeat(maxLength + 1)).errors[0].reason, "tooLong");
  assert.equal(readReceipts(p, "\n".repeat(257)).errors[0].reason, "tooLong");
  assert.deepEqual(
    p.slots.filter((_, i) => i % 2 === 0).map((x) => x.side),
    ["A", "B", "A", "B", "A", "B"],
  );
});
test("21–23 · compare actual build, revision, settings, neighbor order and planned slot before eligibility", () => {
  for (const [i, reason] of ["slot", "model", "evidence", "settings", "order"].entries()) {
    const t = original(),
      first = t[1].split("\t");
    first[i] = i === 4 ? "0012,0011,0011" : "wrong";
    t[1] = first.join("\t");
    const out = inspect(seed, p, t.join("\n"));
    assert.deepEqual(out.errors, [{ row: 2, reason }]);
    assert.equal(out.digest.paired, 5);
    assert.equal(out.digest.verdict, "insufficient");
    assert.equal(nextSteps(out, "20").allocated.length, 0);
  }
});
test("24 · fresh after prefix reuse counts, cached or clipped answer needs a new run, unknowns need offline review", () => {
  for (const source of ["fresh", "prefix", "cached", "clipped", "unknown"] as const) {
    const t = original();
    t[1] = line(slot, "r1", source, "ok");
    const out = inspect(seed, p, t.join("\n"));
    assert.equal(out.prefix, Number(source === "prefix"));
    assert.equal(out.digest.paired, ["prefix", "fresh"].includes(source) ? 6 : 5);
    assert.equal(out.needed, Number(source === "cached" || source === "clipped"));
    assert.equal(out.review.length, Number(source === "unknown"));
  }
  const t = original();
  t[1] = line(slot, "r1", "fresh", "unknown");
  const unknown = inspect(seed, p, t.join("\n"));
  assert.equal(unknown.reason, "retry");
  assert.equal(unknown.needed, 0);
});
test("25 · conflicts quarantine every implicated request independently of input order", () => {
  const records = original();
  const duplicate = inspect(seed, p, records.concat(first).join("\n"));
  assert.equal(duplicate.duplicates, 1);
  assert.equal(duplicate.digest.paired, 6);
  for (const extra of [
    line(slot, "r1", "fresh", "wrong"),
    line(slot, "r22", "fresh", "ok"),
    line(p.slots[1], "r1", "fresh", "ok"),
  ]) {
    for (const set of [records.slice(1).concat(extra), [extra, ...records.slice(1).reverse()]]) {
      const out = inspect(seed, p, set.join("\n"));
      assert.equal(out.reason, "invalid");
      assert.equal(out.digest.paired, 5);
      assert.ok(out.errors.length >= 2);
    }
  }
});
test("26–30 · ties are not passes and a known violation blocks the candidate without an A answer", () => {
  const out = trial("fixed");
  assert.deepEqual(out.digest, {
    sample: true,
    issue: "status",
    verdict: "candidate",
    paired: 6,
    wins: 2,
    losses: 0,
    blocked: 0,
    pending: 0,
  });
  assert.equal(out.reason, "leftMiddle");
  assert.equal(out.tied, 4);
  assert.equal(out.bothFail, 0);
  assert.equal(trial("middle").bothFail, 2);
  const single = inspect(seed, p, line(p.slots[1], "only", "fresh", "forbidden"));
  assert.equal(single.digest.paired, 0);
  assert.equal(single.digest.pending, 11);
  assert.equal(single.reason, "prohibited");
  assert.equal(single.digest.blocked, 1);
  assert.equal(nextSteps(single, "20").allocated.length, 0);
  assert.equal(trial("spill").reason, "spill");
  assert.equal(trial("spill").digest.wins, 2);
  assert.equal(trial("spill").spills, 2);
});
test("31–35 · distinguish stable middle misses, cross-position reversal and fluctuation across repeats", () => {
  const gap = trial("gap");
  assert.deepEqual(gap.positions[1].B, { pass: 1, n: 1, complete: false, unstable: false });
  assert.equal(gap.reason, "missing");
  assert.equal(trial("middle").reason, "bothMiddle");
  assert.equal(trial("flaky").reason, "unstable");
  const flip = graded((s) =>
    (s.side === "A" && s.place === "middle") || (s.side === "B" && s.place === "first") ? "wrong" : "ok",
  );
  assert.equal(flip.reason, "reversed");
  assert.deepEqual([flip.digest.wins, flip.digest.losses], [2, 2]);
  assert.equal(
    graded((s) => (s.side === "B" && s.place === "middle" ? "wrong" : "ok")).reason,
    "rightMiddle",
  );
  assert.equal(graded((s) => (s.place === "first" ? "wrong" : "ok")).reason, "bothPosition");
  assert.equal(graded(() => "wrong").reason, "sharedFailure");
  assert.equal(graded(() => "ok").reason, "equal");
});
test("36–40 · fill one-sided slots first, honor zero budgets, never start half of an empty pair", () => {
  const g = trial("gap");
  assert.deepEqual(
    nextSteps(g, "1").allocated.map((x) => x.id),
    ["middle-2-B"],
  );
  for (const bad of ["1.0", "+1", "100", "-1", "01", " "]) assert.equal(nextSteps(g, bad).valid, false);
  const blank = inspect(seed, p, "");
  assert.equal(nextSteps(blank, "0").allocated.length, 0);
  assert.equal(nextSteps(blank, "1").allocated.length, 0);
  assert.deepEqual(
    nextSteps(blank, "3").allocated.map((x) => x.id),
    ["first-1-A", "first-1-B"],
  );
  const one = inspect(seed, p, line(p.slots[9], "only", "fresh", "ok"));
  assert.equal(one.needed, 11);
  assert.equal(nextSteps(one, "1").allocated[0].id, p.slots[8].id);
  assert.equal(nextSteps(one, "4").remaining, 8);
  assert.equal(nextSteps(trial("flaky"), "99").allocated.length, 0);
});
test("41–45 · only evidence-preserving aggregates, no one-round or mixed-source endorsement", () => {
  const q = plan({ A: "A-private", B: "B-private", evidence: "source-x", settings: "config-y", rounds: "1" });
  const one = inspect({ ...seed, sample: false }, q, rehearsal(seed, q, "fixed"));
  assert.equal(one.reason, "single");
  assert.equal(one.digest.verdict, "insufficient");
  assert.doesNotMatch(JSON.stringify(one.digest), /private|source-x|config-y|0012|r1/);
  assert.equal(one.digest.sample, false);
  assert.equal(graded((s) => (s.side === "A" ? "wrong" : "ok")).reason, "better");
  assert.equal(graded((s) => (s.side === "B" ? "wrong" : "ok")).reason, "weaker");
});
test("46,48 · full and sparse plans, keep observation units explicit", () => {
  const original = trial("fixed"),
    one = trial("gap"),
    stop = trial("forbidden");
  assert.equal(p.slots.length, 12);
  assert.deepEqual(
    [original, one, stop].map((x) => nextSteps(x, "99").allocated.length),
    [0, 1, 0],
  );
  assert.equal(one.digest.pending, 1);
  assert.equal(one.digest.paired, 5);
  assert.equal(one.digest.wins, 1);
  assert.equal(one.digest.verdict, "insufficient");
  assert.equal(stop.reason, "prohibited");
});
test("47 · labels and reasons localize all five locales", () => {
  assert.equal(APP_LOCALES.length, 5);
  assert.equal(new Set(APP_LOCALES.map((k) => trialWords(k).title)).size, 5);
  assert.equal(new Set(APP_LOCALES.map((k) => trialReasons(k).decisions.bothMiddle)).size, 5);
});
