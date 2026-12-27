import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inspectResponse,
  RESPONSE_LIMIT_BYTES,
  type ResponseProblem,
} from "../features/benchmark/response-inspector";

const json = (v: unknown) => JSON.stringify(v);
const chat = (message: object, finish_reason: unknown = "stop", extra: object = {}) => ({
  choices: [{ message, finish_reason }],
  ...extra,
});
const native = (content: string) => ({
  model_instance_id: "private",
  output: [
    { type: "reasoning", content: "hidden" },
    { type: "message", content },
  ],
  stats: { total_output_tokens: 33, reasoning_output_tokens: 22 },
});
const data = (v: unknown) => "data: " + (typeof v === "string" ? v : json(v));
const chunk = (delta: object, finish_reason: unknown = null, id = "private") => ({
  id,
  choices: [{ index: 0, delta, finish_reason }],
});
const stream = (...rows: unknown[]) => rows.map(data).join("\r\n\r\n");
const result = (value: unknown) => {
  const r = inspectResponse(typeof value === "string" ? value : json(value));
  assert.ok(r.ok, JSON.stringify(r));
  return r;
};
const rejects = (v: unknown, problem: ResponseProblem) =>
  assert.deepEqual(inspectResponse(typeof v === "string" ? v : json(v)), { ok: false, problem });

test("4.1.1 chat final answer can contain typed blocks; output carries no raw strings", () => {
  const r = result(
    chat(
      { role: "assistant", content: [{ type: "text", text: "private-text" }], reasoning_content: "secret" },
      "stop",
      { model: "secret-model", id: "secret-id" },
    ),
  );
  assert.deepEqual(r, {
    ok: true,
    kind: "chat",
    body: "text",
    finish: "stop",
    delivered: true,
    hasText: true,
    hasThinking: true,
    usage: "missing",
    outputTokens: null,
    reasoningTokens: null,
  });
  assert.doesNotMatch(json(r), /secret|private/);
  rejects(chat({ role: "user", content: "echo" }), "unsupported");
});
test("4.1.2 Ollama final message and generate responses keep native counters", () => {
  const r = result({ done: true, done_reason: "stop", message: { content: "ok" }, eval_count: 9 });
  assert.deepEqual([r.kind, r.delivered, r.outputTokens, r.reasoningTokens], ["ollama", true, 9, null]);
  assert.equal(result({ done: true, done_reason: "length", response: "summary" }).finish, "length");
  assert.equal(result({ done: true, done_reason: "stop", thinking: "private", response: "" }).body, "thinking");
  rejects({ done: false, message: { content: "ok" } }, "incomplete");
});
test("4.1.3 native LM Studio identifies separate output items, never assumes missing finish reasons", () => {
  const r = result(native("body"));
  assert.deepEqual(
    [r.kind, r.hasThinking, r.finish, r.delivered, r.outputTokens, r.reasoningTokens],
    ["lmstudio", true, "missing", false, 33, 22],
  );
  assert.equal(result(native(" ")).body, "thinking");
  rejects({ output: [{ type: "message", content: "text" }] }, "unsupported");
});
test("4.1.4 ambiguous candidates are not resolved by array order", () => {
  rejects({ choices: [{}, {}] }, "ambiguous");
  rejects({ choices: [{ index: 1, message: { content: "first" } }] }, "ambiguous");
  rejects({ ...native("ok"), ...chat({ content: "ok" }) }, "mixed");
});
test("4.1.5 explicit provider errors take precedence over an apparent answer", () => {
  rejects({ ...chat({ content: "text" }), error: { message: "private" } }, "upstream");
  rejects(
    stream(
      { type: "chat.start" },
      { type: "error", message: "private" },
      { type: "chat.end", result: native("incomplete") },
    ),
    "upstream",
  );
  rejects({ done: true, error: "failed" }, "upstream");
  rejects("event: error\n" + stream(chunk({ content: "visible" }, "stop"), "[DONE]"), "upstream");
});
test("4.2.1 SSE framing includes comments, multiline data and native aggregate events", () => {
  const wire =
    ': ping\n\nevent: chunk\ndata: {"choices":[\ndata: {"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]';
  assert.equal(result(wire).delivered, true);
  const lm = result(
    stream(
      { type: "chat.start" },
      { type: "message.delta", content: "in progress" },
      { type: "chat.end", result: native("done") },
    ),
  );
  assert.deepEqual([lm.kind, lm.hasText, lm.outputTokens], ["sse", true, 33]);
});
test("4.2.2 Ollama NDJSON includes a terminal row without a new message", () => {
  const r = result(
    [
      { model: "a", done: false, message: { thinking: "private" } },
      { done: false, message: { content: "yes" } },
      { done: true, done_reason: "stop", eval_count: 22 },
    ]
      .map(json)
      .join("\n"),
  );
  assert.deepEqual([r.kind, r.hasThinking, r.delivered, r.outputTokens], ["ndjson", true, true, 22]);
});
test("4.2.3 streams cannot be stitched across response identities or protocols", () => {
  rejects(stream(chunk({}), chunk({ content: "a" }, "stop", "different"), "[DONE]"), "mixed");
  rejects(
    [
      { model: "a", done: false, message: { content: "yes" } },
      { model: "b", done: true },
    ]
      .map(json)
      .join("\n"),
    "mixed",
  );
  rejects(stream(chunk({}), { type: "chat.start" }), "mixed");
  rejects(
    [json({ done: false, response: "a" }), json({ done: true, message: { content: "b" } })].join("\n"),
    "mixed",
  );
  rejects(stream(chunk({}, "stop"), { choices: [], usage: {}, message: {} }, "[DONE]"), "mixed");
});
test("4.2.4 missing end, post-finish answers and appended responses remain unverified", () => {
  rejects(stream(chunk({ content: "partial" }, "stop")), "incomplete");
  rejects(stream(chunk({ content: "partial" }, "stop"), chunk({ content: "appended" }), "[DONE]"), "mixed");
  rejects(stream(chunk({}, "stop"), "[DONE]", chunk({})), "mixed");
  rejects([json({ message: { content: "valid" }, done: true }), json({ done: true })].join("\n"), "mixed");
});
test("4.2.5 one final usage-only frame is accepted after finish and before DONE", () => {
  const end = chunk({ content: "text" }, "stop");
  const stats = { choices: [], usage: { completion_tokens: 8, completion_tokens_details: { reasoning_tokens: 4 } } };
  assert.equal(result(stream(end, stats, "[DONE]")).reasoningTokens, 4);
  rejects(stream(end, stats, stats, "[DONE]"), "mixed");
  rejects(stream(end, "[DONE]", stats), "mixed");
  rejects(stream(chunk({}), stats, "[DONE]"), "mixed");
});
test("4.3.1 independent thinking fields do not count as a final answer", () => {
  for (const key of ["thinking", "reasoning", "reasoning_content"]) {
    const r = result(chat({ content: "\n", [key]: "secret" }));
    assert.deepEqual([r.body, r.hasThinking, r.hasText, r.delivered], ["thinking", true, false, false]);
  }
});
test("4.3.2 whitespace and missing content cannot prove delivery", () => {
  for (const content of [" ", "\t\r\n", null, undefined, []]) {
    const r = result(chat({ content }));
    assert.deepEqual([r.body, r.delivered], ["empty", false]);
  }
});
test("4.3.3 a refusal with visible text is not a normal task answer", () => {
  assert.equal(result(chat({ content: "no", refusal: "refused" })).body, "refusal");
  assert.equal(result(chat({ content: [{ type: "refusal", refusal: "no" }] })).delivered, false);
});
test("4.3.4 tool handoff is distinct from an executed tool or delivered answer", () => {
  const r = result(chat({ content: "ok", tool_calls: [{ arguments: "private" }] }));
  assert.deepEqual([r.hasText, r.body, r.delivered], [true, "tool", false]);
  assert.equal(result(chat({}, "tool_calls")).body, "tool");
  assert.equal(
    result({ model_instance_id: "x", output: [{ type: "invalid_tool_call", arguments: "private" }] }).body,
    "tool",
  );
});
test("4.3.5 literal markup and count-like keys in the requested JSON stay ordinary text", () => {
  const r = result(chat({ content: json({ answer: "<think>example</think>", completion_tokens: -1 }) }));
  assert.deepEqual([r.body, r.hasThinking, r.usage], ["text", false, "missing"]);
});
test("4.4.1 a length stop can have usable-looking text but no complete delivery", () => {
  for (const finish of ["length", "max_tokens", "max_output_tokens"]) {
    const r = result(chat({ content: "ok" }, finish));
    assert.deepEqual([r.finish, r.hasText, r.delivered], ["length", true, false]);
  }
});
test("4.4.2 explicit filtering survives separately from refusal handling", () => {
  const r = result(chat({ content: "filtered" }, "content_filter"));
  assert.deepEqual([r.body, r.finish, r.delivered], ["text", "filter", false]);
});
test("4.4.3 missing or unknown stops never become normal completion", () => {
  for (const item of [
    chat({ content: "partial" }, null),
    { done: true, message: { content: "partial" } },
    chat({ content: "maybe" }, "proprietary"),
  ]) {
    assert.equal(result(item).delivered, false);
  }
});
test("4.4.4 invalid, out-of-range or inconsistent usage leaves delivery intact", () => {
  const input = chat({ content: "ok" }, "stop", { usage: { completion_tokens: 1 } });
  for (const n of ["null", "1e-400", "1.9", "-1", "9007199254740993", '"20"']) {
    const r = result(json(input).replace('"completion_tokens":1', '"completion_tokens":' + n));
    assert.deepEqual([r.delivered, r.usage, r.outputTokens], [true, "invalid", null]);
  }
  assert.equal(
    result({ ...native("x"), stats: { total_output_tokens: 5, reasoning_output_tokens: 6 } }).usage,
    "invalid",
  );
});
test("4.4.5 explicit zero usage is retained without guessing reasoning from totals", () => {
  const r = result(
    chat({}, "stop", { usage: { completion_tokens: 0, completion_tokens_details: { reasoning_tokens: 0 } } }),
  );
  assert.deepEqual([r.usage, r.outputTokens, r.reasoningTokens, r.hasThinking], ["reported", 0, 0, false]);
  const extra = result(chat({ content: "answer" }, "stop", { usage: { completion_tokens: 22 } }));
  assert.deepEqual([extra.reasoningTokens, extra.hasThinking], [null, false]);
});
test("response limits reject nested duplicate keys, excessive depth and UTF-8 byte size", () => {
  rejects('{"choices":[{"message":{"content":"a","\\u0063ontent":"b"}}]}', "duplicate");
  rejects({ ...chat({ content: "ok" }), extra: JSON.parse("[".repeat(40) + "0" + "]".repeat(40)) }, "large");
  rejects("汉".repeat(Math.ceil(RESPONSE_LIMIT_BYTES / 3)), "large");
  rejects(Array.from({ length: 1025 }, () => data(chunk({}))).join("\n\n"), "large");
  rejects("{", "invalid");
});
