import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { runLocalBenchmarkSample } from "@/features/benchmark/local-sample-runner";
import { runRemoteBenchmarkSample } from "@/features/benchmark/remote-sample-runner";
import type { ResolvedTarget } from "@/lib/agent/types";
import { runUserManagedChat } from "@/features/runtime/user-managed-chat";

const target = {
  id: "evaluation-fixture", execution: "local", transport: "openai-compatible",
  runtimeOwnership: "user-managed", resolvedBaseUrl: "http://127.0.0.1:8181/v1", resolvedModel: "fixture",
} as ResolvedTarget;
const runners = {
  local: () => runLocalBenchmarkSample(target, 2048, 128, "问题", "balanced"),
  remote: () => runRemoteBenchmarkSample({ ...target, execution: "remote" }, 2048, 128, "问题", "balanced"),
};
function frame(payload: object) { return "data: " + JSON.stringify(payload) + "\r\n\r\n"; }
function delta(content: string, finish_reason: string | null = null, model = "fixture") {
  return frame({ model, choices: [{ index: 0, delta: { content }, finish_reason }] });
}
const done = "data: [DONE]\r\n\r\n";
const finish = delta("", "stop");
const usage = frame({ choices: [], usage: { prompt_tokens: 18, completion_tokens: 9, total_tokens: 27 } });
const sse = (body: BodyInit, source = "upstream") =>
  new Response(body, { headers: { "content-type": "text/event-stream", "x-studio-stream-source": source } });
const encoder = new TextEncoder();

function transport(t: TestContext) {
  let reply: () => Response;
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => { count++; return reply(); });
  return {
    respond: (next: () => Response) => { reply = next; },
    count: () => count,
  };
}

for (const [name, run] of Object.entries(runners)) {
  test(name + " requires one consistent lane, explicit finish, and a separate terminal marker", async t => {
    const mock = transport(t);
    const bad = [
      done, delta("partial") + done, delta("partial") + finish,
      delta("A") + delta("B", "stop", "other") + done,
      finish + delta("after") + done, finish + finish + done,
      delta("partial", "error") + done, delta("partial", "cancelled") + done,
      delta("partial") + frame({ error: { message: "private detail" } }) + done,
      frame({ choices: [{ index: 1, delta: { content: "lane" }, finish_reason: "stop" }] }) + done,
      frame({ choices: [{ delta: {} }, { delta: {}, finish_reason: "stop" }] }) + done,
    ];
    for (const source of bad) {
      mock.respond(() => sse(source));
      const r = await run();
      assert.equal(r.ok, false, source);
      assert.equal(r.firstTokenLatencyMs, null);
      assert.doesNotMatch(r.warning || "", /private detail/);
    }
    assert.equal(mock.count(), bad.length);
  });

  test(name + " separates visible text from fragmented thought wrappers, permits terminal usage and retains literal markup", async t => {
    const mock = transport(t);
    mock.respond(() => sse(new ReadableStream({
      async start(c) {
        c.enqueue(encoder.encode(delta("<thi") + delta("nk>hidden</thi") + delta("nk>") +
          delta("<thinking>hidden</thinking>") + delta("<|channel>though") + delta("thidden<channel|>")));
        await wait(80);
        c.enqueue(encoder.encode(delta("答 <b>") + delta("案</b>", "stop") + usage + done));
        c.close();
      },
    })));
    const result = await run();
    assert.ok(result.ok, result.warning);
    assert.equal(result.outputText, "答 <b>案</b>");
    assert.ok(result.firstVisibleTokenLatencyMs! - result.firstTokenLatencyMs! >= 50);
    assert.equal(result.runtimeEvidence?.streamSource, "upstream");
    assert.equal(result.runtimeEvidence?.inputTokens, 18);
    assert.equal(result.completionTokens, 9);
    assert.equal(result.finishReason, "stop");
  });

  test(name + " distinguishes completed empty text, budget truncation and replay", async t => {
    const mock = transport(t);
    for (const reason of ["stop", "length"]) {
      mock.respond(() => sse(delta("<think>hidden</think>", reason) + done));
      const r = await run();
      assert.ok(r.ok, r.warning);
      assert.equal(r.outputText, "");
      assert.equal(r.finishReason, reason);
      assert.equal(typeof r.firstTokenLatencyMs, "number");
      assert.equal(r.firstVisibleTokenLatencyMs, null);
    }
    for (const source of ["non-stream", "buffered"]) {
      mock.respond(() => sse(delta("截断", "length") + done, source));
      const r = await run();
      assert.ok(r.ok, r.warning);
      assert.equal(r.outputText, "截断");
      assert.equal(r.finishReason, "length");
      assert.equal(r.firstTokenLatencyMs, null);
      assert.equal(r.firstVisibleTokenLatencyMs, null);
      assert.equal(r.runtimeEvidence?.streamSource, source);
    }
  });

  test(name + " stops the underlying reader immediately on a post-finish delta, even without EOF", { timeout: 3000 }, async t => {
    const mock = transport(t);
    let cancelled = 0;
    mock.respond(() => sse(new ReadableStream({
      start(c) { c.enqueue(encoder.encode(finish + delta("invalid"))); },
      cancel() { cancelled++; },
    })));
    assert.equal((await run()).ok, false);
    assert.equal(mock.count(), 1);
    assert.equal(cancelled, 1);
  });
}

test("aborting a user-owned stream during a pending read closes the transport without a second request", async t => {
  const mock = transport(t);
  const stop = new AbortController();
  let cancelled = 0;
  mock.respond(() => sse(new ReadableStream({
    start(c) { c.enqueue(encoder.encode(delta("partial"))); },
    pull() { stop.abort(); },
    cancel() { cancelled++; },
  })));
  await assert.rejects(runUserManagedChat({
    target, messages: [{role:"user",content:"问题"}], maxTokens:128, signal:stop.signal,
  }), { name: "AbortError" });
  assert.equal(mock.count(), 1);
  assert.equal(cancelled, 1);
});

test("a remote stop after headers cancels the pending reader without a retry", { timeout: 3000 }, async t => {
  const { registerBenchmarkRunController, clearBenchmarkRunController } =
    await import("@/lib/agent/benchmark-run-control");
  const runId = "stream-abort-" + crypto.randomUUID();
  const stop = registerBenchmarkRunController(runId);
  t.after(() => clearBenchmarkRunController(runId));
  const mock = transport(t);
  let cancelled = 0;
  mock.respond(() => sse(new ReadableStream({
    start(c) {
      c.enqueue(encoder.encode(delta("partial")));
      setTimeout(() => stop.abort(), 30);
    },
    cancel() { cancelled++; },
  })));
  await assert.rejects(runRemoteBenchmarkSample(
    { ...target, execution: "remote" }, 2048, 128, "问题", "balanced", { runId },
  ), { name: "BenchmarkControlError" });
  assert.equal(mock.count(), 1);
  assert.equal(cancelled, 1);
});

test("nested reasoning tags split at any boundary never expose hidden text or start visible timing", async t => {
  const mock = transport(t);
  const hidden = "<think>outer<think>private</think>still hidden<thinking>more</thinking></think>";
  for (let i=0;i<=hidden.length;i++) {
    mock.respond(() => sse(delta(hidden.slice(0,i)) + delta(hidden.slice(i)) + finish + done));
    const reply = await runners.local();
    assert.equal(reply.ok,true);
    assert.equal(reply.outputText,"");
    assert.equal(reply.firstVisibleTokenLatencyMs,null);
  }
  mock.respond(() => sse(delta(hidden) + delta("7","stop") + done));
  assert.equal((await runners.local()).outputText, "7");
  mock.respond(() => sse(delta("7<think>incomplete","stop") + done));
  assert.equal((await runners.local()).ok,false);
  mock.respond(() => sse(delta("<think>budget exhausted","length") + done));
  assert.equal((await runners.local()).finishReason, "length");
  mock.respond(() => sse(delta("<think>".repeat(65),"stop") + done));
  assert.equal((await runners.local()).ok,false);
});

test("MLX personal requests forbid redirects on the prompt POST and stop on a rejected redirect", async t => {
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init));
    throw new TypeError("fetch failed");
  });
  const result = await runLocalBenchmarkSample(
    { ...target, runtimeOwnership: undefined, resolvedBaseUrl: "http://127.0.0.1:4000/v1" },
    2048, 128, "private fixture", "balanced",
    { ensureGateway: false, personalOutputBudget: true, singleAttempt: true },
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "http://127.0.0.1:4000/v1/chat/completions/stream");
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].redirect, "error");
  assert.match(await requests[0].text(), /private fixture/);
  assert.equal(result.ok, false);
  assert.equal(result.dispatchUnknown, true);
});
