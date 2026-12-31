import test from "node:test";
import assert from "node:assert/strict";
import { compareFields, isFieldMap, ruleFields, type FieldInput } from "@/features/benchmark/handover-field";
import { reviewSource } from "@/features/benchmark/recheck-review";
import { exampleRules } from "@/features/benchmark/recheck-rules";
import { resultValue } from "@/features/benchmark/recheck-trace-core";
import { sourceA } from "./fixtures/recheck-sample";

const old = '{"order":"0012","memo":null}';
const order = { from: "/order", to: "/order" };
function input(raw: unknown, original: unknown = old): FieldInput {
  const call = {
    id: "x",
    name: "lookup",
    args: {},
    message: 1,
    line: 1,
    result: resultValue(original),
    state: "returned" as const,
  };
  return {
    source: { digest: "", raw: "", trace: { kind: "messages", calls: [call], line: 1, text: false } },
    call,
    original,
    target: { raw },
  };
}
const check = (raw: unknown, original: unknown = old) => compareFields(input(raw, original), order);

test("21 · byte claims require both original strings. Structural equality does not depend on object order", async () => {
  const source = await reviewSource(sourceA),
    call = source.trace.calls[0];
  const original = JSON.parse(sourceA).messages[call.resultMessage! - 1].content;
  const loaded = { source, call, original, target: { raw: original } };
  assert.equal(compareFields(loaded).status, "bytes");
  assert.equal(compareFields({ ...loaded, original: undefined }).status, "equivalent");
  assert.equal(compareFields({ ...loaded, original: '{"order":"not this result"}' }).status, "invalid");
  assert.equal(check({ memo: null, order: "0012" }).status, "equivalent");
  assert.equal(check('{"memo":null, "order":"0012"}').status, "equivalent");
  assert.equal(check(old + " ").status, "equivalent");
  assert.equal(check("库存 12", "库存 12").status, "bytes");
  assert.equal(check("库存 12", "库存 1").status, "changed");
  assert.equal(check("12", 12).status, "changed");
  assert.equal(check(null, null).status, "equivalent");
  assert.equal(check("null", null).status, "changed");
});
test("21 · absent, conflicting and malformed evidence cannot produce a trustworthy match", () => {
  const a = input(old);
  for (const i of [
    { ...a, target: undefined },
    { ...a, call: { ...a.call, state: "conflict" as const } },
    { ...a, call: { ...a.call, result: undefined } },
  ]) {
    assert.equal(compareFields(i, order).status, "missing");
    assert.equal(compareFields(i, order).field, "unknown");
  }
  for (const raw of [
    '{"order":"0012"',
    '{"order":"0012","\\u006frder":"0012"}',
    '{"order":9007199254740993}',
    '{"order":1.0000000000000000000001}',
    "[\n",
    NaN,
    Infinity,
  ]) {
    assert.equal(check(raw).status, "invalid");
    assert.equal(check(raw).field, "unknown");
  }
});
test("22 · extra JSON quoting is reported but cannot implicitly repair a field", () => {
  let raw: string = old;
  for (let count = 1; count <= 8; count++) {
    const result = check(raw);
    assert.equal(result.right?.layers, count);
    assert.equal(result.right?.inner, "object");
    if (count === 1) assert.equal(result.field, "matched");
    else {
      assert.equal(result.status, "encoded");
      assert.equal(result.field, "unknown");
    }
    raw = JSON.stringify(raw);
  }
  assert.equal(check(raw).status, "invalid");
  assert.equal(check({ order: "0012" }).right?.layers, 0);
  assert.equal(check(JSON.stringify("0012")).status, "encoded");
  assert.equal(check({ order: JSON.stringify("0012") }).field, "changed");
});
test("23 · an explicit summary can preserve one field but cannot prove that the whole response was retained", () => {
  const a = input(old);
  assert.equal(
    compareFields({ ...a, target: { raw: { order: "0012" }, summary: true } }, order).status,
    "summary",
  );
  assert.equal(compareFields({ ...a, target: { raw: { order: "0012" }, summary: true } }, order).field, "matched");
  assert.equal(check({ order: "0012" }).status, "changed");
  assert.equal(check({ summary: "..." }).status, "changed");
  assert.equal(check("摘要").status, "changed");
});
test("24 · paths through wrappers and arrays require explicit selection and preserve exact types", () => {
  const a = { list: [{ "a/b": { "~x": "0012" } }, { "a/b": { "~x": null } }] };
  const b = input(JSON.stringify({ data: a }), a);
  const pointers = { from: "/list/0/a~1b/~0x", to: "/data/list/0/a~1b/~0x" };
  assert.equal(compareFields(b).field, "none");
  assert.equal(compareFields(b, pointers).field, "matched");
  assert.equal(compareFields(b, pointers).status, "changed");
  assert.equal(compareFields(b, { ...pointers, type: "number" }).field, "type");
  assert.equal(compareFields(b, { ...pointers, to: "/data/list/1/a~1b/~0x" }).field, "type");
  assert.equal(compareFields(b, { ...pointers, to: "/data/list/00/a~1b/~0x" }).field, "absent");
  assert.equal(compareFields(b, { ...pointers, from: "/list/length" }).field, "unknown");
  assert.equal(compareFields(b, { from: "", to: "/data" }).field, "matched");
  assert.equal(check({ order: null }).field, "type");
  assert.equal(check({ order: 12 }).field, "type");
  assert.equal(check({ order: "12" }).field, "changed");
  assert.equal(check({ order: "" }).field, "changed");
  assert.equal(check({}).field, "absent");
  assert.equal(check({ order: null }, { order: null }).field, "matched");
  assert.equal(check({ order: [] }, { order: [] }).field, "matched");
  assert.equal(check({ order: 0 }, { order: false }).field, "type");
});
test("25 · redaction is scoped to declared omissions. Other data loss remains visible", () => {
  const a = input(old);
  const omitted = (raw: unknown, redacted: string[]) => compareFields({ ...a, target: { raw, redacted } }, order);
  const result = omitted({ memo: null }, ["/order"]);
  assert.equal(result.status, "redacted");
  assert.equal(result.field, "redacted");
  assert.equal(result.removed, 1);
  assert.equal(omitted({ memo: null }, ["/order_id"]).field, "absent");
  assert.equal(omitted({ memo: null }, ["/order_id"]).status, "changed");
  assert.equal(omitted({ memo: "altered" }, ["/order"]).status, "changed");
  assert.equal(omitted({ memo: null, order: null }, ["/order"]).field, "type");
  assert.equal(omitted({}, ["not a pointer"]).status, "invalid");
  assert.equal(omitted({}, ["/order", "/order"]).status, "invalid");
  assert.equal(omitted({}, ["/order"]).status, "changed");
  assert.doesNotMatch(JSON.stringify(result), /0012|memo|order/);
});
test("36 · carry the pointer and type for the selected tool only, excluding private fields and business values", async () => {
  const source = await reviewSource(sourceA);
  const row = { source, call: source.trace.calls[0], rules: exampleRules };
  assert.deepEqual(ruleFields(row), [{ ...order, type: "string" }]);
  assert.deepEqual(ruleFields({ ...row, call: source.trace.calls[1] }), []);
  const expected = {
    steps: [{ name: "lookup" }],
    links: [{ from: 1, to: "final", result: "/order", argument: "/ref" }],
    final: { version: 1, fields: [{ key: "ref", equals: 123, type: "number" }] },
  };
  const inferred = ruleFields({ ...row, rules: JSON.stringify(expected) });
  assert.deepEqual(inferred, [{ ...order, type: "number" }]);
  assert.doesNotMatch(JSON.stringify(inferred), /lookup|0012|0032|123|ref/);
  expected.links[0].result = "/private/access_token";
  assert.deepEqual(ruleFields({ ...row, rules: JSON.stringify(expected) }), []);
  for (const k of [
    "url",
    "/~9",
    "/authorization",
    "/Users/foo",
    "/https:~1~1example.com",
    "/127.0.0.1",
    "/__proto__",
    "/a/password",
    "/c\u200B",
    "/a?b=c",
    "/constructor",
  ]) {
    assert.equal(isFieldMap({ from: k, to: "/order" }), false, k);
    assert.equal(isFieldMap({ from: "/order", to: k }), false, k);
  }
  assert.equal(isFieldMap({ ...order, raw: old }), false);
  assert.equal(isFieldMap({ ...order, type: "unknown" }), false);
  assert.equal(compareFields(input(old), { ...order, from: "/secret" }).field, "invalid");
});
