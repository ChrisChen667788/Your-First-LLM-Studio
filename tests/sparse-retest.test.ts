import assert from "node:assert/strict";
import test from "node:test";
import { switchReplay } from "../features/benchmark/switch-replay";
import {
  changedPaths,
  confirmRetest,
  previewRetest,
  retestView,
  RetestInputError,
} from "../features/benchmark/sparse-retest";

const id = (n: number) => "private-" + n;
const reply = (n: number, v = 1) => JSON.stringify({ custom_id: id(n), status: "complete", output: { units: v } });
const ref = (n: number) => JSON.stringify({ custom_id: id(n), expected: { units: 1 } });
const list = (values: number[]) => values.map((v, i) => reply(i + 1, v)).join("\n");
function run(values: number[], changes: Partial<Parameters<typeof switchReplay>[0]> = {}) {
  const base = list(values.map(() => 1));
  return switchReplay({
    expected: values.map((_, i) => ref(i + 1)).join("\n"),
    initial: base,
    baseline: base,
    repeat: base,
    candidate: list(values),
    ...changes,
  });
}
test("sparse confirmations use exact original line order, not file, selection or filter order", () => {
  const review = run([0, 1, 0, 1]);
  const original = structuredClone(review.summary);
  const baseline = "\uFEFF" + reply(3) + "\r\n" + reply(1);
  const preview = previewRetest(review, [3, 1], baseline, [reply(1), reply(3, 0)].join("\n"))!;
  const result = confirmRetest(preview)!;
  assert.deepEqual(
    result.rows.map((r) => r.line),
    [1, 3],
  );
  const span = result.rows[0].baseline.observed!;
  assert.equal(baseline.slice(span.start, span.end), reply(1));
  assert.deepEqual(result.pending, [3]);
  assert.equal(result.summary.requests, 2);
  assert.equal(result.summary.saved, 6);
  assert.deepEqual(
    retestView(result, "all").map((r) => r.line),
    [3, 1],
  );
  assert.deepEqual(
    retestView(result, "fixed").map((r) => r.line),
    [1],
  );
  assert.doesNotMatch(JSON.stringify(result.summary), /units|private|path|custom_id|output|"line"/);
  assert.deepEqual(review.summary, original);
});
test("reject unrelated, ambiguous and malformed rows on either side before confirming", () => {
  const review = run([0, 0]);
  for (const selection of [[], [1, 1], [0], [2, 3]])
    assert.equal(previewRetest(review, selection, reply(1), reply(1)), null);
  const duplicate = run([1, 1], { expected: ref(1) + "\n" + ref(1) });
  assert.equal(previewRetest(duplicate, [1], reply(1), reply(1)), null);
  for (const [line, reason] of [
    [reply(2), "foreign"],
    [reply(1), "conflict"],
    ['{"custom_id":"unrelated","custom_id":"private-1"}', "conflict"],
    ["{", "unreadable"],
  ]) {
    const preview = previewRetest(review, [1], reply(1) + "\n" + line, reply(1) + "\n" + line)!;
    assert.ok(preview.issues.some((issue) => issue.side === "baseline" && issue.reason === reason));
    assert.ok(preview.issues.some((issue) => issue.side === "candidate" && issue.reason === reason));
    assert.equal(confirmRetest(preview), null);
  }
});
test("incomplete and failed outputs never turn into scored failures", () => {
  const review = run([0, 0, 0, 0]);
  const text = [
    '{"custom_id":"private-4","status":"error"}',
    '{"custom_id":"private-2","status":"partial"}',
    '{"custom_id":"private-3","status":"complete","output":"{"}',
  ].join("\n");
  const result = confirmRetest(previewRetest(review, [1, 2, 3, 4], list([1, 1, 1, 1]), text)!)!;
  assert.deepEqual(
    result.rows.map((r) => r.candidate.state),
    ["missing", "partial", "invalid", "error"],
  );
  assert.equal(result.summary.groups.incomplete, 4);
  assert.deepEqual(result.summary.reviewed, { baseline: 4, candidate: 0 });
  assert.equal(changedPaths(result.rows[0].before.sides.C, result.rows[0].candidate), null);
});
test("seven disjoint outcomes account for all selected tasks and isolate unstable baselines", () => {
  const review = run([1, 1, 0, 1, 0, 0, 1], {
    baseline: list([1, 1, 0, 1, 1, 1, 1])
      .split("\n")
      .filter((_, i) => i !== 1)
      .join("\n"),
  });
  const result = confirmRetest(
    previewRetest(
      review,
      [1, 2, 3, 4, 5, 6, 7],
      list([1, 1, 1, 1, 1, 1, 1]),
      list([1, 1, 1, 0, 0, 1, 1]).split("\n").slice(1).join("\n"),
    )!,
  )!;
  assert.deepEqual(result.summary.groups, {
    incomplete: 1,
    history: 1,
    unstable: 1,
    regressed: 1,
    repeated: 1,
    fixed: 1,
    held: 1,
  });
  assert.deepEqual(result.pending, [1, 2, 3, 4, 5]);
  const shifted = confirmRetest(previewRetest(review, [6], reply(6, 0), reply(6))!)!;
  assert.equal(shifted.rows[0].group, "unstable");
});
test("changed error path remains visible when the candidate fails both times", () => {
  const before = run([0], { candidate: reply(1, 0).replace('"units":0', '"units":0,"a/b":1') });
  const after = reply(1, 0).replace('"units":0', '"units":0,"c~d":1');
  const row = confirmRetest(previewRetest(before, [1], reply(1), after)!)!.rows[0];
  assert.deepEqual(changedPaths(row.before.sides.C, row.candidate), {
    both: ["/units"],
    previous: ["/a~1b"],
    current: ["/c~0d"],
  });
});
test("size and line limits locate the affected side", () => {
  const review = run([1]);
  for (const [value, code] of [
    ["", "empty"],
    ["行".repeat(90000), "oversize"],
    [Array(129).fill("{}").join("\n"), "many"],
  ]) {
    assert.throws(
      () => previewRetest(review, [1], value, reply(1)),
      (e: unknown) => e instanceof RetestInputError && e.side === "baseline" && e.code === code,
    );
    assert.throws(
      () => previewRetest(review, [1], reply(1), value),
      (e: unknown) => e instanceof RetestInputError && e.side === "candidate" && e.code === code,
    );
  }
});
