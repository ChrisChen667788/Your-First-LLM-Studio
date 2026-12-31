import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { assertionBytes, AssertionError } from "@/features/benchmark/portable-assertions";
import {
  compareSnapshots,
  readSnapshot,
  reviewSnapshot,
  openSnapshot,
  SnapshotConflict,
} from "@/features/benchmark/portable-snapshot-diff";

const plan = createPortablePlan(
  {
    scenario: "Private",
    at: null,
    draft: null,
    tasks: [1, 2, 3, 4].map((n) => ({
      source: "Hidden",
      prompt: "Private invoice " + n,
      critical: false,
      exact: true,
      fields: [{ key: "price", type: "number", value: String(n) }],
    })),
  },
  [1, 2, 3, 4],
  "en",
  "batch-pf",
);
const row = (line: number, pass: boolean, id = "initial-" + line, latencyMs = 125) => {
  const task = plan.tasks[line - 1];
  return {
    id,
    testIdx: line - 1,
    promptIdx: 0,
    vars: { custom_id: task.id },
    prompt: { raw: task.prompt },
    provider: { id: "local:private", config: { temperature: 0, top_p: 0.5 } },
    response: { output: pass ? task.expected : '{"price":0}', cached: false },
    latencyMs,
    success: pass,
    failureReason: pass ? 0 : 1,
    gradingResult: { pass },
  };
};
const report = (rows: unknown[], config: unknown = {}) =>
  JSON.stringify({ evalId: "private-original", results: { version: 3, results: rows }, config });
const load = async (rows: unknown[]) => (await readSnapshot(plan, report(rows))).select(0);
const conflict = (issue: SnapshotConflict["issue"]) => (e: unknown) =>
  e instanceof SnapshotConflict && e.issue === issue;

test("36 · freeze task, source and rule at file read and retain no prompt, output or provider settings", async () => {
  const source = structuredClone(plan);
  const file = await readSnapshot(
    source,
    report([row(1, true)], { defaultTest: { assert: "throw new Error('Hidden')" } }),
  );
  source.tasks[0].prompt = "changed";
  const frozen = await file.select(0);
  assert.equal(frozen.rows[0].local, "pass");
  assert.equal(frozen.rows[0].source, 1);
  assert.ok(Object.isFrozen(frozen.rows[0]) && Object.isFrozen(frozen.rows) && Object.isFrozen(frozen));
  assert.doesNotMatch(JSON.stringify(frozen), /price|private|Hidden|invoice|initial|throw|batch-pf/i);
  const altered = structuredClone(plan);
  altered.tasks[0].rule.exactKeys = false;
  const other = await (await readSnapshot(altered, report([row(1, true)]))).select(0);
  assert.throws(() => compareSnapshots(frozen, other), conflict("plan"));
  assert.throws(() => reviewSnapshot(frozen, other), conflict("plan"));
});

test("36–37 · never pair by row order, testIdx, conflicting IDs, mismatched batch or duplicate task", async () => {
  const good = row(1, true),
    second = row(2, true);
  for (const change of [
    { batch_id: "wrong" },
    { prompt: second.prompt },
    { custom_id: second.vars.custom_id },
    { vars: {}, prompt: undefined },
    { side: "test" },
  ]) {
    await assert.rejects(load([{ ...good, ...change }]), conflict("unmatched"));
  }
  await assert.rejects(load([good, { ...second, id: good.id }]), conflict("duplicate"));
  await assert.rejects(load([good, { ...good, id: "other" }]), conflict("duplicate"));
  const f = await readSnapshot(plan, report([good, { ...second, promptIdx: 1 }, { ...good, promptIdx: 1 }]));
  assert.deepEqual(f.columns, [0, 1]);
  assert.deepEqual(
    (await f.select(1)).rows.map((r) => [r.source, r.line]),
    [
      [2, 2],
      [3, 1],
    ],
  );
  await assert.rejects(f.select(2), AssertionError);
  const fallback = await load([{ ...second, vars: undefined, testIdx: 0 }]);
  assert.equal(fallback.rows[0].line, 2);
});

test("37 · distinguish all four changes across partial exports with reordering", async () => {
  const before = await load([row(1, false), row(2, true), row(3, false)]);
  const after = await load([row(4, true), { ...row(2, true), testIdx: 0 }, row(1, true, "rerun1", 150)]);
  const diff = compareSnapshots(before, after);
  assert.deepEqual(
    diff.rows.map((r) => r.change),
    ["replaced", "same", "removed", "added"],
  );
  assert.equal(diff.summary.missing, 1);
  assert.equal(diff.summary.new, 2);
  assert.equal(diff.rows[1].observed, "reused");
});

test("38 · cached, contradictory, unknown, reused and invalid durations never imply a new measurement", async () => {
  const old = row(1, false),
    next = row(1, true, "new", 300);
  const before = await load([old]);
  for (const changes of [
    { response: { ...next.response, cached: true } },
    { response: { ...next.response, cached: undefined } },
    { response: { ...next.response, metadata: { cached: true } } },
    { id: old.id },
    { id: undefined },
    { latencyMs: null },
    { latencyMs: -1 },
    { latencyMs: "8" },
    { latencyMs: 86400001 },
  ]) {
    const after = await load([{ ...next, ...changes }]);
    const diff = compareSnapshots(before, after);
    assert.equal(diff.summary.new, 0);
    assert.equal(diff.summary.missing, 1);
    assert.equal(diff.rows[0].delta, undefined);
    assert.equal(diff.rows[0].old?.duration, 125);
  }
  const responseId = (item: typeof old) => ({ ...item, response: { ...item.response, id: "reply-1" } });
  assert.equal(
    compareSnapshots(await load([responseId(old)]), await load([responseId(next)])).rows[0].observed,
    "reused",
  );
  const other = await load([row(2, true, next.id)]);
  assert.equal(compareSnapshots(other, await load([next])).summary.new, 0);
});

test("39 · local grading recovers only complete replies, leaves a missing judge independent", async () => {
  const supplied = row(1, true);
  const absent = {
    ...supplied,
    success: undefined,
    failureReason: undefined,
    gradingResult: undefined,
    testCase: { assert: [{ type: "llm-rubric", value: "must not run" }] },
  };
  const snapshot = await load([absent]);
  assert.deepEqual(reviewSnapshot(snapshot).rescored, [1]);
  assert.deepEqual(reviewSnapshot(snapshot).judges, [1]);
  assert.equal(snapshot.rows[0].upstream, "unknown");
  assert.equal(snapshot.rows[0].local, "pass");
  for (const response of [
    undefined,
    { ...supplied.response, truncated: true },
    { ...supplied.response, error: "failed" },
    { ...supplied.response, finish_reason: "length" },
    { output: "   " },
  ]) {
    const broken = await load([{ ...absent, response }]);
    assert.equal(broken.rows[0].local, "pending");
    assert.deepEqual(reviewSnapshot(broken).rescored, []);
  }
});

test("40 · undo restores timing, source, grade and todo together; missing rows survive a partial rerun", async () => {
  const before = await load([row(1, false), row(2, false)]);
  const saved = structuredClone(reviewSnapshot(before));
  const after = await load([row(1, true, "after", 900), row(3, true)]);
  const merged = reviewSnapshot(before, after);
  assert.deepEqual(merged.todo, [2]);
  assert.equal(merged.current[0].source, after);
  assert.equal(merged.current[0].row.duration, 900);
  assert.equal(merged.current[1].source, before);
  assert.deepEqual(reviewSnapshot(before), saved);
});

test("43 · show slower fixes, faster fixes, lost passes and missing evidence separately", async () => {
  const before = await load([row(1, false), row(2, false), row(3, true), row(4, false)]);
  const after = await load([row(1, true, "r1", 200), row(2, true, "r2", 0), row(3, false, "r3", 125)]);
  const diff = compareSnapshots(before, after);
  assert.deepEqual(
    diff.rows.map((r) => r.delta),
    [75, -125, undefined, undefined],
  );
  assert.equal(diff.summary.fixed, 2);
  assert.equal(diff.summary.slower, 1);
  assert.equal(diff.summary.regressed, 1);
  assert.equal(diff.summary.missing, 1);
});

test("43 · configuration changes, missing settings and mixed clocks cannot establish wait changes", async () => {
  const before = await load([row(1, false)]);
  const next = row(1, true, "fixed", 120);
  for (const change of [
    { provider: { id: "local:private" } },
    { provider: { ...next.provider, config: { temperature: 1 } } },
    { provider: { ...next.provider, id: "other" } },
    { scope: "different" },
    { testCase: { assert: [{ type: "equals" }] } },
    { prompt: undefined },
    { response: { ...next.response, model: "other" } },
  ]) {
    const after = await load([{ ...next, ...change }]);
    const diff = compareSnapshots(before, after);
    assert.equal(diff.summary.incomparable, 1);
    assert.equal(diff.summary.fixed, 0);
    assert.equal(diff.rows[0].delta, undefined);
    assert.deepEqual(reviewSnapshot(before, after).todo, [1]);
  }
  const otherClock = await load([
    { ...next, latencyMs: undefined, response: { ...next.response, latencyMs: 120 } },
  ]);
  assert.equal(compareSnapshots(before, otherClock).rows[0].delta, undefined);
  const sorted = await load([{ ...next, provider: { ...next.provider, config: { top_p: 0.5, temperature: 0 } } }]);
  assert.equal(compareSnapshots(before, sorted).rows[0].delta, -5);
});

test("46 · refuse oversize before I/O, invalidate cancelled reads and reject duplicate JSON members", async () => {
  let reads = 0;
  const blob = new Blob(["a".repeat(assertionBytes + 1)]);
  blob.arrayBuffer = async () => {
    reads++;
    return new ArrayBuffer(0);
  };
  await assert.rejects(
    openSnapshot(plan, blob, () => true),
    AssertionError,
  );
  assert.equal(reads, 0);
  const valid = new Blob([report([row(1, true)])]);
  let current = true;
  const reading = openSnapshot(plan, valid, () => current);
  current = false;
  assert.equal(await reading, undefined);
  await assert.rejects(
    readSnapshot(plan, report([row(1, true)]).replace('"version":3', '"version":3,"version":3')),
    AssertionError,
  );
});

test("36, 39 · resolve testCase IDs, reject contradictory sources and respect adapter stop metadata", async () => {
  const sample = row(1, true);
  const testCase = { vars: sample.vars };
  const known = await load([{ ...sample, testCase, prompt: undefined, vars: undefined }]);
  assert.equal(known.rows[0].line, 1);
  assert.equal(known.rows[0].config, undefined);
  await assert.rejects(load([{ ...row(2, true), testCase }]), conflict("unmatched"));
  for (const metadata of [{ status: "incomplete" }, { truncated: true }, { done_reason: "max_output_tokens" }]) {
    const current = await load([{ ...sample, response: { ...sample.response, metadata } }]);
    assert.equal(current.rows[0].local, "pending");
  }
  const file = await readSnapshot(
    plan,
    report([{ ...sample, gradingResult: undefined }], { defaultTest: { assert: [{ type: "llm-rubric" }] } }),
  );
  assert.deepEqual(reviewSnapshot(await file.select(0)).judges, [1]);
});
