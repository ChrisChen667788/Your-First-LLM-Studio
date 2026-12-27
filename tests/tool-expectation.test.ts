import assert from "node:assert/strict";
import test from "node:test";
import { checkToolTrace, type ToolExpectation } from "@/features/benchmark/tool-expectation";
import type { TraceCall, ToolTrace } from "@/features/benchmark/tool-trace-types";

const expected: ToolExpectation = { name: "lookup.event", count: 1, args: { slot: 1 }, exact: true };
const sample: TraceCall = { name: expected.name, args: { slot: 1 } };
function check(calls: TraceCall[], changes?: Partial<ToolExpectation>) {
  const actual = checkToolTrace({ ok: true, kind: "chat", calls, text: true }, { ...expected, ...changes });
  assert.ok(actual.eligible);
  return actual;
}
const compare = (args: TraceCall["args"], want: TraceCall["args"], exact = true) =>
  check([{ name: sample.name, args }], { args: want, exact });

test("3.24 · exact name, count and explicit no-tool intent", () => {
  assert.ok(check([sample]).passed);
  assert.equal(check([{ ...sample, name: "lookup.Event" }]).calls[0].nameMatch, false);
  assert.equal(check([]).passed, false);
  const extra = check([sample, sample]);
  assert.equal(extra.passed, false);
  assert.equal(extra.countMatch, false);
  assert.ok(check([], { count: 0, name: "" }).passed);
  const unsolicited = check([sample], { count: 0, name: "" });
  assert.equal(unsolicited.passed, false);
  assert.equal(unsolicited.calls[0].passed, false);
  assert.equal(unsolicited.calls.filter((call) => !call.nameMatch).length, 0);
  assert.ok(check([sample, sample], { count: 2 }).passed);
});

test("3.24 · duplicate detection follows full argument values, including ignored fields", () => {
  const extra = { ...sample, args: { x: { a: [1, "a"], b: 2 }, slot: 1 } };
  const reorder = { ...sample, args: { slot: 1, x: { b: 2, a: [1, "a"] } } };
  const result = check([sample, extra, reorder, { ...extra, name: "other" }, extra], { count: 5, exact: false });
  assert.equal(result.duplicates, 2);
  assert.deepEqual(result.calls.map(r => r.duplicate), [false, false, true, false, true]);
  assert.deepEqual(result.calls.map(r => r.index), [0, 1, 2, 3, 4]);
});

test("3.24 · unresolved traces and invalid expectations do not count as failures", () => {
  assert.deepEqual(checkToolTrace({ ok: false, problem: "incomplete" }, expected),
    { eligible: false, problem: "incomplete", passed: null });
  const trace: ToolTrace = { ok: true, kind: "ollama", text: false, calls: [sample] };
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  for (const patch of [
    { name: "a b" }, { count: 1.5 }, { count: -1 }, { count: 33 },
    { args: cycle }, { args: { id: 2 ** 54 } }, { args: { value: NaN } }, { args: { bad: "\ud800" } },
  ]) {
    assert.deepEqual(checkToolTrace(trace, { ...expected, ...patch }),
      { eligible: false, passed: null, problem: "expectation" });
  }
  assert.equal(checkToolTrace({ ...trace, calls: Array(33).fill(sample) }, expected).passed, null);
  assert.equal(checkToolTrace({ ...trace, calls: [{ ...sample, args: { n: Infinity } }] }, expected).passed, null);
});

test("3.25 · a missing branch is one missing field, null is a value and inherited fields never count", () => {
  const result = compare({ none: null, data: false }, { inner: { a: 1, b: 2 }, none: {}, data: "false", toString: 1 });
  assert.deepEqual(result.diff, { missing: 2, type: 2, extra: 0, value: 0, length: 0 });
  assert.equal(compare({ a: [] }, { a: {} }).diff.type, 1);
  assert.equal(compare({ a: null }, { a: null }).passed, true);
  assert.equal(compare({}, { ["__proto__"]: true }).diff.missing, 1);
});

test("3.25 · values, positional arrays and extra fields are independent, output contains counts only", () => {
  const input = { privateInput: { subject: "NEVER_ECHO", recipients: ["y","x","z"], extraKey: true } };
  const want = { privateInput: { subject: "SECRET", recipients: ["x","y"] } };
  const result = compare(input, want);
  assert.deepEqual(result.diff, { missing: 0, type: 0, extra: 1, value: 3, length: 1 });
  assert.doesNotMatch(JSON.stringify(result), /SECRET|NEVER_ECHO|privateInput|extraKey|lookup.event|subject/);
  assert.equal(compare(input, want, false).diff.length, 1);
  assert.equal(compare({ list: [{ n: 2, x: 3 }] }, { list: [{ n: 2 }] }, false).passed, true);
  assert.equal(compare({ list: [{ n: 2, x: 3 }] }, { list: [{ n: 2 }] }).passed, false);
  assert.equal(compare({ list: [{ n: 2 }, {}] }, { list: [{ n: 2 }] }, false).passed, false);
});
