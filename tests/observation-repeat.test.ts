import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { countRepeats, openRepeats, readRepeats, repeatLimits } from "@/features/benchmark/observation-repeat";
import { AssertionError, assertionBytes } from "@/features/benchmark/portable-assertions";

const plan = createPortablePlan(
  {
    scenario: "privateScenario",
    at: null,
    draft: null,
    tasks: [11, 27].map((n) => ({
      source: "privateSource",
      prompt: "privateTask" + n,
      exact: true,
      critical: true,
      fields: [{ key: "secretPrice", type: "number", value: String(n) }],
    })),
  },
  [1, 2],
  "en",
  "private-repeat",
);

const trial = (repeatIndex: number, line = 1, id = "run" + line + "-" + repeatIndex) => {
  const task = plan.tasks[line - 1];
  return {
    id,
    testIdx: line - 1,
    promptIdx: 0,
    repeatIndex,
    vars: { custom_id: task.id },
    prompt: { raw: task.prompt },
    provider: { id: "privateProvider", config: { temperature: 0 } },
    response: { output: task.expected, cached: false },
    success: true,
    latencyMs: 100,
  };
};
const envelope = (results: unknown[], evalId: string | undefined = "privateEval") =>
  JSON.stringify({ evalId, results: { version: 3, results } });
const read = (...rows: unknown[]) => readRepeats(plan, envelope(rows));

test("31 · non-contiguous repeat indices coexist with the same testIdx and other tasks", async () => {
  const file = await read(trial(0), trial(1), trial(0, 2), trial(Number.MAX_SAFE_INTEGER));
  const ledger = countRepeats([file]);
  assert.equal(ledger.counts.fresh, 4);
  assert.deepEqual(
    ledger.rows.map((r) => [r.line, r.repeat]),
    [
      [1, 0],
      [1, 1],
      [2, 0],
      [1, Number.MAX_SAFE_INTEGER],
    ],
  );
  assert.ok(ledger.rows.every((r) => r.verdict === "pass"));
  assert.ok(Object.isFrozen(file.entries[0]) && Object.isFrozen(file.entries));
  assert.doesNotMatch(JSON.stringify(ledger), /private|secretPrice|run1-|temperature/i);
});

test("31 · never guess from test position, repeat count, invalid or contradictory indices", async () => {
  const first = trial(0);
  const rows = [undefined, null, -1, "1", 1.2, Number.MAX_SAFE_INTEGER + 1].map((repeatIndex, i) => ({
    ...first,
    id: "a" + i,
    testIdx: i,
    repeatIndex,
    repeat: 8,
  }));
  const result = countRepeats([
    await read(
      ...rows,
      { ...first, id: "b", metadata: { repeatIndex: 7 } },
      { ...first, id: "c", repeatIndex: undefined, metadata: { repeatIndex: 3 } },
    ),
  ]);
  assert.equal(result.counts.unknown, 7);
  assert.equal(result.counts.fresh, 1);
  assert.equal(result.rows.at(-1)?.repeat, 3);
  assert.ok(result.rows.slice(0, -1).every((r) => r.repeat === undefined));
});

test("32 · exact cache source is order-independent and isolated by evaluation, task, provider, repetition and answer", async () => {
  const fresh = trial(0);
  const cached = { ...fresh, id: "cache", response: { ...fresh.response, cached: true } };
  const initial = await read(fresh);
  const hit = await read(cached);
  assert.deepEqual(countRepeats([hit, initial]).rows[0].from, { file: 2, source: 1 });
  for (const file of [
    await readRepeats(plan, envelope([cached], "otherEval")),
    await read({ ...cached, repeatIndex: 1 }),
    await read({ ...cached, provider: { ...fresh.provider, config: { temperature: 0.2 } } }),
    await read({ ...cached, prompt: trial(0, 2).prompt }),
    await read({ ...cached, batch_id: "other" }),
    await read({ ...cached, testCase: { vars: trial(0, 2).vars } }),
    await read({ ...cached, response: { ...cached.response, output: "other" } }),
    await read({ ...cached, response: { ...cached.response, metadata: { truncated: true } } }),
    await read({ ...cached, repeatIndex: undefined }),
  ])
    assert.equal(countRepeats([initial, file]).rows[1].from, undefined);
  const same = await read({ ...fresh, id: "alt" });
  assert.equal(countRepeats([initial, same, hit]).rows[2].from, undefined);
});

test("33 · only one original contributes to execution count and changed payloads hold every copy", async () => {
  const fresh = trial(0);
  const one = await read(fresh);
  const reordered = await read({ ...fresh, testIdx: 8, promptIdx: 5 });
  const report = countRepeats([one, reordered, one]);
  assert.equal(report.counts.fresh, 1);
  assert.equal(report.counts.duplicate, 2);
  assert.equal(report.freshMs, 100);
  for (const altered of [
    { ...fresh, latencyMs: 20 },
    { ...fresh, response: { output: "changed", cached: false } },
    { ...fresh, repeatIndex: 1 },
    { ...trial(0, 2), id: fresh.id },
  ]) {
    const result = countRepeats([one, await read(altered), one], true);
    assert.equal(result.counts.conflict, 3);
    assert.equal(result.counts.fresh, 0);
    assert.equal(result.rescored, 0);
    assert.equal(result.freshMs, 0);
  }
  const unnamed = { ...fresh, id: undefined };
  const file = await read(unnamed, unnamed);
  const result = countRepeats([file, file]);
  assert.equal(result.counts.unknown, 2);
  assert.equal(result.counts.duplicate, 2);
});

test("33 · recycled provider response IDs cannot add independent execution evidence", async () => {
  const fresh = trial(1);
  const a = { ...fresh, response: { ...fresh.response, id: "resp" } };
  const b = { ...a, id: "new" };
  assert.equal(countRepeats([await read(a, b)]).counts.duplicate, 1);
  assert.equal(countRepeats([await read(a, { ...b, repeatIndex: 3 })]).counts.conflict, 2);
});

test("34 · explicit cache misses with complete identity only, failed, missing and conflicting counts remain separate", async () => {
  const first = trial(0);
  const records = [
    { ...first, latencyMs: 0 },
    { ...trial(1), response: { output: "foo", cached: true } },
    { ...trial(2), response: { output: "foo", tokenUsage: { cached: 50 } } },
    { ...trial(3), cached: true },
    { ...trial(4), failureReason: 2 },
    { ...trial(5), response: { ...first.response, status: "interrupted" } },
    { ...trial(6), regraded: true },
    { ...trial(7), provider: { label: "privateProvider" } },
    { ...trial(8), evaluationId: "wrong" },
    { ...trial(9), latencyMs: -2 },
  ];
  const report = countRepeats([await read(...records)]);
  assert.deepEqual(report.counts, { fresh: 2, cached: 1, unknown: 6, regraded: 1, duplicate: 0, conflict: 0 });
  assert.equal(report.timed, 1);
  assert.equal(report.freshMs, 0);
  assert.equal(report.rows[5].verdict, "pending");
});

test("35 · rule-only changes preserve timing, count once, never invoke a judge or overwrite grades", async () => {
  const first = trial(0);
  const row = {
    ...first,
    response: { ...first.response, output: '{"secretPrice":11,"extra":2}' },
    testCase: {
      assert: [{ type: "llm-rubric" }, { type: "javascript", value: "throw Error('must not execute')" }],
    },
  };
  const files = [await read(row), await read({ ...row, success: false, gradingResult: { pass: false } })];
  const original = countRepeats(files);
  assert.equal(original.counts.fresh, 1);
  assert.equal(original.counts.regraded, 1);
  const revised = countRepeats(files, true);
  assert.equal(revised.rescored, 1);
  assert.equal(revised.changed, 1);
  assert.equal(revised.rows[0].judge, true);
  assert.equal(revised.rows[0].verdict, "fail");
  assert.equal(revised.rows[0].alternative, "pass");
  assert.deepEqual(revised.counts, original.counts);
  assert.equal(revised.freshMs, original.freshMs);
  assert.deepEqual(countRepeats(files), original);
  assert.doesNotMatch(JSON.stringify(files), /must not execute|secretPrice/);
});

test("31–35 · file limits, duplicate JSON keys and stale reads cannot partially replace an earlier review", async () => {
  let calls = 0;
  const huge = new Blob(["x".repeat(assertionBytes + 1)]);
  huge.arrayBuffer = async () => {
    calls++;
    return new ArrayBuffer(0);
  };
  await assert.rejects(
    openRepeats(plan, [huge], () => true),
    AssertionError,
  );
  assert.equal(calls, 0);
  const valid = new Blob([envelope([trial(0)])]);
  await assert.rejects(
    openRepeats(plan, Array(repeatLimits.files + 1).fill(valid), () => true),
    AssertionError,
  );
  const malformed = new Blob([envelope([trial(0)]).replace('"repeatIndex":0', '"repeatIndex":2,"repeatIndex":0')]);
  await assert.rejects(
    openRepeats(plan, [valid, malformed], () => true),
    AssertionError,
  );
  const invalid = new Blob([new Uint8Array([0xff])]);
  await assert.rejects(openRepeats(plan, [invalid], () => true));
  assert.equal(await openRepeats(plan, [valid], () => ++calls === 1), undefined);
  const files = await openRepeats(plan, [valid], () => true);
  assert.equal(countRepeats(files!).counts.fresh, 1);
});
