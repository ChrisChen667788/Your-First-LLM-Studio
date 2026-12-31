import { test } from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan, portableTasks } from "@/features/benchmark/portable-sheet";
import { makeBudget, freezeScope } from "@/features/benchmark/portable-scope";
import { recoverBatch, recoveryPlan, recoverySource, replayCounts } from "@/features/benchmark/portable-recovery";
import { type AttemptEvent } from "@/features/benchmark/portable-attempts";
import { appendPortable } from "@/features/benchmark/portable-review";
import { prepareIntake } from "@/features/benchmark/portable-intake";
const plan = createPortablePlan(
  {
    scenario: "pairs",
    draft: null,
    at: null,
    tasks: [1, 2, 3].map((i) => ({
      source: "source",
      prompt: "请求" + i,
      critical: false,
      exact: true,
      fields: [{ key: "value", value: "4", type: "number" as const }],
    })),
  },
  [1, 2, 3],
  "zh-CN",
  "recover991",
);
async function scope() {
  const active = await freezeScope(plan, [], makeBudget(plan, [1, 2], "both"), 4, []);
  const e: AttemptEvent = {
    phase: "blocked",
    line: 1,
    side: "A",
    scope: active.scope,
    source: "manual",
    at: active.issued,
    attempt: "job1",
  };
  return { active, e, events: [e, { ...e, line: 2 }] };
}
test("sorted subset retains exact payload bytes, ID and side; zero requests with cap zero", async () => {
  const { active, events } = await scope(),
    [a, b, c] = portableTasks(plan).split("\n");
  const raw = [c, " " + b + "  ", a].join("\r\n");
  const src = await recoverySource(plan, new Blob([raw]));
  const input = { plan, active, rows: [] };
  const r = recoveryPlan(input, events, "A", src);
  assert.deepEqual(r.counts, { unknown: 2, received: 0, unsent: 2 });
  assert.equal(recoverBatch(r.usable, 1, []).content, " " + b + "  ");
  assert.deepEqual(recoverBatch(r.usable, 0, []), { lines: [], content: "" });
  assert.equal(recoverBatch(r.usable, 2, [2]).content, a);
  assert.equal(recoveryPlan(input, events, "B", src).usable.length, 0);
  assert.throws(() => recoverBatch(r.usable, 13, []));
});
test("source mismatches do not default back to the frozen request", async () => {
  const { active, events } = await scope(),
    [a] = portableTasks(plan).split("\n");
  const changed = JSON.stringify({ ...JSON.parse(a), role: "user", documents: [], template: "x", prompt: "x" });
  const report = recoveryPlan(
    { plan, active, rows: [] },
    events,
    "A",
    await recoverySource(plan, new Blob([changed + "\n" + changed])),
  );
  assert.deepEqual(
    report.blocked.map((x) => x.reasons),
    [["duplicate", "template", "role", "document", "prompt"], ["missing"]],
  );
  assert.deepEqual(report.usable, []);
  await assert.rejects(recoverySource(plan, new Blob([a.replace(plan.tasks[0].id, "other")])));
});
test("committed reply always wins over a stale preflight record; no cross-candidate inheritance", async () => {
  const { active, events } = await scope();
  const result = prepareIntake(plan, active, [], "A", [
    { line: 1, reply: JSON.stringify({ status: "complete", output: plan.tasks[0].expected }) },
  ]);
  assert.ok("stage" in result);
  const rows = appendPortable(plan, [], "A", result.stage).rows!;
  assert.deepEqual(replayCounts(rows), { completed: 1, attempts: 1, scored: 1 });
  const r = recoveryPlan({ plan, active, rows }, events, "A");
  assert.deepEqual(r.counts, { received: 1, unsent: 1, unknown: 2 });
  assert.deepEqual(recoverBatch(r.usable, 2, []).lines, [2]);
  assert.deepEqual(recoveryPlan({ plan, active: { ...active, scope: "different" }, rows }, events, "A").counts, {
    received: 0,
    unsent: 0,
    unknown: 4,
  });
});
