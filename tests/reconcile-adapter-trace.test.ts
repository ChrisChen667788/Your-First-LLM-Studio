import assert from "node:assert/strict";
import test from "node:test";
import { compatible, parseAdapter } from "@/features/benchmark/reconcile-adapter";
import type { EvidenceRow } from "@/features/benchmark/reconcile-types";

const raw = (v: unknown) => JSON.stringify(v);
const nd = (...rows: unknown[]) => rows.map(raw).join("\n");
const read = (v: unknown) => {
  const out = parseAdapter(typeof v === "string" ? v : raw(v));
  assert.ok(out);
  assert.doesNotMatch(raw(out), /private-|file:|https?:|authorization|callback|arguments|target/);
  return out;
};
const traceId = "a0".repeat(16);
const attributes = (fields: Record<string, string>) =>
  Object.entries(fields).map(([key, stringValue]) => ({ key, value: { stringValue } }));
const tool = {
  "gen_ai.operation.name": "execute_tool",
  "gen_ai.tool.name": "submit",
  "gen_ai.tool.call.id": "007",
};
const span = (n = 1, fields: Record<string, string> = tool) => ({
  spanId: n.toString(16).padStart(16, "0"),
  traceId: traceId.toUpperCase(),
  name: "private-display",
  flags: 1,
  attributes: attributes({
    ...fields,
    "gen_ai.tool.call.arguments": "private-input",
    "gen_ai.tool.call.result_ref": "https://private-host",
    "studio.phase": "dispatch",
  }),
});
const resource = (...spans: unknown[]) => ({
  schemaUrl: "https://opentelemetry.io/schemas/1.39.0",
  resource: {
    attributes: attributes({
      "service.name": "shop",
      "service.instance.id": "instance-1",
      "process.command": "private-command",
    }),
  },
  scopeSpans: [{ scope: { name: "private-instrumentation", version: "v2" }, spans }],
});
const otlp = (...spans: unknown[]) => ({ resourceSpans: [resource(...spans)] });
const proposal: EvidenceRow = {
  line: 1,
  stage: "proposal",
  service: "shop",
  tool: "submit",
  callId: "007",
  requestId: "gateway-001",
};

test("26 · standard OTLP resourceSpans are previews only, never Studio-bound dispatches", () => {
  const obj = { resourceSpans: [resource(span()), resource(span(2, { "gen_ai.operation.name": "chat" }))] };
  const out = read(JSON.stringify(obj, null, 2));
  assert.equal(out.kind, "otlp");
  assert.deepEqual(
    out.rows.map((r) => [r.stage, r.resourceIndex, r.scopeIndex, r.callId, r.traceId]),
    [
      ["trace", 1, 1, "007", traceId],
      ["trace", 2, 1, undefined, traceId],
    ],
  );
  assert.ok(out.rows[0].line < out.rows[1].line);
  const unknown = read({ resourceSpans: [{ ...resource(span()), schemaUrl: "https://private-host/v9" }] });
  assert.ok(unknown.partial && unknown.rows[0].ambiguous);
  assert.equal(compatible(unknown.rows[0], proposal), false);
  for (const broken of [
    { ...span(), traceId: "0".repeat(32) },
    { ...span(), spanId: "short" },
    { ...span(), flags: "1" },
    { ...span(), attributes: [...span().attributes, ...attributes(tool)] },
  ])
    assert.throws(() => read(otlp(broken)), /format/);
});

test("27 · trace matches require exact scoped tool call with no unresolved collisions", () => {
  const row = read(otlp(span())).rows[0];
  assert.ok(compatible(proposal, row) && compatible(row, proposal));
  for (const mismatch of [
    { service: "other" },
    { instance: "instance-2" },
    { service: undefined },
    { tool: "Submit" },
    { tool: undefined },
    { callId: "7" },
    { callId: undefined },
    { traceId: "b".repeat(32) },
    { stage: "reply" as const },
  ])
    assert.equal(compatible(row, { ...proposal, ...mismatch }), false);
  const missing = read(otlp(span(1, { "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": "submit" })))
    .rows[0];
  assert.equal(compatible(proposal, missing), false);
  assert.equal(read(otlp(span(), span())).rows.length, 1);
  for (const copies of [otlp(span(), span(2)), otlp(span(), { ...span(), flags: 0 })]) {
    const conflict = read(copies);
    assert.equal(conflict.rows.length, 2);
    assert.ok(conflict.rows.every((r) => r.ambiguous && !compatible(r, proposal)));
  }
});

test("28–29 · vLLM JSON logging and explicit gateway mapping keep interruption apart from execution", () => {
  const event = {
    service: "shop",
    event: "request.aborted",
    request_id: "chatcmpl-gateway-001",
    gateway_request_id: "gateway-001",
  };
  const out = read(event);
  assert.equal(out.kind, "vllm");
  assert.ok(compatible(out.rows[0], proposal));
  assert.equal(out.rows[0].stage, "interrupted");
  for (const correction of [
    { service: "other" },
    { gateway_request_id: "001" },
    { gateway_request_id: "gateway-00" },
    { request_id: undefined },
  ])
    assert.equal(compatible(read({ ...event, ...correction }).rows[0], proposal), false);
  const logger = { name: "vllm.v1.engine.async_llm", service: "shop" };
  const logs = read(
    nd(
      { ...logger, message: "Added request chatcmpl-gateway-001." },
      { ...logger, message: "Aborted request(s) chatcmpl-gateway-001,another." },
    ),
  );
  assert.deepEqual(
    logs.rows.map((r) => [r.stage, r.requestId]),
    [
      ["request", "chatcmpl-gateway-001"],
      ["interrupted", "chatcmpl-gateway-001"],
      ["interrupted", "another"],
    ],
  );
  assert.ok(logs.rows.every((r) => !compatible(r, proposal)));
  const ai = read(otlp(span(1, { "gen_ai.request.id": "chatcmpl-001", "gateway.request.id": "gateway-001" })))
    .rows[0];
  assert.equal(ai.stage, "request");
  assert.ok(compatible(ai, proposal));
});

test("30 · unsampled, orphan and dropped OTLP sections show gaps while retaining observed positions", () => {
  for (const gap of [
    { flags: 0 },
    { flags: undefined },
    { droppedAttributesCount: 1 },
    { droppedEventsCount: 1 },
    { droppedLinksCount: 1 },
    { parentSpanId: "a".repeat(16) },
    { events: [{ droppedAttributesCount: 1 }] },
  ]) {
    const out = read(otlp({ ...span(), ...gap }));
    assert.equal(out.partial, true);
    assert.equal(out.rows[0].stage, "trace");
    assert.ok(compatible(out.rows[0], proposal));
  }
});

const call = (call_id = "007") => ({
  type: "function_call",
  id: "private-item",
  name: "submit",
  call_id,
  arguments: '{"target":"private-order"}',
});
const grade = {
  pass: true,
  score: 1,
  componentResults: [{ assertion: { type: "tool-call-f1", value: ["private-reference"] }, pass: true }],
};
const result = (output: unknown, repeatIndex = 0) => ({
  testIdx: 0,
  promptIdx: 4,
  repeatIndex,
  traceId,
  evaluationId: "eval-1",
  provider: { id: "private-provider" },
  response: { output },
  gradingResult: grade,
  success: true,
});
const report = (...results: unknown[]) => ({
  evalId: "eval-1",
  results: { version: 3, results },
  config: { providers: ["file:///private-template"] },
});

test("31–32 · Promptfoo single object, array and newline Responses projections preserve shapes and deduplicate views", () => {
  const single = read(report(result(raw(call()))));
  assert.equal(single.kind, "promptfoo");
  const r = single.rows[0];
  assert.deepEqual(
    [r.testIndex, r.providerIndex, r.repeatIndex, r.callId, r.source, r.passed, r.toolPassed],
    [0, 4, 0, "007", "object", true, true],
  );
  for (const output of [
    raw([call()]),
    [call()],
    { tool_calls: [{ type: "function", id: "007", function: { name: "submit", arguments: {} } }] },
  ])
    assert.equal(read(report(result(output))).rows[0].source, "array");
  const equivalent = read(
    report({ ...result(null), response: { output: raw(call()), raw: { output: [call()] } } }),
  );
  assert.equal(equivalent.rows.length, 1);
  assert.deepEqual(equivalent.rows[0].representations, ["object", "array"]);
  const two = read(report(result(nd(call(), call("008")))));
  assert.deepEqual(
    two.rows.map((r) => [r.source, r.callId, r.index]),
    [
      ["jsonl", "007", 1],
      ["jsonl", "008", 2],
    ],
  );
  assert.equal(
    read(
      report(
        result([
          { type: "tool_use", name: "submit", input: {} },
          { type: "tool_use", name: "submit", input: {} },
        ]),
      ),
    ).rows.length,
    2,
  );
  assert.throws(() => read({ results: { version: 40, results: [result(call())] } }), /format/);
});

test("33 · Promptfoo verifies trace and run provenance before relating a call", () => {
  const t = read(otlp(span(1, { ...tool, "evaluation.id": "eval-1" }))).rows[0];
  const row = read(report(result(call()))).rows[0];
  assert.ok(compatible(t, row));
  for (const mismatch of [
    { traceId: undefined, service: "shop" },
    { traceId: "b".repeat(32) },
    { runId: "eval-2" },
  ])
    assert.equal(compatible(t, { ...row, ...mismatch }), false);
  const repeat = read(nd(result(call()), result(call(), 1)));
  assert.deepEqual(
    repeat.rows.map((r) => [r.line, r.repeatIndex]),
    [
      [1, 0],
      [2, 1],
    ],
  );
  assert.ok(repeat.rows.every((r) => r.ambiguous && !compatible(t, r)));
});

test("34–35 · upstream tool grades and a single failed case never assert a business execution", () => {
  const scoreOnly = read(report(result({ name: "submit" }))).rows[0];
  assert.equal(scoreOnly.stage, "unknown");
  assert.equal(scoreOnly.passed, true);
  assert.equal(scoreOnly.toolPassed, true);
  const failed = { ...result(call()), success: false, gradingResult: { ...grade, pass: false } };
  for (const origin of ["live", "cached", "mock"]) {
    const source =
      origin === "mock"
        ? { provider: { id: "echo" } }
        : origin === "cached"
          ? { response: { output: call(), cached: true } }
          : { origin: "live" };
    const row = read({ ...failed, ...source }).rows[0];
    assert.deepEqual([row.stage, row.passed, row.toolPassed, row.origin], ["proposal", false, true, origin]);
    assert.equal(compatible(read(otlp(span())).rows[0], row), origin === "live");
    assert.equal(row.dispatchId, undefined);
  }
});
test("28 · multiple gateway IDs for one service request block that request's mapping only", () => {
  const row = { service: "shop", request_id: "s", event: "added", gateway_request_id: "gateway-001" };
  const conflict = read(
    nd(row, { ...row, event: "aborted", gateway_request_id: "other" }, { ...row, request_id: "s2" }),
  );
  assert.equal(conflict.partial, true);
  assert.deepEqual(
    conflict.rows.map((r) => compatible(r, proposal)),
    [false, false, true],
  );
});

test("35 · failing rows can carry unparseable text without hiding other test results", () => {
  const out = read(
    report(
      { ...result("[unknown]"), traceId: undefined, success: false, gradingResult: null },
      result(call(), 1),
    ),
  );
  assert.deepEqual(
    out.rows.map((r) => [r.stage, r.passed]),
    [
      ["unknown", false],
      ["proposal", true],
    ],
  );
});
