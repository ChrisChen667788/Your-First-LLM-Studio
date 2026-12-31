import test from "node:test";
import assert from "node:assert/strict";
import { chatStream } from "@/features/benchmark/portable-stream-chat";
import type { StreamFrame } from "@/features/benchmark/portable-stream-types";

type Bag = Record<string, unknown>;
const packet = (line: number, patch: Bag = {}): StreamFrame => ({
  line,
  data: { id: "req1", model: "Local", object: "chat.completion.chunk", ...patch },
});
const frame = (line: number, delta: Bag = {}, finish: string | null = null, patch: Bag = {}) =>
  packet(line, { choices: [{ index: 0, delta, finish_reason: finish }], ...patch });
const role = frame(1, { role: "assistant", content: "" });
const body = frame(3, { content: " 7" });
const stop = frame(7, {}, "stop");
const done: StreamFrame = { line: 12, data: "[DONE]" };
const stats = (output = 2) => ({ prompt_tokens: 3, completion_tokens: output, total_tokens: 3 + output });
const tail = packet(9, { choices: [], usage: stats() });

test("26 · role is metadata; visible deltas keep their spaces and original order", () => {
  const answer = chatStream([role, body, frame(5, { content: " " }), frame(6, { content: "字" }, "stop"), done]);
  assert.deepEqual(answer, { status: "complete", text: " 7 字", model: "Local", reasoning: 0, chunks: 3 });
  assert.equal(chatStream([frame(1, { role: "assistant", content: "ok" }, "stop"), done]).status, "complete");
  assert.equal(chatStream([frame(1, { role: "user", content: "not answer" }, "stop"), done]).status, "conflict");
  assert.equal(chatStream([role, frame(4, { role: "assistant", content: "second" }, "stop"), done]).issueLine, 4);
  assert.equal(chatStream([role, stop, done]).status, "empty");
});
test("27 · model, request and completion identity may not drift or disappear", () => {
  for (const patch of [
    { id: "other" },
    { model: "other" },
    { id: null },
    { model: " " },
    { model: "in\nvalid" },
    { object: "chat.completion" },
    { done: true },
  ]) {
    const out = chatStream([role, frame(3, { content: "changed" }, "stop", patch), done]);
    assert.equal(out.status, "conflict");
    assert.equal(out.issueLine, 3);
    assert.equal(out.text, "");
  }
  assert.equal(
    chatStream([
      frame(1, { content: "a" }, null, { request_id: "1" }),
      frame(2, {}, "stop", { request_id: "2" }),
      done,
    ]).status,
    "conflict",
  );
});
test("28 · never combine alternatives or consume non-streaming responses", () => {
  const one = { index: 0, delta: { content: "first" } };
  for (const choices of [
    [one, one],
    [{ ...one, index: 1 }],
    [{ ...one, index: "0" }],
    [{ ...one, message: "other" }],
    [null],
  ]) {
    assert.equal(chatStream([packet(3, { choices }), stop, done]).status, "conflict");
  }
});
test("29 · reasoning channels contribute counts only", () => {
  const hidden = frame(1, { reasoning_content: "SECRET", content: null });
  const second = frame(2, { reasoning: "SECRET2", thinking: "alternate" });
  const out = chatStream([hidden, second, body, stop, done]);
  assert.equal(out.reasoning, 2);
  assert.equal(out.text, " 7");
  assert.doesNotMatch(JSON.stringify(out), /SECRET|alternate/);
  assert.equal(chatStream([hidden, stop, done]).status, "reasoning");
  assert.equal(chatStream([frame(2, { content: ["text"] }), stop, done]).status, "conflict");
});
test("30 · calls and refusals block scoring even alongside visible content", () => {
  for (const delta of [
    { tool_calls: [{ function: { arguments: "private" } }] },
    { function_call: { name: "call" } },
  ]) {
    const out = chatStream([body, frame(5, delta), stop, done]);
    assert.equal(out.status, "tool");
    assert.equal(out.text, " 7");
  }
  for (const finish of ["function_call", "tool_calls"])
    assert.equal(chatStream([body, frame(5, {}, finish), done]).status, "tool");
  assert.equal(chatStream([body, frame(5, { refusal: "No" }), stop, done]).status, "refused");
  assert.equal(chatStream([body, frame(5, {}, "content_filter"), done]).status, "refused");
});
test("31 · [DONE] cannot turn an abort into a successful response", () => {
  for (const event of [
    frame(5, {}, "abort"),
    frame(5, {}, "error"),
    packet(5, { error: { message: "failure" } }),
    { line: 5, event: "error", data: {} },
  ]) {
    const out = chatStream([body, event, done]);
    assert.equal(out.status, "error");
    assert.equal(out.issueLine, 5);
  }
});
test("32 · length termination retains fragments for review, never a final answer", () => {
  const out = chatStream([body, frame(5, { content: "..." }, "length"), tail, done]);
  assert.equal(out.text, " 7...");
  assert.equal(out.status, "truncated");
  assert.equal(out.issueLine, 5);
});
test("33 · require both a stop reason and the SSE sentinel", () => {
  for (const frames of [[], [role, body], [body, stop], [body, done], [body, frame(7, {}, "cancelled"), done]])
    assert.equal(chatStream(frames).status, "interrupted");
  assert.equal(chatStream([body, stop, done]).output, undefined);
});
test("34 · usage-only tail and cumulative updates never inflate token counts", () => {
  const out = chatStream([
    frame(1, { role: "assistant" }, null, { usage: stats(0) }),
    frame(3, { content: "a" }, null, { usage: stats(1) }),
    stop,
    tail,
    done,
  ]);
  assert.equal(out.input, 3);
  assert.equal(out.output, 2);
  assert.equal(out.chunks, 1);
  assert.equal(out.status, "complete");
  for (const usage of [null, {}, stats(-1), stats(1.2), { ...stats(), total_tokens: 9 }])
    assert.equal(chatStream([body, stop, packet(9, { choices: [], usage }), done]).status, "conflict");
  assert.equal(chatStream([frame(1, { content: "x" }, "stop", { usage: stats(3) }), tail, done]).status, "conflict");
});
test("35 · no trailing error, second finish, extra usage frame or repeated sentinel", () => {
  const error = packet(13, { error: "failure" });
  assert.equal(chatStream([body, stop, done, error]).status, "error");
  assert.equal(chatStream([body, stop, error, done]).status, "error");
  for (const suffix of [
    [done, done],
    [tail, tail, done],
    [stop, done],
    [body, done],
    [done, tail],
  ])
    assert.equal(chatStream([body, stop, ...suffix]).status, "conflict");
});
