import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { addImport, undoImport } from "@/features/benchmark/portable-queue";
import { portableReport, type ScoredReply } from "@/features/benchmark/portable-review";
import { parsePortableResponses, stagePortableResponses } from "@/features/benchmark/portable-responses";
import {
  scopeReview,
  makeBudget,
  freezeScope,
  readScope,
  scopedBatches,
  reviewReturn,
  outstanding,
  type Scope,
} from "@/features/benchmark/portable-scope";
const fixture = (batch = "scope123", value = "11") =>
  createPortablePlan(
    {
      scenario: "PrivateSupply",
      at: null,
      draft: null,
      tasks: [1, 2, 3].map((n) => ({
        source: "PrivateSource",
        prompt: "Check inventory 📦 " + n,
        critical: n === 3,
        exact: true,
        fields: [{ key: "count", type: "number", value }],
      })),
    },
    [2, 3],
    "zh-CN",
    batch,
  );
const plan = fixture(),
  [two, three] = plan.tasks;
const issued = "2026-01-02T00:00:00.000Z";
function add(rows: ScoredReply[], side: "A" | "B", outputs: string[], source: number) {
  const stage = stagePortableResponses(
    plan,
    parsePortableResponses(
      outputs
        .map((output, i) => JSON.stringify({ custom_id: plan.tasks[i].id, output, status: "complete" }))
        .join("\n"),
    ),
  ).stage;
  return imported(plan, rows, side, stage, source);
}
function imported(...args: Parameters<typeof addImport>) {
  const result = addImport(...args);
  assert.equal(result.issue, undefined);
  return result.rows;
}
const previous = add(
  add([], "A", ["```json\n" + two.expected + "\n```", '{"count":15}'], 1),
  "B",
  [two.expected, three.expected],
  2,
);
const scope = () => freezeScope(plan, previous, makeBudget(plan, [3], "both"), 2, ["fence"], issued);
const row = (s: Scope) => ({
  custom_id: three.id,
  side: "A",
  prompt: three.prompt,
  scope: s.scope,
  reply: {
    status: "complete",
    output: three.expected,
    studio: { runId: "run-2", responseId: "sample-2", at: issued, round: 2, cache: "miss" },
  },
});
test("01–05 · selected processing changes the working set only. Critical value errors remain first", () => {
  const copy = structuredClone(previous);
  const raw = scopeReview(plan, previous, []);
  assert.deepEqual(
    raw.tasks.map((t) => [t.line, t.needed]),
    [
      [3, true],
      [2, true],
    ],
  );
  assert.deepEqual(raw.original, raw.possible);
  const trial = scopeReview(plan, previous, ["fence"]);
  assert.deepEqual(trial.original, { checked: 4, passed: 2 });
  assert.deepEqual(trial.possible, { checked: 4, passed: 3 });
  assert.deepEqual(
    trial.tasks.map((t) => [t.line, t.needed, t.sides[0]]),
    [
      [3, true, "value"],
      [2, false, "fixed"],
    ],
  );
  assert.equal(scopeReview(plan, previous, ["order", "extras"]).possible.passed, 2);
  assert.deepEqual(previous, copy);
  assert.equal(portableReport(plan, previous).unresolved.length, 2);
});
test("04 · missing and conflicting answers never become repairable", () => {
  const conflict = add(previous, "A", [two.expected, three.expected], 3);
  assert.ok(scopeReview(plan, conflict, ["fence"]).tasks.every((t) => t.needed && t.sides[0] === "conflict"));
  const lone = scopeReview(plan, previous.slice(0, 2), ["fence"]);
  assert.equal(lone.possible.checked, 2);
  assert.ok(lone.tasks.every((t) => t.needed && t.sides[1] === "missing"));
});
test("06–09 · side, cap, exact byte count, overspend and duplicate lines", async () => {
  const budget = makeBudget(plan, [3], "B");
  assert.deepEqual(budget, { A: [], B: [3], total: 1 });
  const parts = scopedBatches(plan, budget, 1);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].bytes, Buffer.byteLength(parts[0].data));
  assert.deepEqual(JSON.parse(parts[0].data), { custom_id: three.id, prompt: three.prompt });
  assert.throws(() => makeBudget(plan, [3, 3], "both"));
  assert.throws(() => makeBudget(plan, [1], "A"));
  assert.throws(() => scopedBatches(plan, budget, 0));
  assert.equal(scopedBatches(plan, makeBudget(plan, [3, 2], "both"), 1).length, 4);
  await assert.rejects(freezeScope(plan, previous, makeBudget(plan, [2, 3], "both"), 3, []));
  await assert.rejects(freezeScope(plan, previous, makeBudget(plan, [], "both"), 1, []));
});
test("10/44 · restore a strict private scope, reject tampered approvals, extra keys, duplicate keys, different key and legacy lists", async () => {
  const s = await scope();
  const text = JSON.stringify(s);
  assert.deepEqual(await readScope(plan, text), s);
  assert.doesNotMatch(text, /Private|count|inventory|scope123/);
  for (const raw of [
    text.replace('"A":[3]', '"A":[2]'),
    text.replace('"limit":2', '"limit":2.000000000000001'),
    text.replace('"A":[3]', '"A":[3.00000000000000001]'),
    text.replace('"A":[3]', '"A":[],"A":[3]'),
    JSON.stringify({ ...s, B: [2], scope: s.scope }),
    JSON.stringify({ ...s, path: "/tmp/example" }),
    JSON.stringify({ format: "studio.task-reminders.v1" }),
  ])
    await assert.rejects(readScope(plan, raw));
  await assert.rejects(readScope(fixture("otherbatch"), text));
  await assert.rejects(readScope(fixture("scope123", "12"), text));
});
test("21–24 · detect wrong side, scope, prompt, time and nested ID. No file partially enters history", async () => {
  const s = await scope(),
    r = row(s),
    studio = r.reply.studio;
  const one = await freezeScope(plan, previous, makeBudget(plan, [3], "B"), 1, [], issued);
  const cases: [unknown, string][] = [
    [{ ...r, scope: "another" }, "scope"],
    [{ ...r, custom_id: two.id, prompt: two.prompt }, "outside"],
    [{ ...r, prompt: r.prompt + " " }, "prompt"],
    [{ ...r, reply: { ...r.reply, custom_id: two.id } }, "file"],
    [{ ...r, reply: { ...r.reply, studio: { ...studio, round: 1 } } }, "round"],
    [{ ...r, reply: { ...r.reply, studio: { ...studio, at: "2026-01-01T12:00:00Z" } } }, "old"],
    [{ ...r, reply: { ...r.reply, studio: { ...studio, at: "2099-01-01T12:00:00Z" } } }, "late"],
  ];
  for (const [item, issue] of cases) {
    const actual = reviewReturn(plan, s, previous, JSON.stringify(r) + "\n" + JSON.stringify(item));
    assert.ok("issue" in actual);
    assert.equal(actual.issue, issue);
    assert.equal(actual.line, 2);
  }
  assert.deepEqual(reviewReturn(plan, one, previous, JSON.stringify({ ...r, scope: one.scope })), {
    issue: "outside",
    line: 1,
  });
  assert.equal(previous.length, 4);
});
test("22–25 · manual review is explicit. Replacing an invalid file preserves other sides and undo restores budget", async () => {
  const s = await scope(),
    r = row(s);
  const text = JSON.stringify(r);
  const fresh = reviewReturn(plan, s, previous, text);
  assert.ok("stage" in fresh);
  assert.deepEqual(fresh.manual, []);
  const collected = imported(plan, previous, fresh.side, fresh.stage, 3);
  assert.deepEqual(outstanding(plan, s, collected), { A: [], B: [3], total: 1 });
  assert.deepEqual(reviewReturn(plan, s, collected, text), { issue: "duplicate", line: 1 });
  const manual = JSON.stringify({ ...r, side: "B", reply: { status: "complete", output: three.expected } });
  const retried = reviewReturn(plan, s, collected, manual);
  assert.ok("stage" in retried);
  assert.deepEqual(retried.manual, [1]);
  const done = imported(plan, collected, retried.side, retried.stage, 4);
  assert.equal(done.at(-1)?.reply.round, 2);
  assert.equal(outstanding(plan, s, done).total, 0);
  assert.deepEqual(reviewReturn(plan, s, done, manual), { issue: "filled", line: 1 });
  assert.equal(portableReport(plan, done).summary.history.comparable, 0);
  assert.doesNotMatch(JSON.stringify(portableReport(plan, done).summary), new RegExp(s.scope));
  assert.deepEqual(undoImport(done), collected);
  assert.deepEqual(undoImport(collected), previous);
});

test("22 · missing execution time requires review even with both IDs and a cache miss", async () => {
  const s = await scope();
  const r = row(s);
  const data = JSON.stringify({ ...r, reply: { ...r.reply, studio: { ...r.reply.studio, at: undefined } } });
  const preview = reviewReturn(plan, s, [], data);
  assert.ok("stage" in preview);
  assert.deepEqual(preview.manual, [1]);
  const rows = imported(plan, [], "A", preview.stage, 1);
  assert.equal(portableReport(plan, rows).summary.history.backed, 0);
  assert.equal(portableReport(plan, rows).summary.A.personal.passed, 1);
});
