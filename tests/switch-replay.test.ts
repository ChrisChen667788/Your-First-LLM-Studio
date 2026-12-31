import { test } from "node:test";
import assert from "node:assert/strict";
import { ReplayError, referenceSubset, replayView, riskLines, switchReplay } from "../features/benchmark/switch-replay";
import { BatchError } from "../features/benchmark/personal-json-batch";

const request = (id: string) => JSON.stringify({ custom_id: id, expected: { secret: 1 } });
const reply = (id: string, value = 1) =>
  JSON.stringify({ custom_id: id, output: { secret: value }, status: "complete" });
const many = (n: number, fn: (id: string) => string) =>
  Array.from({ length: n }, (_, i) => fn(String(i + 1))).join("\n");
const run = (expected: string, A: string, B: string, repeat: string, C: string) =>
  switchReplay({ expected, initial: A, baseline: B, repeat, candidate: C });
const one = request("1"),
  yes = reply("1"),
  no = reply("1", 2);

test("four answers separate lost fixes, drift and persistent failures from pairwise wins", () => {
  const expected = many(7, request);
  const sheet = (digits: string) => many(7, (id) => reply(id, Number(digits[Number(id) - 1])));
  const result = run(
    expected,
    sheet("2221111"),
    sheet("1221121"),
    sheet("1221111"),
    sheet("2122111").split("\n").slice(0, 6).reverse().join("\r\n"),
  );
  assert.deepEqual(
    result.rows.map((r) => r.group),
    ["relapse", "recovery", "persistent", "regression", "passed", "unstable", "gap"],
  );
  assert.deepEqual(result.summary.groups, {
    relapse: 1,
    recovery: 1,
    persistent: 1,
    regression: 1,
    passed: 1,
    unstable: 1,
    gap: 1,
  });
  assert.equal(result.summary.first.recovery, 1);
  assert.equal(result.summary.next.regression, 2);
  assert.equal(result.summary.bridge.flipped, 1);
  assert.equal(result.summary.bridge.identical, 6);
  assert.deepEqual(riskLines(result), [1, 3, 4, 6, 7]);
  assert.equal(replayView(result, "gap")[0].line, 7);
  assert.equal(replayView(result, "all")[1].line, 6);
  assert.equal(result.rows[0].sides.C.observed?.line, 6);
  assert.equal(result.rows[6].sides.C.observed, undefined);
  assert.doesNotMatch(JSON.stringify(result.summary), /secret|custom_id|checks|path|output|line/);
});

test("unpaired and duplicate answers cannot win, while a missing A cannot invent a prior fix", () => {
  const repeated = run(one, yes, yes, yes, yes + "\n" + no + "\n" + reply("2"));
  assert.equal(repeated.summary.unpaired.C, 3);
  assert.equal(repeated.rows[0].group, "gap");
  assert.equal(repeated.rows[0].sides.C.state, "duplicate");
  assert.equal(repeated.canReuse, true);
  const missing = run(one, reply("2"), yes, yes, no);
  assert.equal(missing.rows[0].group, "regression");
  assert.equal(missing.summary.first.gap, 1);
  const absent = run(one, yes, reply("2"), no, yes);
  assert.equal(absent.summary.next.recovery, 1);
  assert.equal(absent.summary.groups.recovery, 0);
  assert.equal(absent.rows[0].stability, "unknown");
});

test("baseline content is compared without wrapper noise, preserving exact output and strict defaults", () => {
  const wrap = (output: string) => JSON.stringify({ output, status: "complete", custom_id: "1" });
  for (const [value, expected] of [
    ['{"secret":1}', "identical"],
    ['{ "secret": 1.00 }', "different"],
    ['{"secret":1,"extra":false}', "flipped"],
    ["```json\n{}\n```", "unknown"],
  ]) {
    const item = run(one, yes, yes, wrap(value), yes);
    assert.equal(item.rows[0].stability, expected);
  }
  const bad = run(one, yes, no, wrap("```json\n{}\n```"), wrap("{"));
  assert.equal(bad.rows[0].sides.repeat.fault, "fence");
  assert.equal(bad.rows[0].sides.C.fault, "incomplete");
  assert.equal(bad.summary.next.gap, 1);
  const broken = run(one, yes, yes, '{"custom_id":"1","status":"partial"}', '{"custom_id":"1","status":"error"}');
  assert.equal(broken.rows[0].sides.repeat.state, "partial");
  assert.equal(broken.rows[0].sides.C.state, "error");
  assert.equal(broken.rows[0].group, "gap");
});

test("reference export keeps exact numeric tokens and row order, rejects ambiguous IDs and invalid selections", () => {
  const huge = '{"custom_id":"2","expected":{"id":9876543210123456789}}';
  const input = "\uFEFF" + one + "\r\n" + huge + "\r\n";
  assert.equal(referenceSubset(input, [2, 1]), one + "\n" + huge);
  assert.equal(referenceSubset(input, [2]), huge);
  for (const selection of [[], [0], [1, 1], [3], [1.5]]) assert.equal(referenceSubset(input, selection), null);
  for (const invalid of [
    one,
    "{",
    '{"custom_id":"2","expected":"{"}',
    '{"custom_id":"1","custom_id":"3","expected":1}',
  ]) {
    const ref = one + "\n" + invalid;
    assert.equal(referenceSubset(ref, [1]), null);
    assert.equal(run(ref, yes, yes, yes, yes).canReuse, false);
  }
  for (const bad of ["", "a".repeat(256 * 1024 + 1), many(129, reply)])
    assert.throws(() => run(one, yes, yes, bad, yes), BatchError);
});

test("excessive field checks identify the affected new sheet in either position", () => {
  const payload = Array(130).fill(0);
  const ref = many(128, (id) => JSON.stringify({ custom_id: id, expected: payload }));
  const dense = many(128, (id) => JSON.stringify({ custom_id: id, status: "complete", output: payload }));
  const small = JSON.stringify({ custom_id: "1", status: "error" });
  for (const arm of ["repeat", "C"]) {
    assert.throws(
      () => run(ref, small, small, arm === "repeat" ? dense : small, arm === "C" ? dense : small),
      (e: unknown) => e instanceof ReplayError && e.arm === arm && e.code === "dense",
    );
  }
});

test("an exact 256 KiB reference round trips through the full selection", () => {
  const labels = Array.from({ length: 128 }, (_, i) => i + 1);
  const text = labels.map((id, i) => request(String(id)).padEnd(i === 127 ? 2048 : 2047, " ")).join("\n");
  assert.equal(new TextEncoder().encode(text).length, 262144);
  const subset = referenceSubset(text, labels)!;
  assert.equal(subset, text);
  assert.equal(referenceSubset(subset, labels), text);
});
