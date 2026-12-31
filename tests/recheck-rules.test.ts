import test from "node:test";
import assert from "node:assert/strict";
import {
  exampleRules,
  firstDifference,
  gradePair,
  reviewRules,
  scrubRules,
  validRules,
} from "@/features/benchmark/recheck-rules";
import { importedToolChecks } from "@/features/benchmark/recheck-rules-assertions";
import { parseRecheck } from "@/features/benchmark/recheck-trace";
import type { RecheckCall, ReviewSource } from "@/features/benchmark/recheck-types";

const call = (name: string, args: Record<string, unknown> = {}, more: Partial<RecheckCall> = {}): RecheckCall => ({
  name,
  args,
  message: 1,
  line: 1,
  state: "missing",
  ...more,
});
const src = (calls: RecheckCall[], final?: string): ReviewSource => ({
  trace: { kind: "messages", line: 1, calls, text: !!final, final },
  digest: "x",
  raw: "",
});
const run = (calls: RecheckCall[], rules: unknown, final?: string) =>
  reviewRules({ A: src(calls, final) }, JSON.stringify(rules)).A!;
const lookup = call("lookup", { sku: "0032" }, { state: "returned", result: { order: "0012" }, resultMessage: 2 });
const reserve = call(
  "reserve",
  { order: "0012" },
  { message: 3, state: "returned", result: { ok: true }, resultMessage: 4 },
);
const good = '{"order":"0012"}';
const example = JSON.parse(exampleRules);
test("21 required counts, optional steps and extras remain independent", () => {
  const rules = {
    steps: [
      { name: "a", count: 2 },
      { name: "b", optional: true },
    ],
  };
  assert.equal(run([call("a"), call("a")], rules).grade.verdict, "pass");
  assert.equal(run([call("a"), call("a"), call("b", { x: 5 })], rules).grade.verdict, "fail");
  assert.deepEqual(run([call("a")], rules).grade.paths, ["/steps/1/count"]);
  assert.deepEqual(run([call("a"), call("a"), call("a")], rules).grade.paths, ["/extra/3"]);
  assert.equal(run([], { steps: [] }).grade.verdict, "pass");
  assert.equal(run([call("x")], { steps: [] }).grade.verdict, "fail");
});
test("22 only same-group calls commute; repeated names can have different parameters", () => {
  const steps = [
    { name: "a", group: "g", arguments: { v: 1 } },
    { name: "a", group: "g", arguments: { v: 2 } },
    { name: "b", group: "g" },
    { name: "c" },
  ];
  const input = [call("b"), call("a", { v: 2 }), call("a", { v: 1 }), call("c")];
  assert.equal(run(input, { steps }).grade.verdict, "pass");
  assert.equal(run([input[3], ...input.slice(0, 3)], { steps }).findings[0].reason, "order");
  assert.equal(run(input, { steps: steps.map((s) => ({ ...s, group: undefined })) }).grade.verdict, "fail");
  assert.equal(
    validRules(JSON.stringify({ steps: [{ name: "x", group: "a" }, { name: "y" }, { name: "z", group: "a" }] })),
    false,
  );
});
test("23 forbidden calls always block even if every expected step passed", () => {
  const r = run([lookup, reserve, call("cancel")], example, good);
  assert.equal(r.grade.critical, true);
  assert.deepEqual(r.grade.paths, ["/forbidden/3"]);
  assert.equal(r.stages.final, "pass");
});
test("24 nested pointers preserve index, escaped characters and the type of an identifier", () => {
  const args = (v: unknown) => ({ orders: [{ "a/b~": v }] });
  const rules = { steps: [{ name: "a", arguments: args("0012") }] };
  const x = run([call("a", args(12))], rules);
  assert.equal(x.findings[0].reason, "type");
  assert.equal(x.findings[0].path, "/steps/1/arguments/orders/0/a~1b~0");
  assert.equal(run([call("a", args("12"))], rules).findings[0].reason, "value");
  assert.doesNotMatch(JSON.stringify(x), /0012/);
});
test("25 absent, null, empty string and object are distinct; invalid rules cannot grade", () => {
  const expected = { sku: null };
  const steps = [{ name: "x", arguments: expected }];
  for (const v of [{ sku: "" }, { sku: {} }, {}])
    assert.equal(run([call("x", v)], { steps }).grade.verdict, "fail");
  assert.equal(run([call("x", expected)], { steps }).grade.verdict, "pass");
  for (const text of [
    "",
    '{"steps":[],"steps":[]}',
    '{"steps":[],"script":1}',
    '{"steps":[{"name":"a","extra":true}]}',
    '{"steps":[{"name":"b","count":33}]}',
    '{"steps":[{"name":"b"}],"forbid":["b"]}',
    '{"steps":[],"links":[{"from":1,"to":"final","result":"","argument":""}]}',
  ]) {
    assert.equal(validRules(text), false);
    assert.deepEqual(gradePair({ A: src([]) }, text), {});
  }
});
test("26 returned values must exist before downstream use and must belong to the same session", () => {
  const rules = {
    steps: [
      { name: "lookup", exact: false },
      { name: "reserve", exact: false },
    ],
    links: example.links,
  };
  assert.equal(run([lookup, reserve], rules).grade.verdict, "pass");
  assert.equal(run([{ ...lookup, result: { order: "12" } }, reserve], rules).grade.verdict, "fail");
  for (const event of [
    { state: "missing" as const },
    { result: {} },
    { resultMessage: undefined },
    { session: "foreign" },
  ]) {
    assert.equal(run([{ ...lookup, ...event }, reserve], rules).grade.verdict, "unknown");
  }
  assert.equal(run([{ ...lookup, resultMessage: 3 }, reserve], rules).findings[0].reason, "timing");
  assert.equal(run([{ ...lookup, state: "failed" }, reserve], rules).grade.verdict, "fail");
  assert.equal(
    run([lookup, reserve], { ...rules, links: [{ ...example.links[0], result: "/constructor" }] }).grade.verdict,
    "unknown",
  );
});
test("26 ambiguous parallel links stay unverified in either call order without blocking unrelated checks", () => {
  const parallel = { name: "lookup", exact: false, group: "parallel" };
  const steps = [parallel, parallel];
  const links = [{ ...example.links[0], to: "final" }];
  const other = { ...lookup, args: { sku: "0005" }, result: { order: "0003" } };
  for (const calls of [[lookup, other], [other, lookup]]) {
    assert.equal(run(calls, { steps }).grade.verdict, "pass");
    const result = run(calls, { steps, links }, good);
    assert.equal(result.grade.verdict, "unknown");
    assert.equal(result.stages.call, "pass");
    assert.equal(result.findings[0].reason, "unverified");
    // A specific second slot leaves only one possible owner for the first.
    const unique = [parallel, { ...parallel, arguments: other.args }];
    assert.equal(run(calls, { steps: unique, links }, good).grade.verdict, "pass");
    assert.equal(run(calls, { steps: unique, links }, '{"order":"0003"}').grade.verdict, "fail");
  }
  const fixed = { ...lookup, args: { sku: "fixed" } };
  const mixed = [{ ...parallel, arguments: fixed.args }, ...steps];
  assert.equal(run([lookup, other, fixed], { steps: mixed, links }, good).grade.verdict, "pass");
});
test("26 a link into an ambiguous parallel target cannot depend on the first observed argument", () => {
  const target = { name: "reserve", exact: false, group: "parallel" };
  const rules = { steps: [example.steps[0], target, target], links: example.links };
  const other = { ...reserve, args: { order: "1234" } };
  for (const calls of [[lookup, reserve, other], [lookup, other, reserve]]) {
    const result = run(calls, rules);
    assert.equal(result.grade.verdict, "unknown");
    assert.equal(result.findings[0].path, "/links/1");
  }
});
test("27 final answer, result mapping and proposal have independent checks", () => {
  const rules = { ...example, links: [{ ...example.links[0], to: "final" }] };
  assert.deepEqual(run([lookup, reserve], rules, good).stages, { call: "pass", link: "pass", final: "pass" });
  assert.deepEqual(run([lookup, reserve], rules, '{"order":12}').stages, {
    call: "pass",
    link: "fail",
    final: "fail",
  });
  assert.deepEqual(run([lookup, reserve], rules).stages, { call: "pass", link: "unknown", final: "unknown" });
  assert.equal(run([lookup, reserve], rules, '{"order":"0012","order":"0012"}').grade.verdict, "fail");
});
test("28 only matching tasks can expose the first divergent verdict and keep later errors", () => {
  const a = src([lookup, reserve], good);
  const b = src(
    [
      { ...lookup, args: { sku: 32 } },
      { ...reserve, args: { order: "12" } },
    ],
    '{"order":12}',
  );
  const reports = reviewRules({ A: a, B: b }, exampleRules);
  assert.equal(firstDifference(reports, false), undefined);
  assert.equal(firstDifference(reports, true)?.step, 1);
  assert.ok(reports.B!.findings.length > 2);
  b.trace.problem = "incomplete";
  const blocked = reviewRules({ A: a, B: b }, exampleRules);
  assert.equal(firstDifference(blocked, true), undefined);
  assert.equal(blocked.B?.grade.verdict, "unknown");
});
test("29 tool assertions keep only explicit evidence; aggregate scores and scripts never qualify", () => {
  const checks = [
    { assertion: { type: "is-valid-openai-tools-call", value: "private" }, pass: true },
    { assertion: { type: "tool-call-f1" }, pass: false },
    { assertion: { type: "trajectory:tool-args-match" } },
    { assertion: { type: "javascript", value: "throw Error()" }, pass: true },
  ];
  const data = {
    results: {
      version: 3,
      results: [
        { testIdx: 0, promptIdx: 0, gradingResult: { componentResults: checks } },
        { testIdx: 1, promptIdx: 1, score: 1, success: true },
      ],
    },
  };
  assert.deepEqual(importedToolChecks(JSON.stringify(data)), {
    schema: 1,
    set: 1,
    use: 0,
    args: 1,
    unknown: 1,
    pass: 1,
    fail: 1,
    unscoped: 1,
  });
  assert.throws(() => importedToolChecks(JSON.stringify({ results: { ...data.results, version: 2 } })));
});
test("30 trial rescoring reuses the exact transcript and can return to its previous verdict", () => {
  const messages = [
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "a", function: { name: "lookup", arguments: lookup.args } }],
    },
    { role: "tool", tool_call_id: "a", content: JSON.stringify(lookup.result) },
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "b", function: { name: "reserve", arguments: reserve.args } }],
    },
    { role: "tool", tool_call_id: "b", content: "OK" },
    { role: "assistant", content: good },
  ];
  const raw = JSON.stringify({ messages });
  const A = { raw, digest: "d", trace: parseRecheck(raw) };
  const snapshot = JSON.stringify(A);
  assert.equal(gradePair({ A }, exampleRules).A?.verdict, "pass");
  assert.equal(gradePair({ A }, exampleRules.replace("0032", "32")).A?.verdict, "fail");
  assert.equal(gradePair({ A }, exampleRules).A?.verdict, "pass");
  assert.equal(JSON.stringify(A), snapshot);
});
test("36 draft template excludes all user text and cannot silently become a weaker active rule", () => {
  const draft = scrubRules(exampleRules);
  assert.doesNotMatch(draft, /lookup|reserve|cancel|order|sku|0032|0012/);
  assert.equal(validRules(draft), false);
  assert.equal(JSON.parse(draft).steps.length, 2);
});
