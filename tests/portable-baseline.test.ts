import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { appendPortable, type ScoredReply } from "@/features/benchmark/portable-review";
import type { PortablePlan, PortableSide } from "@/features/benchmark/portable-types";
import {
  makeBaseline,
  openBaseline,
  baselineGrades,
  baselineReview,
  baselineBytes,
} from "@/features/benchmark/portable-baseline";

function plan(ids: number[], batch = "privateBatch", critical: number[] = [], changed: number[] = []) {
  return createPortablePlan(
    {
      scenario: "NoDisclosure",
      draft: null,
      at: null,
      tasks: ids.map((n) => ({
        prompt: "PrivateQuestion" + n,
        source: "PrivateInternal",
        critical: critical.includes(n),
        exact: true,
        fields: [
          { key: "secretField", type: "string" as const, value: changed.includes(n) ? "changed" : "secretAnswer" },
        ],
      })),
    },
    ids.map((_, i) => i + 1),
    "en",
    batch,
  );
}
function grade(p: PortablePlan, side: PortableSide, states: string[], round = 1, prev: ScoredReply[] = []) {
  const replies = states.flatMap((state, i) => {
    const task = p.tasks[i];
    return !state
      ? []
      : [
          {
            line: task.line,
            id: task.id,
            round,
            text: state === "pass" ? task.expected : '{"secretField":"wrong"}',
            cache: "unknown" as const,
            mode: "prompt" as const,
            model: "privateModel",
            state: state === "stop" ? ("interrupted" as const) : ("complete" as const),
          },
        ];
  });
  const result = appendPortable(p, prev, side, { replies, duplicates: 0, unmatched: 0, conflicts: 0 });
  assert.equal(result.issue, undefined);
  return result.rows;
}
const p = plan([1, 2, 3, 4, 5]);
const old = grade(p, "A", ["pass", "fail", "fail", "fail", "pass"]);

test("01–02 baseline follows the chosen side’s latest round, with no fallback for interruptions or conflicts", async () => {
  const rows = grade(p, "B", ["pass", "pass"], 3, grade(p, "A", ["stop"], 2, old));
  assert.deepEqual(baselineGrades(p, rows, "A").slice(0, 2), [
    { round: 2, verdict: "pending" },
    { round: 1, verdict: "fail" },
  ]);
  assert.equal((await openBaseline(p, await makeBaseline(p, rows, "B"))).prior.entries[1].verdict, "pass");
  const conflict = grade(p, "A", ["fail"], 1, old);
  assert.equal(baselineGrades(p, conflict, "A")[0].verdict, "conflict");
  await assert.rejects(makeBaseline(p, old, "B"));
});

test("03–04 salt differs on repeated export, no prompts, expected answer, names, IDs, or source paths in preview", async () => {
  const one = await makeBaseline(p, old, "A"),
    two = await makeBaseline(p, old, "A");
  assert.doesNotMatch(one, /secret|question|privateModel|privateBatch|PrivateInternal|wrong|NoDisclosure/i);
  const snapshot = await openBaseline(p, one);
  assert.notEqual(snapshot.prior.entries[0].prompt, (await openBaseline(p, two)).prior.entries[0].prompt);
  const full = plan(Array.from({ length: 12 }, (_, i) => i + 1));
  const raw = await makeBaseline(full, grade(full, "B", ["pass"]), "B");
  assert.ok(new TextEncoder().encode(raw).length < baselineBytes);
  assert.equal((await openBaseline(full, raw)).prior.entries.length, 12);
});

test("05 reject inconsistent or ambiguous files even when numbers round to the expected integer", async () => {
  const raw = await makeBaseline(p, old, "A");
  for (const broken of [
    raw.replace('"side": "A"', '"side":"A","side":"A"'),
    raw.replace('"line": 1', '"line": 1.0000000000000001'),
    raw.replace('"line": 1', '"line": 1e0'),
    raw.replace('"line": 2', '"line": 1'),
    raw.replace('"pass"', '"fail"'),
    raw.replace('"critical": false', '"critical": 0'),
    raw.replace('"side": "A"', '"side":"A","path":"/local/file"'),
    raw.replace('"round": 1', '"round": null'),
    raw.replace('"side": "A"', '"side": "C"'),
    " ".repeat(baselineBytes) + raw,
  ])
    await assert.rejects(openBaseline(p, broken));
});

test("06–09 unique question text survives new batch IDs, reordering, additions and removals", async () => {
  const q = plan([5, 3, 9, 2], "differentBatch"),
    raw = await makeBaseline(p, old, "A");
  const view = baselineReview(await openBaseline(q, raw), []);
  assert.deepEqual(
    view.tasks.map((t) => t.before?.line),
    [5, 3, undefined, 2],
  );
  assert.deepEqual(view.removed, [1, 4]);
  assert.equal(view.tasks[2].status, "new");
  const duplicate = structuredClone(q);
  duplicate.tasks[1].draft.prompt = duplicate.tasks[0].draft.prompt;
  const repeated = baselineReview(await openBaseline(duplicate, raw), []);
  assert.deepEqual(
    repeated.tasks.slice(0, 2).map((t) => t.status),
    ["duplicate", "duplicate"],
  );
  const fromDuplicate = await makeBaseline(duplicate, grade(duplicate, "B", ["pass"]), "B");
  assert.equal(baselineReview(await openBaseline(q, fromDuplicate), []).tasks[0].status, "duplicate");
});

test("10 rule changes and must-pass changes are separate and excluded from trends", async () => {
  const q = plan([1, 2, 3], "otherBatch", [2, 3], [1, 3]);
  const report = baselineReview(
    await openBaseline(q, await makeBaseline(p, old, "A")),
    grade(q, "B", ["fail", "pass", "pass"]),
  );
  assert.deepEqual(
    report.tasks.map((t) => [t.rule, t.critical, t.status]),
    [
      [true, false, "changed"],
      [false, true, "changed"],
      [true, true, "changed"],
    ],
  );
  assert.deepEqual(report.review, []);
});

test("11–15 regressions, corrections, interrupted and absent old errors remain separate without changing confirmed grades", async () => {
  const q = plan([2, 1, 5, 4, 3], "otherBatch");
  const current = grade(q, "B", ["pass", "fail", "pass", "fail"]);
  const raw = await makeBaseline(p, old, "A");
  const snapshot = await openBaseline(q, raw);
  const saved = structuredClone(current);
  const view = baselineReview(snapshot, current);
  assert.deepEqual(
    view.tasks.map((t) => t.status),
    ["fixed", "regression", "stable", "persistent", "untested"],
  );
  assert.deepEqual(view.review, [2, 4, 5]);
  const other = await openBaseline(q, await makeBaseline(q, current, "B"));
  assert.notDeepEqual(baselineReview(other, current), view);
  assert.deepEqual(baselineReview(snapshot, current), view);
  const interrupted = grade(q, "B", ["stop"], 2, current);
  assert.equal(baselineReview(snapshot, interrupted).tasks[0].status, "untested");
  assert.deepEqual(current, saved);
});
