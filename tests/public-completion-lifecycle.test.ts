import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { PROVIDER_EVENT_BYTE_LIMIT, PROVIDER_STREAM_BYTE_LIMIT } from "@/lib/agent/provider-response";
import { handleOpenAICompatibleChatCompletion } from "@/features/providers/openai-compatible-application";

const headers = { "content-type": "text/event-stream" };
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const first = 'data: {"id":"run-1","choices":[{"delta":{"content":"好"}}]}\n\n';
const finish =
  'data: {"id":"run-1","choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"completion_tokens":2}}\n\n';
const done = "data: [DONE]\n\n";
const request = (signal?: AbortSignal) =>
  new Request("http://localhost/v1/chat/completions", {
    signal,
    method: "POST",
    body: JSON.stringify({
      model: "local-qwen35-0.8b-4bit",
      messages: [{ role: "user", content: "你好" }],
      max_completion_tokens: 16,
      stream: true,
      stream_options: { include_usage: true },
    }),
  });
const runCompletion = async () => ({
  content: "好".repeat(2048),
  targetLabel: "local",
  providerLabel: "local",
  resolvedModel: "test",
  resolvedBaseUrl: "http://localhost",
  toolRuns: [],
  execution: "local" as const,
});

test("an aborted request cannot dispatch or fall back, even if negotiation resolves late", async () => {
  for (const stage of ["before", "fallback", "headers", "buffered"]) {
    const cancel = new AbortController();
    let opened = 0,
      replayed = 0,
      closed = 0;
    if (stage === "before") cancel.abort();
    const response = await handleOpenAICompatibleChatCompletion(request(cancel.signal), {
      openStream: async () => {
        opened++;
        if (stage === "buffered") return null;
        cancel.abort();
        if (stage === "fallback") return null;
        return new Response(
          new ReadableStream({
            cancel() {
              closed++;
            },
          }),
          { headers },
        );
      },
      runCompletion: async () => {
        replayed++;
        cancel.abort();
        return runCompletion();
      },
    });
    assert.equal(opened, stage === "before" ? 0 : 1, stage);
    assert.equal(replayed, stage === "buffered" ? 1 : 0, stage);
    assert.equal(closed, stage === "headers" ? 1 : 0, stage);
    assert.equal(response.status, 499, stage);
    assert.doesNotMatch(await response.text(), /choices|usage|DONE/);
  }
});

test("a slow consumer advances upstream only on demand and abort discards queued data", async () => {
  const cancel = new AbortController();
  let pulls = 0,
    closed = 0;
  const source = new ReadableStream(
    {
      pull(controller) {
        pulls++;
        controller.enqueue(encoder.encode(first));
      },
      cancel() {
        closed++;
      },
    },
    { highWaterMark: 0 },
  );
  const response = await handleOpenAICompatibleChatCompletion(request(cancel.signal), {
    openStream: async () => new Response(source, { headers }),
    runCompletion,
  });
  const reader = response.body!.getReader();
  await tick();
  assert.equal(pulls, 0);
  for (let i = 1; i <= 3; i++) {
    assert.match(decoder.decode((await reader.read()).value), /好/);
    await tick();
    assert.equal(pulls, i);
  }
  cancel.abort();
  await assert.rejects(reader.read(), { name: "AbortError" });
  assert.equal(closed, 1);
  assert.equal(source.locked, false);
  assert.equal(pulls, 3);
});

test("buffered replay can stop after the first frame without publishing the remaining answer", async () => {
  const cancel = new AbortController();
  const response = await handleOpenAICompatibleChatCompletion(request(cancel.signal), { runCompletion });
  const reader = response.body!.getReader();
  assert.match(decoder.decode((await reader.read()).value), /assistant/);
  cancel.abort();
  await assert.rejects(reader.read(), { name: "AbortError" });
});

test(
  "abort before the first event releases a pending read without waiting for upstream cleanup",
  { timeout: 3000 },
  async () => {
    const cancel = new AbortController();
    let closed = 0;
    const source = new ReadableStream({
      cancel() {
        closed++;
        return new Promise<void>(() => {});
      },
    });
    const response = await handleOpenAICompatibleChatCompletion(request(cancel.signal), {
      openStream: async () => new Response(source, { headers }),
      runCompletion,
    });
    const reader = response.body!.getReader();
    const pending = reader.read();
    await tick();
    cancel.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(closed, 1);
    assert.equal(source.locked, false);
  },
);

test(
  "one terminal usage snapshot per attempt, including an explicit retry after HTTP disconnect",
  { timeout: 5000 },
  async () => {
    let dispatched = 0,
      replayed = 0;
    const server = createServer((_request, response) => {
      dispatched++;
      response.writeHead(200, headers);
      response.write(first);
      response.write(
        'data: {"id":"run-1","choices":[],"usage":{"prompt_tokens":5,"completion_tokens":1}}\n\n',
      );
      if (dispatched === 1) return;
      response.end(
        finish +
          'data: {"id":"run-1","choices":[],"usage":{"completion_tokens":2,"total_tokens":7}}\n\n' +
          done,
      );
    }).listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const attempt = () =>
        handleOpenAICompatibleChatCompletion(request(), {
          openStream: async (input) => {
            assert.equal(input.maxTokens, 16);
            return fetch("http://127.0.0.1:" + address.port, { signal: input.signal });
          },
          runCompletion: async () => {
            replayed++;
            return runCompletion();
          },
        });
      const reader = (await attempt()).body!.getReader();
      assert.match(decoder.decode((await reader.read()).value), /好/);
      server.closeAllConnections();
      await assert.rejects(reader.read(), /incomplete/);
      assert.equal(dispatched, 1);
      const retry = await (await attempt()).text();
      assert.equal(dispatched, 2);
      assert.equal(replayed, 0);
      assert.equal((retry.match(/"usage"/g) || []).length, 1);
      assert.match(retry, /"prompt_tokens":5/);
      assert.match(retry, /"completion_tokens":2/);
      assert.match(retry, /"total_tokens":7/);
      assert.match(retry, /data: \[DONE\]\n\n$/);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  },
);

test("a late delta or a receipt for another request cannot finalize the current attempt", async () => {
  for (const late of [first, 'data: {"id":"run-2","choices":[],"usage":{"completion_tokens":8}}\n\n']) {
    const response = await handleOpenAICompatibleChatCompletion(request(), {
      openStream: async () => new Response(first + finish + late + done, { headers }),
      runCompletion,
    });
    await assert.rejects(response.text(), /incomplete/);
  }
});

test("bogus completion markers and malformed usage cannot confirm a finished stream", async () => {
  for (const bad of [
    finish.replace('"stop"', "true"),
    finish.replace('"stop"', '" "'),
    finish.replace('"completion_tokens":2', '"completion_tokens":-1'),
    finish.replace('"completion_tokens":2', '"completion_tokens":"2"'),
    'data: {"choices":[null]}\n\n' + finish,
  ]) {
    const response = await handleOpenAICompatibleChatCompletion(request(), {
      openStream: async () => new Response(first + bad + done, { headers }),
      runCompletion,
    });
    await assert.rejects(response.text(), /incomplete/);
  }
});

test("a final partial usage snapshot cannot inherit a stale cumulative total", async () => {
  const partial = 'data: {"id":"run-1","choices":[],"usage":{"prompt_tokens":5,"completion_tokens":1,"total_tokens":6}}\n\n';
  const response = await handleOpenAICompatibleChatCompletion(request(), {
    openStream: async () => new Response(first + partial + finish + done, { headers }),
    runCompletion,
  });
  const text = await response.text();
  assert.match(text, /"completion_tokens":2/);
  assert.match(text, /"prompt_tokens":5/);
  assert.doesNotMatch(text, /"total_tokens"/);
  assert.equal((text.match(/"usage":/g) || []).length, 1);
});

test("a full upstream queue returns 429 without hidden retries, fallback or usage", async () => {
  let opened = 0,
    replayed = 0,
    closed = 0;
  const response = await handleOpenAICompatibleChatCompletion(request(), {
    openStream: async () => {
      opened++;
      return new Response(
        new ReadableStream({
          cancel() {
            closed++;
          },
        }),
        { status: 429 },
      );
    },
    runCompletion: async () => {
      replayed++;
      return runCompletion();
    },
  });
  assert.equal(response.status, 429);
  assert.doesNotMatch(await response.text(), /choices|usage|DONE/);
  assert.deepEqual([opened, replayed, closed], [1, 0, 1]);
});

test("one large event and an oversized transport chunk are bounded by the provider byte limits", async () => {
  for (const payload of [
    encoder.encode(
      'data: {"choices":[{"delta":{"content":"' +
        "字".repeat(Math.ceil(PROVIDER_EVENT_BYTE_LIMIT / 3)) +
        '"}}]}\n\n' +
        finish +
        done,
    ),
    new Uint8Array(PROVIDER_STREAM_BYTE_LIMIT + 1),
  ]) {
    let closed = 0;
    const source = new ReadableStream({
      start(controller) {
        controller.enqueue(payload);
      },
      cancel() {
        closed++;
      },
    });
    const response = await handleOpenAICompatibleChatCompletion(request(), {
      openStream: async () => new Response(source, { headers }),
      runCompletion,
    });
    await assert.rejects(response.text(), /incomplete/);
    assert.equal(closed, 1);
    assert.equal(source.locked, false);
  }
});

test("buffered replay preserves Unicode and omits unavailable token counts", async () => {
  const answer = "a".repeat(95) + "🍵好";
  const response = await handleOpenAICompatibleChatCompletion(request(), {
    runCompletion: async () => ({ ...(await runCompletion()), content: answer }),
  });
  const text = await response.text();
  const outputs = text
    .split("\n\n")
    .filter((frame) => frame && frame !== "data: [DONE]")
    .map((frame) => JSON.parse(frame.slice(6)).choices[0].delta.content);
  assert.equal(outputs.join(""), answer);
  assert.equal(outputs[1], answer.slice(0, -1));
  assert.doesNotMatch(text, /"usage"/);
});
