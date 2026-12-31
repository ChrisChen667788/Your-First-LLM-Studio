import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { appendPortable, type ScoredReply } from "@/features/benchmark/portable-review";
import { impactCounts, impactReview } from "@/features/benchmark/portable-impact";
import type { PortableSide } from "@/features/benchmark/portable-types";

function worksheet(n = 3, critical = 0) {
  const ids = Array.from({ length: n }, (_, i) => i + 1);
  return createPortablePlan(
    {
      scenario: "CaseStudy",
      draft: null,
      at: null,
      tasks: ids.map((line) => ({
        source: "private-source",
        prompt: "private-prompt-" + line,
        critical: line === critical,
        exact: false,
        fields: [{ key: "count", type: "number" as const, value: "11" }],
      })),
    },
    ids,
    "zh-CN",
    "ImpactTest",
  );
}
function setup(outcomes: string, critical = 0) {
  const plan = worksheet(outcomes.length, critical);
  const rows: ScoredReply[] = [];
  function add(line: number, side: PortableSide, pass: boolean, round = 1) {
    const item = plan.tasks[line - 1];
    const result = appendPortable(plan, [], side, {
      unmatched: 0,
      duplicates: 0,
      conflicts: 0,
      replies: [
        {
          line,
          id: item.id,
          model: "private-model-" + side,
          template: "private-template",
          mode: "prompt",
          cache: "miss",
          round,
          responseId: "private-id-" + line + side + round,
          runId: "private-run-" + side + round,
          state: "complete",
          text: pass ? item.expected : '{"count":12}',
        },
      ],
    });
    assert.equal(result.issue, undefined);
    rows.push(result.rows[0]);
    return result.rows[0];
  }
  for (const [i, value] of [...outcomes].entries())
    if (value !== "?") {
      add(i + 1, "A", value === "L" || value === "T");
      add(i + 1, "B", value === "W" || value === "T");
    }
  return { plan, rows, add, review: (threshold = 1) => impactReview(plan, rows, threshold) };
}

test("16 · a late single side cannot borrow its missing partner from an earlier round", () => {
  const x = setup("W");
  x.add(1, "B", true, 2);
  x.rows.reverse();
  const report = x.review();
  assert.equal(report.tasks[0].latest.round, 2);
  assert.equal(report.personal.covered, 0);
  assert.equal(report.decision, "insufficient");
});
test("17 · same model, mixed templates, modes or candidates cannot produce a pooled verdict", () => {
  const match = setup("W");
  match.rows[1].reply.model = match.rows[0].reply.model?.toUpperCase();
  assert.equal(match.review().why, "same");
  for (const change of [{ model: "another" }, { template: "different" }, { mode: "json" }]) {
    const x = setup("WWW");
    Object.assign(x.rows[3].reply, change);
    if (!("model" in change)) Object.assign(x.rows[2].reply, change);
    const report = x.review();
    assert.equal(report.why, "mixed");
    assert.equal(report.decision, "insufficient");
    assert.equal(report.personal.covered, 0);
  }
});
test("18 · one outcome per task, including both pass and both fail ties", () => {
  const report = setup("WWTLF?").review();
  const { win, tie, loss, unknown, net } = report.personal;
  assert.deepEqual([win, tie, loss, unknown, net], [2, 2, 1, 1, 1]);
  assert.equal(win + tie + loss + unknown, report.total);
});
test("19 · missing outcomes widen both bounds, never credited as a win", () => {
  const report = setup("W??").review();
  assert.deepEqual([report.personal.min, report.personal.max], [-1, 3]);
  assert.equal(report.decision, "insufficient");
  const lower = setup("WWW?").review(50);
  assert.equal(lower.decision, "switch");
  assert.equal(lower.worst, 2);
});
test("20 · required regressions veto an otherwise winning candidate", () => {
  const x = setup("WWWL", 4);
  assert.equal(x.review().decision, "keep");
  assert.equal(x.review().why, "regression");
  assert.ok(x.review().lines.includes(4));
  assert.equal(setup("WWW?", 4).review().why, "required");
  assert.equal(setup("WWWF", 4).review().decision, "insufficient");
});
test("21 · thresholds are bounded integer percentage points, inclusive without rounding", () => {
  const x = setup("WTT");
  for (const value of [-1, 0, 1.5, 101, Infinity, NaN]) assert.throws(() => x.review(value));
  assert.equal(x.review(33).decision, "switch");
  assert.equal(x.review(34).decision, "keep");
  assert.equal(setup("W").review(100).decision, "switch");
});
test("22 · manual links, cache hits and incomplete identities do not establish evidence", () => {
  for (const patch of [
    { cache: "hit" },
    { association: "manual" },
    { association: "paired" },
    { template: undefined },
    { runId: undefined },
    { responseId: undefined },
  ]) {
    const x = setup("W");
    Object.assign(x.rows[1].reply, patch);
    assert.equal(x.review().why, "none");
    assert.equal(x.review().decision, "insufficient");
  }
});
test("23 · leave-one-out recalculates both denominator and threshold without mutating accepted rows", () => {
  const x = setup("WWT"),
    before = JSON.stringify(x);
  const report = x.review(60);
  assert.equal(report.decision, "switch");
  assert.deepEqual(
    report.tasks.map((item) => item.without),
    ["keep", "keep", "switch"],
  );
  assert.equal(JSON.stringify(x), before);
});
test("24 · losing evidence is not a reversal", () => {
  const only = setup("W").review().tasks[0];
  assert.ok(only.coverage);
  assert.ok(!only.reversal);
  const loss = setup("WWL").review(50).tasks[2];
  assert.ok(loss.reversal);
  assert.ok(!loss.coverage);
});
test("25 · key task filtering does not shrink the denominator", () => {
  const report = setup("WWT").review(60);
  assert.deepEqual(report.lines, [1, 2]);
  assert.equal(report.total, 3);
  assert.equal(report.personal.covered, 3);
});
test("26 · personal and strict grades remain separate when the decision is sensitive", () => {
  const x = setup("W");
  x.rows[1].strict = "fail";
  const report = x.review();
  assert.equal(report.personal.decision, "switch");
  assert.equal(report.strict.decision, "keep");
  assert.equal(report.decision, "insufficient");
  assert.equal(report.why, "sensitive");
  assert.ok(report.tasks[0].differs);
});
test("27 · worst case also covers an unknown strict result", () => {
  const x = setup("WW?");
  x.rows[1].strict = "pending";
  const report = x.review();
  assert.equal(report.worst, -1);
  assert.equal(report.strict.unknown, 2);
  assert.equal(report.personal.min, 1);
  assert.notEqual(report.decision, "switch");
});
test("28 · local review keeps original text and first differing field attached to the right slot", () => {
  const row = setup("WL").review().tasks[1];
  assert.equal(row.B?.field, "/count");
  assert.equal(row.B?.reply.text, '{"count":12}');
  assert.equal(row.A?.verdict, "pass");
});
test("29 · shareable summary is an explicit numeric projection", () => {
  const report = setup("WWL?", 3).review();
  const data = impactCounts(report);
  assert.doesNotMatch(data, /private|ImpactTest|line|model|\bcount\b|\b11\b/);
  const numbers = (obj: Record<string, unknown>): void => {
    for (const value of Object.values(obj))
      if (typeof value === "object" && value) numbers(value as Record<string, unknown>);
      else assert.ok(Number.isSafeInteger(value));
  };
  numbers(JSON.parse(data));
});
test("30 · only unique, authorized original lines are proposed, without modifying the worksheet", () => {
  const x = setup("WWL?", 3),
    copy = structuredClone(x.plan);
  const report = x.review();
  assert.deepEqual(report.lines, [3, 4]);
  assert.deepEqual(x.plan, copy);
  assert.equal(new Set(report.lines).size, report.lines.length);
});
