import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";
import { prepareIntake } from "@/features/benchmark/portable-intake";
import { appendPortable } from "@/features/benchmark/portable-review";
import {
  assertionCounts,
  assertionRuleDiff,
  localAssertion,
  assertionDenominators,
  assertionMatch,
  assertionPreview,
  readAssertions,
  AssertionError,
} from "@/features/benchmark/portable-assertions";

const plan = createPortablePlan(
  {
    scenario: "PrivateSupply",
    at: null,
    draft: null,
    tasks: [1, 2, 3].map((n) => ({
      source: "PrivateSource",
      prompt: "Check item " + n,
      critical: n === 3,
      exact: true,
      fields: [{ key: "count", type: "number", value: "11" }],
    })),
  },
  [2, 3],
  "zh-CN",
  "pf-private",
);
const [two, three] = plan.tasks;
const output = two.expected;
const record = { promptIdx: 0, testIdx: 0, prompt: { raw: two.prompt }, response: { output }, success: true };
const fixture = (rows: unknown[], version = 3) =>
  JSON.stringify({
    config: { providers: ["file://private"], assert: "throw new Error('private')" },
    evalId: "private",
    results: { results: rows, version },
  });

test("31 · inspect v3 additive fields without retaining configuration or field values", () => {
  const report = readAssertions(
    fixture([{ ...record, extraField: "private", "/private/key": "private", response: { output, newFeature: 1 } }]),
  );
  assert.deepEqual(report.unknown, ["[].extraField", "[].…", "response.newFeature"]);
  assert.doesNotMatch(JSON.stringify(report), /throw new|file:|\/private\/key/);
  assert.deepEqual(report.columns, [0]);
  assert.throws(
    () => readAssertions(fixture([record], 2)),
    (e: unknown) => e instanceof AssertionError && e.issue === "version",
  );
  assert.throws(() => readAssertions(fixture([{ ...record, testIdx: -1 }])), AssertionError);
  assert.throws(
    () => readAssertions(fixture([record]).replace('"version":3', '"version":3,"ver\\u0073ion":3')),
    AssertionError,
  );
  assert.throws(() => readAssertions(fixture(Array(513).fill(record))), AssertionError);
  assert.throws(() => readAssertions(fixture([{ ...record, body: "文".repeat(200000) }])), AssertionError);
});
test("32 · distinct resolved columns and original row numbers survive remapping", () => {
  const report = readAssertions(fixture([{ ...record, promptIdx: 8 }, record, { ...record, promptIdx: 11 }]));
  assert.deepEqual(report.columns, [0, 8, 11]);
  assert.throws(() => assertionCounts(report, { A: 0, B: 0 }, new Set()), AssertionError);
  assert.throws(() => assertionCounts(report, { B: 4 }, new Set()), AssertionError);
  assert.deepEqual(
    assertionCounts(report, { A: 11, B: 8 }, new Set()).selected.map((row) => row.source),
    [1, 3],
  );
  assert.deepEqual(
    assertionCounts(report, { B: 0 }, new Set()).selected.map((row) => row.source),
    [2],
  );
});
test("33 · a skipped row counts once, even when the original assertion included an error", () => {
  const report = readAssertions(
    fixture([
      record,
      { ...record, success: false, failureReason: 1, error: "expected equality" },
      { ...record, success: false, gradingResult: { pass: false } },
      { ...record, success: false, failureReason: 2, response: { error: "offline" } },
      { ...record, success: false, failureReason: 0 },
    ]),
  );
  const stats = assertionCounts(report, { A: 0 }, new Set([2]));
  assert.deepEqual(stats.counts, { pass: 1, error: 1, assert: 1, skip: 1, unknown: 1 });
  assert.equal(
    Object.values(stats.counts).reduce((n, v) => n + v, 0),
    stats.selected.length,
  );
  assert.equal(assertionCounts(report, { A: 0 }, new Set()).counts.assert, 2);
  assert.deepEqual(stats.retry, [4]);
  assert.equal(report.rows[3].answer, undefined);
});
test("34 · keep both verdicts, require explicit association and reject changed prompts or unauthorized IDs", async () => {
  const report = readAssertions(
    fixture([
      { ...record, success: false, failureReason: 1 },
      { ...record, response: { output: '{"count":15}' } },
      { ...record, prompt: undefined },
      { ...record, vars: { custom_id: three.id } },
      { ...record, prompt: { raw: "changed" } },
    ]),
  );
  const [pass, fail, unbound, badId, badInput] = report.rows;
  const scope = await freezeScope(plan, [], makeBudget(plan, [2], "both"), 2, []);
  assert.equal(assertionPreview(plan, scope.A, pass, "A", 2)?.verdict, "pass");
  assert.equal(assertionPreview(plan, scope.A, pass, "A", 2)?.conflict, true);
  assert.equal(assertionPreview(plan, scope.A, fail, "A", 2)?.conflict, true);
  assert.equal(pass.result, "assert");
  assert.equal(fail.result, "pass");
  for (const row of [badId, badInput]) assert.deepEqual(assertionMatch(plan, scope.A, row), []);
  assert.equal(assertionPreview(plan, scope.A, unbound, "A", 3), undefined);
  const candidate = assertionPreview(plan, scope.A, unbound, "A", 2)!;
  assert.equal(candidate.entry.prompt, undefined);
  const imported = prepareIntake(plan, scope, [], "A", [candidate.entry]);
  assert.ok("stage" in imported);
  assert.deepEqual(imported.manual, [1]);
  const added = appendPortable(plan, [], "A", imported.stage);
  assert.equal(added.issue, undefined);
  assert.equal(added.rows[0].verdict, candidate.verdict);
  assert.equal(added.rows[0].original, 2);
  const again = prepareIntake(plan, scope, added.rows, "A", [candidate.entry]);
  assert.ok("issue" in again);
});
test("35 · absent references require repair, only execution errors are retry suggestions", () => {
  const broken = { ...record, success: false, failureReason: 2 };
  const report = readAssertions(
    fixture([
      broken,
      { ...broken, testCase: { assert: [{ type: "equals" }] } },
      { ...broken, error: "Missing reference answer" },
      { ...broken, vars: { expected: null } },
      {
        ...broken,
        failureReason: 1,
        gradingResult: { componentResults: [{ pass: false, assertion: { type: "contains", value: "" } }] },
      },
      { ...broken, testCase: { assert: [{ type: "is-json" }] } },
    ]),
  );
  const stats = assertionCounts(report, { B: 0 }, new Set());
  assert.deepEqual(stats.fix, [2, 3, 4, 5]);
  assert.deepEqual(stats.retry, [1, 6]);
  assert.deepEqual(assertionCounts(report, { B: 0 }, new Set([1, 2])).retry, [6]);
});
test("34 · no local pass for missing, object or truncated output", () => {
  for (const response of [{}, { output: { count: 11 } }, { output, finishReason: "length" }, { output: " " }]) {
    const row = readAssertions(fixture([{ ...record, response }])).rows[0];
    assert.equal(assertionPreview(plan, [2], row, "A", 2), undefined);
  }
});

test("34 · conflicting IDs or explicit scope claims cannot bypass the intake check", async () => {
  const scope = await freezeScope(plan, [], makeBudget(plan, [2], "both"), 2, []);
  const { rows } = readAssertions(
    fixture([
      { ...record, custom_id: two.id, vars: { custom_id: three.id } },
      { ...record, batch_id: "unrelated" },
      { ...record, side: "B" },
      { ...record, response: { output, metadata: { finish_reason: "length" } } },
    ]),
  );
  assert.deepEqual(assertionMatch(plan, scope.A, rows[0]), []);
  for (const row of rows.slice(1, 3)) {
    const entry = assertionPreview(plan, scope.A, row, "A", 2)!.entry;
    assert.ok("issue" in prepareIntake(plan, scope, [], "A", [entry]));
  }
  assert.equal(rows[3].answer, undefined);
});

test("26 · visible denominator counts distinct test cells and lists missing, partial and repeated outcomes", () => {
  const report = readAssertions(
    fixture([
      { ...record, gradingResult: { componentResults: [{ pass: true }, { pass: true }] } },
      { ...record, testIdx: 7, testCase: { assert: [{}, {}] }, gradingResult: { componentResults: [{ pass: true }] } },
      { ...record, testIdx: 99, promptIdx: 1 },
      { ...record, testIdx: 99, promptIdx: 1 },
    ]),
  );
  const parts = report.rows.map((row) => ({
    row,
    side: row.column ? ("B" as const) : ("A" as const),
    local: localAssertion(row, assertionPreview(plan, [2], row, "A", 2), false, false),
  }));
  const [a, b] = assertionDenominators(report, { A: 0, B: 1 }, parts);
  assert.deepEqual(parts[0].row.checks, { known: 2, missing: 0 });
  assert.equal(a.total, 3);
  assert.equal(a.passed, 1);
  assert.deepEqual(a.missing, [7, 99]);
  assert.equal(b.total, 3);
  assert.equal(b.passed, 0);
  assert.deepEqual(b.missing, [0, 7]);
  assert.deepEqual(b.repeat, [99]);
  assert.equal(b.localPassed, 0);
});
test("27 · rescore the same bytes with and without extra fields without altering the frozen rule or answer", () => {
  const row = readAssertions(fixture([{ ...record, response: { output: '{"count":11,"extra":0}' } }])).rows[0];
  const before = JSON.stringify([row, plan]);
  const baseline = assertionPreview(plan, [2], row, "A", 2)!,
    trial = assertionRuleDiff(plan, [2], row, "A", 2)!;
  assert.equal(baseline.exact, true);
  assert.equal(baseline.conflict, true);
  assert.equal(baseline.verdict, "fail");
  assert.equal(trial.exact, false);
  assert.equal(trial.conflict, false);
  assert.equal(trial.verdict, "pass");
  assert.equal(baseline.version, trial.version);
  assert.deepEqual(baseline.entry, trial.entry);
  assert.equal(JSON.stringify([row, plan]), before);
  assert.equal(assertionRuleDiff(plan, [3], row, "A", 2), undefined);
});
test("28 · critical business failures, normal disagreements and missing evidence are independently identifiable", () => {
  const [critical, ordinary, unknown] = readAssertions(
    fixture([
      { ...record, prompt: three.prompt, response: { output: '{"count":0}' } },
      { ...record, response: { output: '{"count":0}' } },
      { ...record, response: { output: null } },
    ]),
  ).rows;
  const category = (row: typeof critical, line: number) =>
    localAssertion(row, assertionPreview(plan, [2, 3], row, "A", line), false, false).category;
  assert.equal(category(critical, 3), "critical");
  assert.equal(category(ordinary, 2), "conflict");
  assert.equal(category(unknown, 2), "missing");
});
test("29–30 · a paused reference stays out of personal verdicts and resuming affects only its own grade", () => {
  const report = readAssertions(
    fixture([
      { ...record, success: false, failureReason: 1, vars: { reference: null } },
      { ...record, testIdx: 1 },
    ]),
  );
  const original = JSON.stringify(report);
  const inspect = (paused: boolean) => {
    const rows = report.rows.map((row) => ({
      row,
      side: "A" as const,
      local: localAssertion(row, assertionPreview(plan, [2], row, "A", 2), paused, false),
    }));
    return { rows, totals: assertionDenominators(report, { A: 0 }, rows)[0] };
  };
  const before = inspect(true),
    after = inspect(false);
  assert.deepEqual(before.rows[0].local, { category: "held", verdict: "pending" });
  assert.equal(before.totals.localPassed, 1);
  assert.equal(before.totals.localFailed, 0);
  assert.equal(after.totals.localPassed, 2);
  assert.deepEqual(after.rows[1], before.rows[1]);
  assert.equal(JSON.stringify(report), original);
});
