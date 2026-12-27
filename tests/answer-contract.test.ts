import assert from "node:assert/strict";
import test from "node:test";
import {
  contractDownload, contractTasks, countContract, filterContract, replayContract,
} from "@/features/benchmark/answer-contract";
import { inspectEnvelope, inspectJson } from "@/features/benchmark/contract-json";
import { drift } from "@/features/benchmark/contract-drift";
import { fieldContract, readContract, validateAnswer } from "@/features/benchmark/contract-schema";
import { buildUpgradePairs, type UpgradeReportInput } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture, scoreFrozenFixture } from "./fixtures/upgrade-report";

function fixture(n = 1, rounds = 1) {
  const input = upgradeReportFixture(n, false, rounds);
  input.cases.forEach((c, i) => { c.jsonRule = input.log.personalCaseSnapshot![i].jsonRule; });
  input.frozen = { identities: [input.log.results[0].modelIdentity!, input.log.results[1].modelIdentity!], maxTokens: 128 };
  scoreFrozenFixture(input);
  return { input, tasks: load(input) };
}
function load(input: UpgradeReportInput) {
  return contractTasks(buildUpgradePairs(input).map((pair, i) => ({ pair, number: i + 1 })), input);
}
function validate(schema: unknown, value: unknown) {
  const result = readContract(JSON.stringify(schema));
  assert.ok(result.schema, JSON.stringify(result.issue));
  return validateAnswer(result.schema, value);
}
function field(rule: unknown, value: unknown) {
  return validate({ type: "object", properties: { x: rule }, required: ["x"] }, { x: value })?.code;
}

test("30 · only JSON tasks are visible, never blind tasks or answers from another prompt", () => {
  assert.equal(load(upgradeReportFixture(1, true)).length, 0);
  const { input, tasks } = fixture(2);
  assert.equal(tasks.length, 2);
  assert.equal(replayContract(tasks, "strict")[0].outcome, "both");
  input.cases[0].prompt = "another prompt";
  const row = replayContract(load(input), "strict")[0];
  assert.equal(row.baseline.reason, "unverified");
  assert.equal(row.changes, undefined);
  const pair = tasks[1].pair;
  assert.equal(contractTasks([{ number: 1, pair: { ...pair, preference: true } }], input).length, 0);
  assert.equal(contractTasks([{ number: 1, pair: { ...pair, choiceRule: {} as NonNullable<typeof pair.choiceRule> } }], input).length, 0);
});

test("30 · retained denominator, missing, failed, undispatched, preview and clipped outputs", () => {
  const { tasks } = fixture();
  const sample = tasks[0].pair.candidate!;
  for (const [patch, reason] of [
    [{ ok: false, dispatched: true }, "request"], [{ dispatchUnknown: true }, "uncertain"],
    [{ dispatched: false }, "unsent"], [{ outputText: "  " }, "empty"],
    [{ outputText: undefined, outputPreview: "{}" }, "preview"],
    [{ runtimeEvidence: { inputTruncated: true } }, "clipped"],
    [{ finishReason: "max_output_tokens" }, "clipped"], [{ outputTruncated: true }, "clipped"],
    [{ outputTruncated: undefined, outputText: "{}".padEnd(12000) }, "clipped"],
  ] as const) {
    tasks[0].pair.candidate = { ...sample, ...patch };
    const rows = replayContract(tasks, "strict");
    assert.equal(rows[0].candidate.reason, reason);
    assert.equal(rows[0].outcome, "unknown");
    assert.equal(countContract(rows).candidate.checked, 0);
    assert.equal(countContract(rows).planned, 1);
  }
  tasks[0].pair.candidate = undefined;
  assert.equal(replayContract(tasks, "strict")[0].candidate.reason, "absent");
  tasks[0].pair.candidate = sample;
  tasks[0].pair.candidateVerified = false;
  assert.equal(replayContract(tasks, "strict")[0].candidate.reason, "unverified");
});

test("31 · raw token checks catch shadowed keys and values an ordinary parse would lose", () => {
  assert.deepEqual(inspectJson('{"a/b~": [{"x":0,"\\u0078":1}]}').issue, { code: "duplicate", path: "/a~1b~0/0/x" });
  for (const number of ["1e10000", "1e-10000", "9007199254740993"]) {
    assert.equal(inspectJson('{"n":' + number + '}').issue?.code, "number");
  }
  assert.deepEqual(inspectJson('{"number":0.00e23, "order":"9007199254740993"}').value, { number: 0, order: "9007199254740993" });
  assert.equal(inspectJson('{"s":"\\ud800"}').issue?.code, "unicode");
  assert.equal(inspectJson('{"\\udfff":true}').issue?.code, "unicode");
  assert.ok(inspectJson('{"📄":"\\ud83d\\ude00", "note":"\\\"[,],{}:"}').value);
  assert.equal(inspectJson('[{"__proto__":null}]').issue?.code, "reserved");
  assert.equal(inspectJson('{"constructor":1}').issue?.code, "reserved");
  assert.equal(inspectJson("[".repeat(50) + "0" + "]".repeat(50)).issue?.code, "limit");
  assert.equal(inspectJson(JSON.stringify(Array(1100).fill(1))).issue?.code, "limit");
  assert.equal(inspectJson(" ".repeat(12001)).issue?.code, "limit");
});

test("32 · only a single explicit wrapper can be removed", () => {
  const raw = '{"a":"}"}';
  const wrapped = { fence: "```JSON\r\n" + raw + "\r\n```", encoded: JSON.stringify(raw), singleton: "[" + raw + "]" };
  for (const policy of ["fence", "encoded", "singleton"] as const) {
    assert.equal(inspectEnvelope(wrapped[policy], "strict").issue?.code, policy);
    assert.deepEqual(inspectEnvelope(wrapped[policy], policy).value, { a: "}" });
  }
  assert.equal(inspectEnvelope(wrapped.fence + "\n" + wrapped.fence, "fence").issue?.code, "multiple");
  assert.equal(inspectEnvelope(JSON.stringify(wrapped.encoded), "encoded").value, wrapped.encoded);
  assert.equal(inspectEnvelope(wrapped.singleton, "encoded").issue?.code, "singleton");
  for (const a of ["[]", "[{},{}]"]) assert.ok(Array.isArray(inspectEnvelope(a, "singleton").value));
  assert.equal(inspectEnvelope("." + raw, "strict").issue?.code, "prefix");
  assert.equal(inspectEnvelope(raw + " done", "strict").issue?.code, "suffix");
  assert.equal(inspectEnvelope(raw + "\n" + raw, "strict").issue?.code, "multiple");
  assert.equal(inspectEnvelope(raw + raw, "strict").issue?.code, "multiple");
  assert.equal(inspectEnvelope("{", "strict").issue?.code, "syntax");
});

test("33 · nested required keys, optional, null and nullable fields remain distinct", () => {
  const schema = { type: "object", properties: { orders: { type: "array", items: {
    type: "object", properties: { name: { type: ["null", "string"] }, code: { type: "null" } },
    required: ["name"], additionalProperties: false,
  } } } };
  assert.equal(validate(schema, { id: 2, orders: [{ name: null }, { name: "item", code: null }] }), undefined);
  assert.deepEqual(validate(schema, { orders: [{}] }), { code: "missing", path: "/orders/0/name" });
  assert.deepEqual(validate(schema, { orders: [{ name: null }, { name: 2 }] }), { code: "type", path: "/orders/1/name" });
  assert.equal(validate(schema, { orders: [{ name: "x", code: "null" }] })?.code, "type");
  assert.equal(validate(schema, { orders: [{ name: "x", id: 1 }] })?.code, "extra");
  assert.equal(validate(schema, [])?.code, "root");
});

test("34 · constraints use typed values, code points and calendar days", () => {
  assert.equal(field({ type: "integer" }, 1.5), "type");
  assert.equal(field({ type: "integer" }, 1), undefined);
  const amount = { type: "number", minimum: 1, maximum: 2.5 };
  assert.equal(field(amount, 2.5), undefined);
  assert.equal(field(amount, 1), undefined);
  assert.equal(field(amount, 0.5), "range");
  assert.equal(field({ type: "string", enum: ["1"] }, 1), "type");
  assert.equal(field({ type: "string", enum: ["1"] }, "2"), "enum");
  const name = { type: "string", minLength: 1, maxLength: 1 };
  assert.equal(field(name, "📁"), undefined);
  assert.equal(field(name, ""), "length");
  assert.equal(field(name, "📁📁"), "length");
  const date = { type: "string", format: "date" };
  assert.equal(field(date, "2024-02-29"), undefined);
  assert.equal(field(date, "2025-02-29"), "date");
  assert.equal(field(date, "1/2/2024"), "date");
});

test("35 · arrays enforce bounds and semantic uniqueness", () => {
  const list = { type: "array", minItems: 1, maxItems: 2, uniqueItems: true };
  assert.equal(field(list, []), "size");
  assert.equal(field(list, [1, 2, 3]), "size");
  assert.equal(field(list, [{ a: [1], b: null }, { b: null, a: [1] }]), "unique");
  assert.equal(field(list, [{ a: 1 }, { b: 1 }]), undefined);
});

test("35 · invalid and unsupported rules stop replay instead of silently dropping constraints", () => {
  for (const bad of [
    { pattern: "foo" }, { required: ["missing"] }, { $ref: "https://invalid.example" },
    { properties: { x: { type: "string", minLength: 4, maxLength: 3 } } },
    { properties: { x: { type: "integer", minimum: 1.1, maximum: 1.2 } } },
    { properties: { x: { type: "integer", enum: [1, 1] } } },
    { properties: { x: { type: "integer", enum: [1], minimum: 2 } } },
    { properties: { x: { type: "string", format: "email" } } },
    { properties: { x: { type: ["number", "string"] } } },
    { additionalProperties: {} },
  ]) assert.ok(readContract(JSON.stringify({ type: "object", ...bad })).issue);
  assert.equal(readContract('{"type":"object","type":"object"}').issue?.code, "duplicate");
  const example = fieldContract({ version: 1, fields: [
    { key: "amount", type: "number", amount: { expected: 15, tolerance: 1 } },
    { key: "code", type: "string", equals: "PRIVATE" },
  ] });
  assert.doesNotMatch(JSON.stringify(example), /PRIVATE|tolerance|15/);
  assert.equal(validate(example, { amount: 1, code: "", id: 1 }), undefined);
  assert.equal(validate({ ...example, additionalProperties: false }, { amount: 1, code: "", id: 1 })?.code, "extra");
});

test("36 · drift compares decoded shape, keeping only five path examples", () => {
  const left = { "a/b~": { removed: true }, list: [{ a: 1 }], n: 0 };
  const right = { "a/b~": { added: true }, list: [{ a: "1" }, {}], n: null };
  const changes = drift(left, right);
  assert.equal(changes.first[0].path, "/a~1b~0/removed");
  assert.deepEqual(changes.first.map(d => d.kind), ["removed", "added", "resized", "numericText", "nullable"]);
  assert.equal(drift({ a: 1 }, { a: 2 }).total, 0);
  assert.equal(drift({}, { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }).first.length, 5);
  assert.equal(drift({ x: {} }, { x: [] }).first[0].kind, "changed");
});

test("37 · separate planned coverage, raw correctness and wrapper-only gains", () => {
  const { tasks } = fixture(6);
  const [wrong, gain, loss, recovered, stillBad, missing] = tasks;
  wrong.pair.candidate!.passed = false;
  gain.pair.baseline!.outputText = "{}";
  loss.pair.candidate!.outputText = '{"n":"42"}';
  recovered.pair.candidate!.outputText = '```json\n{"n":42}\n```';
  recovered.pair.candidate!.passed = false;
  stillBad.pair.candidate!.outputText = '```json\n{}\n```';
  missing.pair.candidate = undefined;
  const snapshot = JSON.stringify(tasks);
  const rows = replayContract(tasks, "fence");
  const counts = countContract(rows);
  assert.deepEqual([counts.planned, counts.gain, counts.loss, counts.criticalLoss, counts.unverified], [6, 1, 2, 2, 1]);
  assert.deepEqual([counts.candidate.checked, counts.candidate.accepted, counts.candidate.wrong, counts.candidate.recovered], [5, 3, 2, 1]);
  assert.equal(counts.candidate.correct, 1);
  assert.equal(filterContract(rows, "recovered", "all").length, 1);
  assert.equal(filterContract(rows, "wrong", "all").length, 2);
  assert.equal(JSON.stringify(tasks), snapshot);
});

test("38 · compare repeated rounds of one task without borrowing another task or missing round", () => {
  const { tasks } = fixture(3, 2);
  tasks[0].pair.baseline!.outputText = '{}';
  tasks[0].pair.candidate!.outputText = '{"a":2,"b":3}';
  tasks[0].pair.regressionId = "f".repeat(64);
  tasks[2].pair.candidate!.evaluation!.status = "manual-review";
  tasks[3].pair.candidate!.outputText = "{}";
  tasks[3].pair.problems = ["unmatched"];
  tasks[4].pair.baseline = undefined;
  const rows = replayContract(tasks, "strict");
  assert.equal(filterContract(rows, "variable", "all").length, 2);
  assert.equal(filterContract(rows, "neither", "retests").length, 1);
  assert.equal(filterContract(rows, "neither", "other").length, 0);
  assert.equal(filterContract(rows, "unchecked", "all").length, 1);
  assert.equal(filterContract(rows, "loss", "all").length, 0);
  assert.equal(countContract(rows).candidate.reasons.missing, 2);
  assert.equal(countContract(rows).baseline.reasons.missing, 1);
  assert.equal(filterContract(rows, "unknown", "all", "missing").length, 1);
});

test("39 · exported counts cannot contain schema, task, path, ID or raw values", () => {
  const { tasks } = fixture(1);
  tasks[0].pair.baseline!.outputText = '{"private-id":true}';
  const schema = readContract('{"type":"object","required":["private-id"],"properties":{"private-id":{"type":"number"}}}');
  const data = contractDownload(replayContract(tasks, "strict", schema.schema), "strict", true);
  assert.doesNotMatch(data, /private|case-|source-|题目|old|new|item-|outputText|variantKey|properties/);
  assert.equal(JSON.parse(data).counts.baseline.reasons.type, 1);
  assert.equal(JSON.parse(data).kind, "studio.json-contract-counts.v1");
});
