import test from "node:test";
import assert from "node:assert/strict";
import { ollamaStream } from "@/features/benchmark/portable-stream-ollama";
import type { StreamFrame } from "@/features/benchmark/portable-stream-types";

// Synthetic native NDJSON frames. No runtime or network calls.
const frame = (line: number, data: StreamFrame["data"]): StreamFrame => ({ line, data });
const generate = (line: number, response: string, done = false) => frame(line, { model: "test-model", response, done });
const chat = (line: number, content: string, done = false, extra: Record<string, unknown> = {}) =>
  frame(line, { model: "test-model", message: { role: "assistant", content, ...extra }, done });

test("16 · generate preserves order, whitespace, Unicode and final visible bytes", () => {
  const result = ollamaStream([generate(1, "本"), generate(2, " 🧑‍💻"), generate(5, "\n月", true)]);
  assert.deepEqual(result, { model: "test-model", status: "complete", text: "本 🧑‍💻\n月", reasoning: 0, chunks: 3 });
  const many = Array.from({ length: 1024 }, (_, i) => generate(i + 1, "a", i === 1023));
  assert.equal(ollamaStream(many).text, "a".repeat(many.length));
});
test("17 · chat joins assistant content without stripping JSON or splitting by lines", () => {
  const result = ollamaStream([chat(2, '{"key":'), chat(3, ' "two words"}'), chat(4, "", true)]);
  assert.equal(result.text, '{"key": "two words"}');
  assert.equal(result.status, "complete");
  assert.equal(result.chunks, 2);
  for (const role of ["user", "tool", "system", null]) {
    assert.equal(ollamaStream([chat(1, "hi", true, { role })]).status, "conflict");
  }
});
test("18 · chat/generate streams, SSE labels and compatibility fields cannot be merged", () => {
  for (const second of [
    generate(6, "bad", true),
    frame(6, { message: { content: "bad" }, response: "bad", done: true }),
    frame(6, { message: { content: "bad" }, choices: [], done: true }),
    frame(6, "[DONE]"),
    { ...chat(6, "bad", true), event: "message" },
  ]) {
    const conflict = ollamaStream([chat(2, "prefix"), second]);
    assert.equal(conflict.status, "conflict");
    assert.equal(conflict.issueLine, 6);
    assert.equal(conflict.text, "prefix");
  }
  assert.equal(ollamaStream([generate(1, "a"), chat(2, "b", true)]).status, "conflict");
});
test("19 · detect changes of model and declared task or request, retaining only the verified prefix", () => {
  for (const key of ["model", "request_id", "custom_id", "scope", "side", "batch"]) {
    const result = ollamaStream([
      frame(3, { [key]: "one", response: "safe", done: false }),
      frame(8, { [key]: "two", response: "other", done: true }),
      frame(12, { error: "do not override the first issue" }),
    ]);
    assert.equal(result.status, "conflict");
    assert.equal(result.issueLine, 8);
    assert.equal(result.text, "safe");
  }
});
test("20 · count nonempty reasoning frames without exposing or scoring trace text", () => {
  const thought = frame(1, { thinking: "secret", response: "", done: false });
  const result = ollamaStream([thought, frame(2, { thinking: "trace", response: "answer", done: true })]);
  assert.equal(result.text, "answer");
  assert.equal(result.reasoning, 2);
  assert.equal(result.chunks, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret|trace/);
  const only = ollamaStream([chat(1, "", false, { thinking: "secret" }), chat(2, "", true)]);
  assert.equal(only.status, "reasoning");
  assert.equal(only.text, "");
  assert.equal(only.reasoning, 1);
});
test("21 · a tool call at any point excludes the answer even if text follows", () => {
  const tool = chat(6, "", false, { tool_calls: [{ function: { name: "private" } }] });
  const result = ollamaStream([chat(3, "prefix"), tool, chat(9, "ok", true)]);
  assert.equal(result.status, "tool");
  assert.equal(result.issueLine, 6);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.equal(ollamaStream([chat(1, "ok", true, { tool_calls: [] })]).status, "complete");
  assert.equal(ollamaStream([chat(1, "ok", true, { tool_calls: {} })]).status, "conflict");
});
test("22 · empty final response and service-side failure are not interchangeable", () => {
  assert.equal(ollamaStream([generate(1, "   ", true)]).status, "empty");
  const failed = ollamaStream([
    generate(1, "partial"),
    frame(7, { error: "private service error" }),
    generate(9, "tail", true),
  ]);
  assert.equal(failed.status, "error");
  assert.equal(failed.issueLine, 7);
  assert.equal(failed.text, "partial");
  assert.doesNotMatch(JSON.stringify(failed), /private/);
});
test("23 · length and abnormal terminal reasons block grading despite a plausible answer", () => {
  for (const done_reason of ["length", "max_tokens", "context_length_exceeded", "max_output_tokens"]) {
    const result = ollamaStream([frame(8, { done: true, response: "{}", done_reason })]);
    assert.equal(result.status, "truncated");
    assert.equal(result.issueLine, 8);
  }
  assert.equal(ollamaStream([frame(1, { done: true, response: "{}", done_reason: "abort" })]).status, "interrupted");
  assert.equal(
    ollamaStream([frame(1, { done: true, response: "{}", done_reason: "content_filter" })]).status,
    "refused",
  );
});
test("24 · exactly one true terminal frame is required including empty trailers", () => {
  const first = generate(4, "answer");
  assert.equal(ollamaStream([first]).status, "interrupted");
  assert.equal(ollamaStream([first]).issueLine, 4);
  assert.equal(ollamaStream([first, frame(6, { done: true, done_reason: "stop" })]).status, "complete");
  const doubled = ollamaStream([first, generate(5, "", true), generate(8, "", true)]);
  assert.equal(doubled.status, "conflict");
  assert.equal(doubled.issueLine, 8);
  for (const data of [{ done: "true" }, { done: false, done_reason: "stop" }, { done: true, response: 42 }]) {
    assert.equal(ollamaStream([first, frame(6, data)]).status, "conflict");
  }
});
test("25 · final usage distinguishes missing and zero and identifies the first malformed counter", () => {
  assert.equal(ollamaStream([chat(1, "ok", true)]).input, undefined);
  const result = ollamaStream([chat(1, "ok"), frame(3, { done: true, prompt_eval_count: 0, eval_count: 1 })]);
  assert.equal(result.input, 0);
  assert.equal(result.output, 1);
  for (const data of [
    { eval_count: -1 },
    { eval_count: 1.5 },
    { prompt_eval_count: null },
    { eval_count: "2" },
    { eval_count: Number.MAX_SAFE_INTEGER + 1 },
    { prompt_eval_count: 8, prompt_eval_cached_count: 9 },
    { eval_count: 1, done: false },
  ]) {
    const bad = ollamaStream([generate(1, "ok"), frame(9, { done: true, response: "", ...data })]);
    assert.equal(bad.status, "conflict");
    assert.equal(bad.issueLine, 9);
    assert.equal(bad.output, undefined);
  }
});
