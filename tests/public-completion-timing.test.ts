import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { forwardCompletionStream } from "@/features/providers/completion-stream";
import { handleOpenAICompatibleChatCompletion } from "@/features/providers/openai-compatible-application";
import { streamTimingSource } from "@/features/benchmark/run-network";

const first = 'data: {"choices":[{"delta":{"content":"字"}}]}\r\n\r\n';
const finish = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"completion_tokens":1}}\n\n';
const done = "data: [DONE]\n\n";
const encoder = new TextEncoder();
const headers = { "content-type": "text/event-stream" };
const request = (stream: boolean) =>
  new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: "local-qwen35-0.8b-4bit",
      messages: [{ role: "user", content: "一个字" }],
      stream,
      stream_options: { include_usage: true },
    }),
  });
const runCompletion = async () => ({
  content: "字",
  targetLabel: "local",
  providerLabel: "local",
  resolvedModel: "model",
  resolvedBaseUrl: "http://localhost",
  toolRuns: [],
  execution: "local" as const,
});
test("public completion emits split UTF-8 before a two second pause and accounts usage once", async () => {
  let completed = false;
  const start = performance.now();
  const response = await handleOpenAICompatibleChatCompletion(request(true), {
    runCompletion,
    openStream: async () =>
      new Response(
        new ReadableStream({
          async start(controller) {
            const encoded = encoder.encode(first);
            for (const b of encoded) controller.enqueue(new Uint8Array([b]));
            await wait(2000);
            completed = true;
            controller.enqueue(
              encoder.encode(finish + 'data: {"choices":[],"usage":{"completion_tokens":1}}\n\n' + done),
            );
            controller.close();
          },
        }),
        { headers },
      ),
  });
  assert.equal(streamTimingSource(response), "upstream");
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await reader.read()).value!, /字/);
  assert.equal(completed, false);
  const firstMs = performance.now() - start;
  let tail = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    tail += chunk.value;
  }
  assert.equal((tail.match(/completion_tokens/g) || []).length, 1);
  assert.match(tail, /\[DONE\]/);
  assert.ok(performance.now() - start - firstMs > 1500);
});
test("premature EOF, malformed data and error frames cannot turn into a successful completion", async () => {
  for (const broken of [
    first,
    first + finish,
    first + done,
    "data: {}\n\n" + done,
    first + 'data: {"error":{}}\n\n' + done,
  ]) {
    await assert.rejects(
      forwardCompletionStream(new Response(broken, { headers }), true, new AbortController().signal).text(),
      /incomplete/,
    );
  }
  const noUsage = await forwardCompletionStream(
    new Response(first + finish + done, { headers }),
    false,
    new AbortController().signal,
  ).text();
  assert.doesNotMatch(noUsage, /usage/);
});
test("cancelling a response cancels its pending upstream read", async () => {
  let cancelled = 0;
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(encoder.encode(first));
    },
    cancel() {
      cancelled++;
    },
  });
  const reader = forwardCompletionStream(
    new Response(stream, { headers }),
    false,
    new AbortController().signal,
  ).body!.getReader();
  await reader.read();
  await reader.cancel();
  assert.equal(cancelled, 1);
});
test("buffered replay and non-streaming responses carry distinct labels", async () => {
  for (const stream of [true, false]) {
    const response = await handleOpenAICompatibleChatCompletion(request(stream), { runCompletion });
    assert.equal(streamTimingSource(response), stream ? "buffered" : "non-stream");
    assert.match(await response.text(), /字/);
  }
});
