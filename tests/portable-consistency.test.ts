import test from "node:test";
import assert from "node:assert/strict";
import { consistencyReport } from "@/features/benchmark/portable-consistency";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { appendPortable, type ScoredReply } from "@/features/benchmark/portable-review";
import type { PortableSide, PortableReply } from "@/features/benchmark/portable-types";

const plan = createPortablePlan(
  {
    scenario: "PrivateCase",
    draft: null,
    at: null,
    tasks: [1, 2, 3].map((n) => ({
      source: "PrivateSource",
      prompt: "PrivatePrompt" + n,
      critical: n === 3,
      exact: true,
      fields: [{ key: "amount", type: "number" as const, value: "11" }],
    })),
  },
  [1, 2, 3],
  "zh-CN",
  "PrivateBatch",
);
function score(round: number, patch: Partial<PortableReply> = {}, side: PortableSide = "A", line = 1): ScoredReply {
  const task = plan.tasks[line - 1];
  const reply: PortableReply = {
    id: task.id,
    line,
    round,
    state: "complete",
    text: task.expected,
    cache: "miss",
    mode: "json",
    model: "PrivateModel",
    template: "PrivateTemplate",
    responseId: "reply-" + side + "-" + line + "-" + round,
    runId: "run-" + side + "-" + round,
    ...patch,
  };
  const result = appendPortable(plan, [], side, { replies: [reply], unmatched: 0, duplicates: 0, conflicts: 0 });
  assert.equal(result.issue, undefined);
  return result.rows[0];
}
const incorrect = { text: '{"amount":12}' };
const sideA = (...rows: ScoredReply[]) => consistencyReport(plan, rows).tasks[0].A;
test("31 · only independently identified uncached observations count", () => {
  const first = score(1);
  const a = sideA(
    first,
    score(2, { association: "manual" }),
    score(3, { association: "paired" }),
    score(4, { cache: "hit" }),
    score(5, { context: { cached: 1 } }),
    score(6, { responseId: undefined }),
    score(7, { responseId: first.reply.responseId }),
    score(8, { cache: "unknown" }),
  );
  assert.equal(a.independent, 1);
  assert.deepEqual(a.excluded, { incomplete: 0, manual: 2, cached: 2, duplicates: 1, unknown: 2, conflict: 0 });
});
test("32 · two different candidates can each repeat consistently", () => {
  const report = consistencyReport(plan, [score(1), score(2), score(1, incorrect, "B"), score(2, incorrect, "B")]);
  assert.equal(report.tasks[0].A.status, "same");
  assert.equal(report.tasks[0].B.status, "same");
  assert.deepEqual(report.picks, []);
});
test("33 · model changes split evidence, even if the later model repeats", () => {
  const a = sideA(score(1), score(2, { model: "other", ...incorrect }), score(3, { model: "other", ...incorrect }));
  assert.deepEqual(
    a.groups.map((g) => g.rounds),
    [[1], [2, 3]],
  );
  assert.equal(a.status, "insufficient");
  assert.equal(a.changes.length, 0);
});
test("34 · mode, template and the resolved message sequence all matter", () => {
  const a = sideA(
    score(1),
    score(2, { mode: "schema" }),
    score(3, { template: "other" }),
    score(4, { context: { history: [{ role: "user", content: "private" }] } }),
    score(5, { context: { history: [{ role: "assistant", content: "private" }] } }),
    score(6, { context: { previous: "missing" } }),
    score(7, { mode: "unknown" }),
  );
  assert.equal(a.groups.length, 5);
  assert.equal(a.excluded.unknown, 2);
});
test("35 · incomplete, unpaired or disputed last rounds cannot establish agreement", () => {
  const rows = [score(1), score(2)];
  assert.equal(sideA(...rows, score(3, { state: "interrupted" })).status, "insufficient");
  assert.equal(sideA(...rows, score(3, {}, "B")).status, "insufficient");
  assert.equal(sideA(...rows, score(3, { responseId: rows[0].reply.responseId, ...incorrect })).excluded.conflict, 2);
});
test("36 · personal verdict transitions are counted within each configuration", () => {
  const report = consistencyReport(plan, [
    score(1),
    score(2, incorrect),
    score(3),
    score(4, { ...incorrect, model: "changed" }),
  ]);
  assert.equal(report.summary.A.flips, 2);
  assert.equal(report.summary.B.flips, 0);
  assert.deepEqual(report.picks, [1]);
});
test("37 · equivalent JSON, changed business values and malformed text stay separate", () => {
  const layout = sideA(score(1), score(2, { text: '{ "amount" : 11 }' }));
  assert.equal(layout.status, "layout");
  const a = sideA(
    score(1, { text: '{"a":0,"b":9007199254740992}' }),
    score(2, { text: '{"b":9007199254740992,"a":0.0}' }),
    score(3, { text: '{"b":9007199254740993,"a":0}' }),
    score(4, { text: '{"b":0,"b":1}' }),
  );
  assert.deepEqual(
    a.changes.map((c) => c.kind),
    ["layout", "value", "unparsed"],
  );
});
test("38 · first observed divergence follows round order across interleaved groups", () => {
  const a = sideA(
    score(7, incorrect),
    score(6, { model: "other", ...incorrect }),
    score(1),
    score(3, { model: "other" }),
  );
  assert.deepEqual(a.changes[0], { from: 3, to: 6, kind: "flip" });
});
test("39 · mandatory questions take priority; each unstable question is offered only once", () => {
  const rows = [1, 3].flatMap((n) =>
    (["A", "B"] as const).flatMap((s) => [score(1, {}, s, n), score(2, incorrect, s, n)]),
  );
  const report = consistencyReport(plan, [
    ...rows,
    score(1, {}, "A", 2),
    score(2, { text: '{ "amount": 11 }' }, "A", 2),
  ]);
  assert.deepEqual(report.picks, [3, 1]);
});
test("40 · the saved summary contains only anonymous aggregate counts", () => {
  const report = consistencyReport(plan, [score(1), score(2, incorrect)]);
  assert.deepEqual(JSON.parse(report.raw), report.summary);
  assert.doesNotMatch(report.raw, /Private|amount|line|model|template|prompt|responseId|reply-|run-/i);
  assert.equal(report.summary.A.independent, 2);
});
