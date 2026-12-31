import test from "node:test";
import assert from "node:assert/strict";
import { lmStream } from "@/features/benchmark/portable-stream-lm";
import type { StreamFrame } from "@/features/benchmark/portable-stream-types";

// Local protocol fixtures. No server, tool execution or model is involved.
type Row = Record<string, unknown>;
const model_instance_id = "fixture/a:2";
const start = { type: "chat.start", model_instance_id };
const message = (content: string) => ({ type: "message", content });
const end = (output: Row[], extra: Row = {}) => ({ type: "chat.end", result: { model_instance_id, output, ...extra } });
const answer = (value: string) => end([message(value)]);
const body = (...parts: string[]) => [
  { type: "message.start" },
  ...parts.map((content) => ({ type: "message.delta", content })),
  { type: "message.end" },
];
const frames = (...rows: Row[]): StreamFrame[] =>
  rows.map((data, i) => ({ event: String(data.type), line: 1 + i * 3, data }));
const check = (...rows: Row[]) => lmStream(frames(...rows));

test("06 native chat requires a stable instance across load, generation and completion", () => {
  const loading = { type: "model_load.start", model_instance_id };
  const loaded = { type: "model_load.end", model_instance_id, load_time_seconds: 1 };
  const done = check(
    start,
    loading,
    { type: "model_load.progress", progress: 0.25, model_instance_id },
    loaded,
    { type: "prompt_processing.start" },
    { type: "prompt_processing.progress", progress: 1 },
    { type: "prompt_processing.end" },
    ...body("X"),
    answer("X"),
  );
  assert.equal(done.status, "complete");
  assert.equal(done.model, model_instance_id);
  for (const first of [{ type: "chat.start" }, { ...start, model_instance_id: " " }, loading]) {
    assert.equal(check(first, ...body("X"), answer("X")).status, "conflict");
  }
  assert.equal(check(start, { ...loading, model_instance_id: "other" }).issueLine, 4);
  assert.equal(check(start, end([], { model_instance_id: "other" })).status, "conflict");
});

test("07 orphan, nested and unfinished message blocks fail at the original line", () => {
  assert.equal(check(start, { type: "message.end" }).issueLine, 4);
  assert.equal(check(start, body("X")[1]).issueLine, 4);
  assert.equal(check(start, ...body("X").slice(0, 2), { type: "reasoning.start" }).issueLine, 10);
  const open = check(start, ...body("X").slice(0, 2), answer("X"));
  assert.deepEqual([open.text, open.status, open.issueLine], ["X", "interrupted", 10]);
});

test("08 native fragments preserve whitespace, code points and original message order", () => {
  const parts = [" ", "你", "好\n", "🌲"];
  const text = parts.join("");
  const done = check(start, ...body(...parts), ...body("tail"), end([message(text), message("tail")]));
  assert.deepEqual([done.status, done.text, done.chunks], ["complete", text + "tail", 5]);
  assert.equal(check(start, ...body(" "), answer(" ")).status, "empty");
  assert.equal(check(start, ...body("hi"), end([message("h"), message("i")])).status, "conflict");
});

test("09 reasoning is counted separately and never echoed", () => {
  const hidden = [
    { type: "reasoning.start" },
    { type: "reasoning.delta", content: "secret" },
    { type: "reasoning.end" },
  ];
  const reasoning = { type: "reasoning", content: "secret" };
  const r = check(start, ...hidden, ...body("X"), end([reasoning, message("X")]));
  assert.deepEqual([r.status, r.chunks, r.reasoning, r.text], ["complete", 1, 1, "X"]);
  assert.ok(!JSON.stringify(r).includes("secret"));
  assert.equal(check(start, ...hidden, end([reasoning])).status, "reasoning");
});

test("10 tool arguments and output never count as model text, failed calls cannot pass", () => {
  const tool = "lookup",
    args = { secret: 1234 },
    output = "private";
  const events = [
    { type: "tool_call.start", tool },
    { type: "tool_call.arguments", tool, arguments: args },
    { type: "tool_call.success", tool, arguments: args, output },
  ];
  const result = { type: "tool_call", tool, arguments: args, output };
  assert.equal(check(start, ...events, end([result])).status, "tool");
  const reply = check(start, ...events, ...body("ok"), end([result, message("ok")]));
  assert.deepEqual([reply.text, reply.status, reply.chunks], ["ok", "complete", 1]);
  assert.doesNotMatch(JSON.stringify(reply), /private|secret|lookup/);
  assert.equal(check(start, ...events, ...body("ok"), end([message("ok"), result])).status, "conflict");
  assert.equal(check(start, { type: "tool_call.failure", reason: "private" }).status, "error");
  assert.equal(check(start, end([{ type: "invalid_tool_call" }])).status, "error");
  assert.equal(check(start, ...events, end([{ ...result, tool: "different" }])).status, "conflict");
});

test("11 error line and partial answer survive an apparently successful aggregate", () => {
  const r = check(start, ...body("X"), { type: "error", error: { message: "sensitive" } }, answer("X"));
  assert.deepEqual([r.status, r.issueLine, r.text], ["error", 13, "X"]);
  assert.ok(!JSON.stringify(r).includes("sensitive"));
  assert.equal(check(start, ...body("ok"), end([message("ok")], { status: "failed" })).status, "error");
});

test("12 a native aggregate is mandatory and a foreign terminator cannot replace it", () => {
  const partial = frames(start, ...body("ok"));
  assert.equal(lmStream(partial).status, "interrupted");
  assert.equal(lmStream([...partial, { line: 20, data: "[DONE]" }]).status, "conflict");
  assert.equal(check(start, { type: "chat.end", result: { model_instance_id } }).status, "conflict");
  assert.equal(check(start, ...body("ok"), end([message("ok")], { finish_reason: "length" })).status, "truncated");
});

test("13 never replace deltas with a mismatched aggregate or leak new aggregate text", () => {
  const r = check(start, ...body("preview"), answer("private"));
  assert.deepEqual([r.status, r.issueLine, r.text], ["conflict", 13, "preview"]);
  assert.equal(check(start, answer("extra")).status, "conflict");
  assert.equal(check(start, ...body("X"), end([])).status, "conflict");
});

test("14 usage comes from chat.end, preserving reported zero and unknown", () => {
  const finish = (stats: Row) => check(start, ...body("X"), end([message("X")], { stats }));
  const good = finish({ input_tokens: 0, total_output_tokens: 8, reasoning_output_tokens: 3 });
  assert.deepEqual([good.input, good.output], [0, 8]);
  assert.equal(check(start, ...body("X"), answer("X")).input, undefined);
  for (const stats of [
    { input_tokens: -1 },
    { total_output_tokens: "3" },
    { total_output_tokens: 2, reasoning_output_tokens: 3 },
    { input_tokens: Number.MAX_SAFE_INTEGER + 1 },
    { reasoning_output_tokens: 0.5 },
  ]) {
    assert.equal(finish(stats).status, "conflict");
  }
});

test("15 reject re-opened chats, cross-request joins, SSE mismatches and data after the end", () => {
  const valid = frames(start, ...body("X"), answer("X"));
  assert.equal(lmStream(valid.map(({ line, data }) => ({ line, data }))).status, "complete");
  assert.equal(check(start, start).status, "conflict");
  assert.equal(
    check({ ...start, request_id: "one" }, ...body("X"), end([message("X")], { request_id: "two" })).status,
    "conflict",
  );
  assert.equal(
    check({ ...start, response_id: "one" }, ...body("X"), end([message("X")], { response_id: "two" })).status,
    "conflict",
  );
  assert.equal(lmStream([...valid, { ...valid[4], line: 99 }]).issueLine, 99);
  assert.equal(lmStream([{ ...valid[0], event: "message.delta" }]).status, "conflict");
  assert.equal(check(start, { type: "message.start", choices: [] }).status, "conflict");
});
