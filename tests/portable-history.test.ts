import assert from "node:assert/strict";
import test from "node:test";
import { assessHistory, historyBudget } from "../features/benchmark/portable-history";
import type {
  PortableObservation,
  PortablePlan,
  PortableReply,
  PortableSide,
} from "../features/benchmark/portable-types";

function plan(...lines: number[]): PortablePlan {
  return {
    batch: "private-set",
    scenario: "secret tasks",
    locale: "zh-CN",
    tasks: lines.map((line) => ({
      id: "private-" + line,
      line,
      prompt: "private " + line,
      draft: {
        prompt: "private prompt",
        source: "private material",
        exact: true,
        critical: false,
        fields: [{ key: "code", type: "string", value: "007" }],
      },
      rule: { version: 1, exactKeys: true, fields: [{ key: "code", type: "string", equals: "007" }] },
      expected: '{"code":"007"}',
    })),
  };
}
function obs(
  side: PortableSide,
  line: number,
  round = 1,
  patch: Partial<PortableReply> = {},
  verdict: PortableObservation["verdict"] = "pass",
): PortableObservation {
  return {
    side,
    verdict,
    reply: {
      id: "private-" + line,
      line: 1,
      text: '{"code":"007"}',
      state: "complete",
      mode: "prompt",
      cache: "miss",
      model: "private-model-" + side,
      template: "private-template",
      responseId: "response-" + side + "-" + round + "-" + line,
      runId: "run-" + side + "-" + round,
      round,
      ...patch,
    },
  };
}

test("31 · keep task and round identities apart even when imported out of order", () => {
  const late = obs("B", 3, 2),
    early = obs("A", 3);
  const rows = [late, early, obs("A", 99), obs("A", 3, 0), obs("B", 3, 10000)];
  const history = assessHistory(plan(3), rows);
  const task = history.tasks[0];
  assert.deepEqual(
    task.rounds.map((r) => r.round),
    [1, 2],
  );
  assert.equal(task.latest.round, 2);
  assert.equal(task.rounds[0].A.answer, early);
  assert.equal(task.latest.B.answer, late);
  assert.equal(history.counts.ignored, 3);
  assert.equal(history.counts.comparable, 0);
  assert.deepEqual(historyBudget(history, "gaps"), { A: [3], B: [], total: 1 });
  assert.deepEqual(
    rows.map((row) => row.reply.round),
    [2, 1, 1, 0, 10000],
  );
});

test("32 · response and run IDs cannot be recycled under a new round or side", () => {
  const a = obs("A", 1),
    b = obs("B", 1);
  for (const patch of [{ responseId: a.reply.responseId }, { runId: a.reply.runId }]) {
    const h = assessHistory(plan(1), [a, b, obs("A", 1, 2, patch), obs("B", 1, 2)]);
    assert.equal(h.counts.duplicates, 1);
    assert.equal(h.counts.comparable, 1);
    assert.equal(h.counts.repeated, 0);
    assert.equal(h.tasks[0].latest.A.answer, undefined);
    assert.equal(h.tasks[0].rounds[0].A.answer, a);
  }
  const conflict = assessHistory(plan(1), [a, obs("B", 1, 1, { responseId: a.reply.responseId })]);
  assert.equal(conflict.counts.conflicts, 2);
  assert.equal(conflict.counts.covered, 0);
  assert.equal(conflict.tasks[0].latest.reason, "conflict");
  const reused = assessHistory(plan(1, 2), [a, b, obs("A", 2, 1, { responseId: a.reply.responseId }), obs("B", 2)]);
  assert.equal(reused.counts.covered, 0);
});

test("33 · explicit misses need both identifiers, unknown and hit remain distinguishable", () => {
  for (const patch of [
    { cache: "unknown" },
    { cache: "hit" },
    { runId: undefined },
    { responseId: undefined },
  ] as const) {
    const h = assessHistory(plan(1), [obs("A", 1), obs("B", 1, 1, patch)]);
    assert.equal(h.counts.backed, 1);
    assert.equal(h.counts.covered, 0);
    assert.equal(h.counts.unknown, Number("cache" in patch && patch.cache === "unknown"));
    assert.equal(h.counts.cached, Number("cache" in patch && patch.cache === "hit"));
    assert.equal(h.tasks[0].latest.B.answer?.verdict, "pass");
  }
  const h = assessHistory(plan(1), [obs("A", 1), obs("B", 1, 1, { mode: "unknown" })]);
  assert.equal(h.tasks[0].latest.reason, "unknown");
  assert.equal(h.counts.covered, 0);
});

test("34–35 · matching text is a hint, repeated files do not inflate coverage", () => {
  const rows = [obs("A", 2), obs("B", 2), obs("A", 3), obs("B", 3), obs("A", 3, 2), obs("B", 3, 2)];
  const once = assessHistory(plan(2, 3), rows);
  const twice = assessHistory(plan(2, 3), [...rows, ...structuredClone(rows)]);
  assert.equal(once.counts.covered, 2);
  assert.equal(once.counts.repeated, 1);
  assert.equal(once.counts.sameText, 2);
  assert.equal(once.counts.comparable, 3);
  assert.equal(twice.counts.duplicates, 6);
  assert.equal(twice.counts.backed, 6);
  assert.equal(twice.counts.sameText, 2);
  assert.equal(twice.counts.comparable, 3);
  assert.equal(twice.counts.covered, 2);
  assert.equal(twice.counts.repeated, 1);
  assert.ok(Object.values(twice.counts).every(Number.isSafeInteger));
  assert.doesNotMatch(JSON.stringify(twice.counts), /private|code|007|response-|run-/);
});

test("36–37 · only missing sides are billed in recovery mode, not failed grades", () => {
  const h = assessHistory(plan(1, 3, 8, 12), [
    obs("A", 1),
    obs("B", 1, 1, { state: "truncated" }, "pending"),
    obs("B", 3),
    obs("A", 8),
    obs("B", 8, 1, { text: "{}" }, "fail"),
    obs("A", 12),
    obs("B", 12),
  ]);
  assert.deepEqual(historyBudget(h, "gaps"), { A: [3], B: [1], total: 2 });
  assert.deepEqual(historyBudget(h, "A"), { A: [3], B: [], total: 1 });
  assert.deepEqual(historyBudget(h, "B"), { A: [], B: [1], total: 1 });
  assert.deepEqual(historyBudget(h, "both"), { A: [1, 3, 8], B: [1, 3, 8], total: 6 });
  assert.equal(historyBudget(h, "all").total, 8);
  assert.deepEqual(h.unresolved, ["private-1", "private-3", "private-8"]);
  const empty = assessHistory(plan(2), []);
  assert.deepEqual(historyBudget(empty, "gaps"), { A: [2], B: [2], total: 2 });
});

test("38 · incomplete attempts and manual checks retain originals during repair", () => {
  const left = obs("A", 1);
  for (const state of [
    "complete",
    "interrupted",
    "truncated",
    "error",
    "empty",
    "reasoning",
    "tool",
    "invalid",
  ] as const) {
    const prior = obs(
      "B",
      1,
      1,
      { responseId: "interrupted", runId: "partial", at: "2026-12-29T09:01:00Z", state },
      "pending",
    );
    const h = assessHistory(plan(1), [left, prior]);
    assert.equal(h.counts.covered, 0);
    assert.deepEqual(h.unresolved, ["private-1"]);
    assert.deepEqual(historyBudget(h, "gaps"), { A: [], B: [1], total: 1 });
    if (state === "complete") assert.equal(h.tasks[0].latest.B.answer, prior);
    const late = obs("B", 1, 1, { at: "2026-12-29T09:10:00Z" });
    const result = assessHistory(plan(1), [left, prior, late]);
    const slot = result.tasks[0].latest.B;
    assert.equal(slot.answer, late);
    assert.deepEqual(
      slot.entries.map((e) => e.observation.reply.at),
      ["2026-12-29T09:01:00Z", "2026-12-29T09:10:00Z"],
    );
    assert.deepEqual(result.unresolved, []);
    assert.equal(result.counts.comparable, 1);
  }
});

test("39 · changing model, template or constraint isolates comparisons", () => {
  for (const patch of [{ model: "revision2" }, { template: "different" }, { mode: "json" }] as const) {
    const h = assessHistory(plan(3), [obs("A", 3), obs("B", 3), obs("A", 3, 2), obs("B", 3, 2, patch)]);
    assert.equal(h.counts.comparable, 1);
    assert.equal(h.counts.drift, 1);
    assert.equal(h.tasks[0].latest.reason, "drift");
    assert.deepEqual(h.unresolved, ["private-3"]);
    const late = assessHistory(plan(3), [
      obs("B", 3, 1, { state: "error", runId: "old", responseId: "old" }, "pending"),
      obs("A", 3),
      obs("B", 3, 1, patch),
    ]);
    assert.equal(late.tasks[0].latest.reason, "drift");
  }
  assert.equal(
    assessHistory(plan(1), [obs("A", 1), obs("B", 1, 1, { mode: "schema" })]).tasks[0].latest.reason,
    "mode",
  );
  assert.equal(
    assessHistory(plan(1), [obs("A", 1), obs("B", 1, 1, { template: "alt" })]).tasks[0].latest.reason,
    "template",
  );
});

test("40 · unresolved tasks are unique and conflicts are never settled by arrival order", () => {
  const a = obs("A", 2),
    b = obs("B", 2);
  const revised = obs("B", 2, 1, { responseId: "b-new", runId: "new", text: "{}" }, "fail");
  for (const rows of [
    [a, b, b, revised],
    [revised, b, a, b],
  ]) {
    const h = assessHistory(plan(2), rows);
    assert.deepEqual(h.unresolved, ["private-2"]);
    assert.equal(h.tasks[0].latest.reason, "conflict");
    assert.equal(h.tasks[0].latest.B.answer, undefined);
    assert.equal(h.counts.covered, 0);
    assert.equal(historyBudget(h, "gaps").total, 0);
    assert.equal(historyBudget(h, "both").total, 2);
  }
});
