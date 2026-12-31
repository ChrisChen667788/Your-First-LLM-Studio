import assert from "node:assert/strict";
import test from "node:test";
import { parseAdapter } from "@/features/benchmark/reconcile-adapter";

const raw = (v: unknown) => JSON.stringify(v);
const nd = (...rows: unknown[]) => rows.map(raw).join("\r\n");
const sse = (...rows: { type: string }[]) =>
  rows.map((r) => "event: " + r.type + "\r\ndata: " + raw(r) + "\r\n\r\n").join("");
const read = (text: string) => {
  const out = parseAdapter(text);
  assert.ok(out);
  assert.doesNotMatch(raw(out), /private-|https?:|file:|authorization|callback|arguments|prompt|content/);
  return out;
};
const call = (id?: string) => ({
  id,
  type: "function",
  function: { name: "submit", arguments: { target: "private-account", operationId: "private-id" } },
});
const ask = (id?: string) => ({ role: "assistant", content: "private-thought", tool_calls: [call(id)] });
const reply = (id?: string) => ({ role: "tool", tool_call_id: id, content: "private-result" });

test("01–03 · same arguments and IDs remain separate selectable positions without implying delivery", () => {
  const source = {
    service: "shop",
    requestId: "007",
    operationId: "0001",
    messages: [ask("01"), ask("01"), ask("02")],
  };
  const pretty = "\uFEFF\n" + JSON.stringify(source, null, 2);
  const out = read(pretty);
  assert.equal(out.kind, "chat");
  assert.deepEqual(
    out.rows.map((r) => [r.stage, r.service, r.requestId, r.operationId, r.callId]),
    ["01", "01", "02"].map((id) => ["proposal", "shop", "007", "0001", id]),
  );
  assert.equal(new Set(out.rows.map((r) => r.line)).size, 3);
  for (const row of out.rows) assert.match(pretty.split("\n")[row.line - 1], /\{/);
  assert.deepEqual(
    read(raw(source)).rows.map((r) => [r.line, r.index]),
    [
      [1, 1],
      [1, 2],
      [1, 3],
    ],
  );
  assert.deepEqual(
    read(nd(ask("01"), ask("01"), reply("01"))).rows.map((r) => [r.line, r.stage, r.callId]),
    [
      [1, "proposal", "01"],
      [2, "proposal", "01"],
      [3, "reply", "01"],
    ],
  );
});

test("02 · only structured calls qualify, Responses call_id is separate from its item id", () => {
  const c = { type: "function_call", id: "private-item", name: "submit", call_id: "02", arguments: "{}" };
  const r = { type: "function_call_output", call_id: "02", output: "private-result" };
  assert.deepEqual(
    read(raw({ input: [c, r] })).rows.map((v) => [v.stage, v.callId]),
    [
      ["proposal", "02"],
      ["reply", "02"],
    ],
  );
  assert.equal(read(raw({ choices: [{ message: ask("02") }] })).rows[0].callId, "02");
  assert.equal(read(raw([{ role: "assistant", content: raw(c) }])).rows[0].stage, "unknown");
  assert.equal(read(raw({ messages: [{ role: "user", content: raw(ask("01")) }] })).rows[0].stage, "request");
  assert.equal(read(raw({ messages: [ask("01")] })).rows[0].operationId, undefined);
  assert.equal(parseAdapter("id,amount\n1,99"), null);
  assert.equal(parseAdapter(raw([{ operationId: "op", recordId: "02" }])), null);
  assert.equal(parseAdapter(raw({ event: "dispatch", callId: "1" })), null);
});

const start = { type: "chat.start", model_instance_id: "private-instance", request_id: "req" };
const begin = { type: "tool_call.start", tool: "submit" };
const args = { ...begin, type: "tool_call.arguments", arguments: { target: "private-account" } };
const success = {
  ...args,
  type: "tool_call.success",
  output: "private-result",
  tool_call_id: "07",
  provider_info: { type: "ephemeral_mcp", server_label: "private-label" },
};
const end = {
  type: "chat.end",
  result: { model_instance_id: start.model_instance_id, output: [{ ...success, type: "tool_call" }] },
};

test("21 · LM Studio recognizes native SSE positions without double counting the final snapshot", () => {
  const out = read(sse(start, begin, args, success, end));
  assert.equal(out.kind, "lmstudio");
  assert.equal(out.partial, false);
  assert.deepEqual(
    out.rows.map((r) => [r.stage, r.line, r.callId, r.requestId]),
    [
      ["proposal", 4, undefined, "req"],
      ["reply", 10, "07", "req"],
    ],
  );
  assert.deepEqual(
    read(raw(end.result)).rows.map((r) => r.stage),
    ["proposal", "reply"],
  );
  assert.deepEqual(
    read(raw(success)).rows.map((r) => r.stage),
    ["reply"],
  );
  assert.throws(() => read(nd(start, begin, args, { ...success, arguments: { other: 1 } }, end)), /format/);
});

test("22 · model and server copies expose only log source and gaps, even on final truncation", () => {
  const source = nd(
    { timestamp: 50, data: { type: "llm.prediction.input", input: "private-request" } },
    { timestamp: 49, data: { type: "llm.prediction.output", output: raw(success) } },
    { timestamp: 50, data: { type: "server.log", content: "Client disconnected. Stopping generation..." } },
  );
  const out = read(source + '\n{"timestamp":5,"data":');
  assert.ok(out.partial);
  assert.deepEqual(
    out.rows.map((r) => [r.source, r.stage, r.requestId]),
    [
      ["model", "unknown", undefined],
      ["model", "unknown", undefined],
      ["server", "interrupted", undefined],
    ],
  );
  assert.throws(() => read(source + '\n{"timestamp":1,"timestamp":2}'), /format/);
  assert.throws(() => read(source + "\nnot a log"), /format/);
});

test("23–24 · Ollama message history ignores file times, shell siblings, references and missing IDs", () => {
  const body = {
    model: "private-name",
    options: { num_ctx: 100 },
    request_id: "later",
    created_at: "2999-01-01",
    messages: [
      { role: "user", content: "file:///private-request.sh" },
      ask(),
      ask(),
      { ...reply(), tool_name: "submit" },
      { ...ask("01"), request_id: "earlier" },
      { ...reply("01"), tool_name: "submit", request_id: "earlier" },
    ],
  };
  const out = read(raw(body));
  assert.equal(out.kind, "ollama");
  assert.deepEqual(
    out.rows.map((r) => [r.stage, r.callId, r.requestId]),
    [
      ["proposal", undefined, undefined],
      ["proposal", undefined, undefined],
      ["reply", undefined, undefined],
      ["proposal", "01", "earlier"],
      ["reply", "01", "earlier"],
    ],
  );
  for (const text of [
    "#!/bin/sh\ncurl @body.json",
    "curl --data @body.json",
    raw({ ...body, command: "curl" }),
    raw({ ...body, $ref: "file:///x" }),
  ])
    assert.throws(() => read(text), /format/);
});

test("25 · a missing final event retains previous proposals and tool replies as partial evidence", () => {
  for (const input of [nd(start, begin, args, success), sse(start, begin, args, success)]) {
    const out = read(input);
    assert.ok(out.partial);
    assert.deepEqual(
      out.rows.map((r) => r.stage),
      ["proposal", "reply"],
    );
  }
  const failed = read(
    nd(start, begin, {
      type: "tool_call.failure",
      reason: "private-error",
      metadata: { type: "invalid_name", tool_name: "submit" },
    }),
  );
  assert.deepEqual(
    failed.rows.map((r) => r.stage),
    ["proposal", "interrupted"],
  );
  const ollama = read(raw({ message: ask("01"), done: false }));
  assert.ok(ollama.partial);
  assert.equal(ollama.rows[0].stage, "proposal");
  assert.equal(
    read(raw({ model: "m", options: {}, messages: [{ role: "user", content: "private-text" }] })).rows[0].stage,
    "request",
  );
});

test("46 · invalid shapes and resource limits fail closed without echoing input", () => {
  for (const text of [
    '{"role":"assistant","ro\\u006ce":"tool","content":"private-value"}',
    nd(ask("01"), { event: "dispatch" }),
    raw({ ...ask("01"), role: "user" }),
    raw({ requestId: "01", messages: [{ ...ask("01"), request_id: "1" }] }),
    raw({ ...ask("01"), tool_calls: [call("https://private-host")] }),
    raw({ messages: [{ ...ask("01"), tool_calls: [{ ...call(), id: 123 }] }] }),
    raw({ role: "assistant", content: "界".repeat(90000) }),
    raw(ask("01")) + "\n".repeat(8200),
    nd(...Array(2049).fill(ask("01"))),
    " ".repeat(2 * 1024 * 1024 + 1),
    raw(ask("01")) + '\n{"role":',
  ])
    assert.throws(
      () => parseAdapter(text),
      (e) => e instanceof Error && e.message === "format",
    );
});
test("22/25 · preserve complete LM Studio frames before a torn last event but reject duplicate keys", () => {
  const source = sse(start, begin, args, success);
  for (const tail of [
    "event: chat.end",
    'event: chat.end\r\ndata: {"type":"chat.end","result":',
    'data: {"type":"chat.end"',
  ]) {
    const out = read(source + tail);
    assert.ok(out.partial);
    assert.deepEqual(
      out.rows.map((r) => r.stage),
      ["proposal", "reply"],
    );
  }
  assert.throws(
    () => read(source + 'event: chat.end\r\ndata: {"type":"chat.end","type":"chat.end"}'),
    /format/,
  );
});
