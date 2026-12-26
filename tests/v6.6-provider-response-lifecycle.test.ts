import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { createServer } from "node:http";
import type { AgentTarget } from "@/lib/agent/types";

const directory = mkdtempSync(path.join(os.tmpdir(), "v66-provider-response-"));
process.env.LOCAL_AGENT_DATA_DIR = directory;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Unmocked network forbidden."); };
const fixtures: AgentTarget[] = [];
after(async () => {
  const { agentTargets } = await import("@/lib/agent/catalog");
  for (const fixture of fixtures) agentTargets.splice(agentTargets.indexOf(fixture), 1);
  globalThis.fetch = realFetch;
  rmSync(directory, { recursive: true, force: true });
});

async function fixture(transport: AgentTarget["transport"] = "openai-compatible") {
  const target: AgentTarget = { id: `v66-fixture-${fixtures.length}`, transport, execution: "remote",
    label: "Offline fixture", providerLabel: "Fixture", description: "No actual provider",
    modelDefault: "fixture-model", modelEnv: "", baseUrlEnv: "", baseUrlDefault: "https://fixture.invalid",
    supportsTools: true, recommendedContext: "8192", memoryProfile: "fixture", notes: [] };
  const { agentTargets } = await import("@/lib/agent/catalog");
  agentTargets.push(target); fixtures.push(target);
  return target;
}
const request = (targetId: string, enableTools = false) => ({ targetId, input: enableTools ? "Use a tool" : "Hello",
  messages: [], enableTools, enableRetrieval: false, contextWindow: 8192 });
const stream = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\ndata: [DONE]\n\n`;

test("v6.6.0 both inference transports refuse redirects", async (t) => {
  const { runAgentRequest } = await import("@/lib/agent/providers");
  for (const transport of ["openai-compatible", "anthropic"] as const) {
    const target = await fixture(transport);
    t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
      assert.equal(init?.redirect, "error");
      return transport === "anthropic" ? Response.json({ content: [{ type: "text", text: "Done" }] })
        : new Response(stream({ choices: [{ delta: { content: "Done" } }] }));
    });
    assert.equal((await runAgentRequest(request(target.id), "Fixture")).content, "Done");
    t.mock.restoreAll();
  }
});

test("v6.6.3 malformed SSE data is not silently discarded", async () => {
  const { parseOpenAICompatibleStreamText } = await import("@/lib/agent/providers");
  for (const source of ["data: {broken}\n\ndata: [DONE]\n\n", stream(null), stream({ error: { message: "secret-provider-error" } })]) {
    assert.throws(() => parseOpenAICompatibleStreamText(source), /Provider/);
  }
});

test("v6.6.3 tool arguments must be a complete JSON object", async () => {
  const { parseOpenAICompatibleStreamText } = await import("@/lib/agent/providers");
  for (const args of ["{", "[]", "null", "", "42"]) {
    assert.throws(() => parseOpenAICompatibleStreamText(stream({ choices: [{ delta: {
      tool_calls: [{ index: 0, id: "call", function: { name: "fixture_noop", arguments: args } }],
    } }] })), /Provider/);
  }
});

test("v6.6.3 missing ids and invalid indexes cannot synthesize tool calls", async () => {
  const { parseOpenAICompatibleStreamText } = await import("@/lib/agent/providers");
  for (const call of [{ index: -1, id: "call" }, { index: 1.5, id: "call" }, { index: 1000, id: "call" }, { id: "call" }, { index: 0 }]) {
    assert.throws(() => parseOpenAICompatibleStreamText(stream({ choices: [{ delta: {
      tool_calls: [{ ...call, function: { name: "fixture_noop", arguments: "{}" } }],
    } }] })), /Provider/);
  }
});

test("v6.6.2 declared oversized SSE is cancelled before consumption", async () => {
  const { readOpenAICompatibleStreamSource } = await import("@/lib/agent/providers");
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n")); },
    cancel() { cancelled = true; } });
  const response = new Response(body, { headers: { "content-length": String(9 * 1024 * 1024) } });
  await assert.rejects(readOpenAICompatibleStreamSource(response), /limit/);
  assert.equal(cancelled, true);
});

test("v6.6.4 HTTP errors do not expose upstream bodies or status text", async (t) => {
  const { runAgentRequest } = await import("@/lib/agent/providers");
  const target = await fixture("anthropic");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response("sk-private-secret and private-user-content", { status: 401, statusText: "private-status" });
  });
  await assert.rejects(runAgentRequest(request(target.id), "Fixture"), (error: unknown) => {
    const message = (error as Error).message;
    assert.match(message, /401/); assert.doesNotMatch(message, /sk-private|private-user|private-status/);
    return true;
  });
  assert.equal(calls, 1);
});

test("v6.6.3 incomplete streams remain rejected before tool execution", async () => {
  const { readOpenAICompatibleStreamSource } = await import("@/lib/agent/providers");
  await assert.rejects(readOpenAICompatibleStreamSource(new Response("data: {}\n\n")), /completion marker/);
});

test("v6.6.0 real loopback redirect cannot receive forwarded credentials", async () => {
  const { requestProviderText, ProviderResponseError } = await import("@/lib/agent/provider-response");
  let arrivals = 0;
  const server = createServer((req, res) => {
    if (req.url === "/sink") arrivals++;
    res.writeHead(req.url === "/source" ? 307 : 200, req.url === "/source" ? { location: "/sink" } : {});
    res.end("{}");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  globalThis.fetch = realFetch;
  try {
    await assert.rejects(requestProviderText(`http://127.0.0.1:${address.port}/source`, {
      method: "POST", headers: { authorization: "Bearer fixture-secret" }, body: "{}",
    }, { timeoutMs: 1000 }), (error: unknown) => error instanceof ProviderResponseError && error.code === "redirect" && !error.retryable);
    assert.equal(arrivals, 0);
  } finally {
    globalThis.fetch = async () => { throw new Error("Unmocked network forbidden."); };
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("v6.6.1 body deadline cancels an upstream that already sent headers", async (t) => {
  const { requestProviderText, ProviderResponseError } = await import("@/lib/agent/provider-response");
  let cancelled = false, upstreamSignal: AbortSignal | undefined;
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    upstreamSignal = init?.signal as AbortSignal;
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  });
  await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 25 }),
    (error: unknown) => error instanceof ProviderResponseError && error.code === "deadline" && !error.retryable);
  assert.equal(cancelled, true); assert.equal(upstreamSignal?.aborted, true);
});

test("v6.6.1 caller cancellation stops a stalled SSE body without late rejections", async (t) => {
  const { requestProviderText } = await import("@/lib/agent/provider-response");
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  const controller = new AbortController();
  const pending = requestProviderText("https://fixture.invalid", { signal: controller.signal }, { timeoutMs: 1000, stream: true });
  setTimeout(() => controller.abort(new Error("private-abort-reason")), 10);
  await assert.rejects(pending, (error: unknown) => (error as Error).name === "AbortError" && !(error as Error).message.includes("private-abort"));
  assert.equal(cancelled, true);
});

test("v6.6.2 actual chunk bytes defeat misleading content-length", async (t) => {
  const { requestProviderText } = await import("@/lib/agent/provider-response");
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("x".repeat(128))); }, cancel() { cancelled = true; },
  }), { headers: { "content-length": "1" } }));
  await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000, maxBytes: 64 }), /byte limit/);
  assert.equal(cancelled, true);
});

test("v6.6.2 SSE event size and invalid UTF-8 are rejected and cancelled", async () => {
  const { readOpenAICompatibleStreamSource, PROVIDER_EVENT_BYTE_LIMIT } = await import("@/lib/agent/provider-response");
  await assert.rejects(readOpenAICompatibleStreamSource(new Response("data: " + "x".repeat(PROVIDER_EVENT_BYTE_LIMIT))), /event exceeds/);
  await assert.rejects(readOpenAICompatibleStreamSource(new Response(new Uint8Array([0xff, 0xfe]))), /decoded or read/);
});

test("v6.6.3 split UTF-8, CRLF, comments and multiline SSE preserve valid content and usage", async () => {
  const { readOpenAICompatibleStreamSource, parseOpenAICompatibleStreamText } = await import("@/lib/agent/provider-response");
  const source = ': heartbeat\r\n\r\ndata: {"choices":\r\ndata: [{"delta":{"content":"模型"}}],"usage":{"prompt_tokens":3}}\r\n\r\ndata: [DONE]\r\n\r\n';
  const bytes = new TextEncoder().encode(source);
  let position = 0;
  const body = new ReadableStream({ pull(controller) {
    if (position === bytes.length) { controller.close(); return; }
    controller.enqueue(bytes.slice(position, ++position));
  } });
  const parsed = parseOpenAICompatibleStreamText(await readOpenAICompatibleStreamSource(new Response(body)));
  assert.equal(parsed.content, "模型"); assert.equal(parsed.usage?.promptTokens, 3);
});

test("v6.6.4 network exceptions are secret-free and error bodies are not read", async (t) => {
  const { requestProviderText } = await import("@/lib/agent/provider-response");
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Bearer private-secret at https://private/path"); });
  await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000 }), /^ProviderResponseError: Provider request transport failed\.$/);
  t.mock.restoreAll();
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 401 }));
  const received = await requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000 });
  assert.equal(received.text, ""); assert.equal(cancelled, true);
});

test("v6.6.4 later HTTP or transport failure cannot replay already attempted workspace tools", async (t) => {
  const { runAgentRequest } = await import("@/lib/agent/providers");
  for (const transport of ["openai-compatible", "anthropic"] as const) {
    for (const failure of ["http", "transport"] as const) {
      const target = await fixture(transport);
      let calls = 0;
      t.mock.method(globalThis, "fetch", async () => {
        calls++;
        if (calls > 1) {
          if (failure === "transport") throw new Error("private-network-failure");
          return new Response("private-provider-failure", { status: 503 });
        }
        return transport === "anthropic"
          ? Response.json({ content: [{ type: "tool_use", id: "call", name: "fixture_noop", input: {} }] })
          : new Response(stream({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call", function: { name: "fixture_noop", arguments: "{}" } }] } }] }));
      });
      await assert.rejects(runAgentRequest(request(target.id, true), "Fixture"),
        failure === "http" ? /Provider request failed \(503\)\./ : /Provider request transport failed\./);
      assert.equal(calls, 2);
      t.mock.restoreAll();
    }
  }
});

test("v6.6.1 a transport ignoring abort cannot retain a late response body", async (t) => {
  const { requestProviderText } = await import("@/lib/agent/provider-response");
  let complete!: (response: Response) => void, cancelled = false;
  t.mock.method(globalThis, "fetch", () => new Promise<Response>(resolve => { complete = resolve; }));
  await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 25 }), /deadline/);
  complete(new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
});

test("v6.6.1 already aborted requests never dispatch", async (t) => {
  const { requestProviderText } = await import("@/lib/agent/provider-response");
  t.mock.method(globalThis, "fetch", async () => { assert.fail("Cancelled request must not dispatch"); });
  const controller = new AbortController(); controller.abort(new Error("private reason"));
  await assert.rejects(requestProviderText("https://fixture.invalid", { signal: controller.signal }, { timeoutMs: 1000 }),
    (error: unknown) => (error as Error).name === "AbortError" && !(error as Error).message.includes("private"));
});

test("v6.6.2 default JSON limit is enforced on actual bytes without content-length", async (t) => {
  const { requestProviderText, PROVIDER_JSON_BYTE_LIMIT } = await import("@/lib/agent/provider-response");
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(PROVIDER_JSON_BYTE_LIMIT + 1)); },
    cancel() { cancelled = true; },
  })));
  await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000 }), /byte limit/);
  assert.equal(cancelled, true);
});

test("v6.6.3 valid fragmented parallel tools preserve order and complete arguments", async () => {
  const { parseOpenAICompatibleStreamText } = await import("@/lib/agent/provider-response");
  const chunks = [
    [{ index: 1, id: "b", function: { name: "fixture_noop", arguments: '{"b":' } },
      { index: 0, id: "a", function: { name: "fixture_noop", arguments: '{"a":' } }],
    [{ index: 0, function: { arguments: '1}' } }, { index: 1, function: { arguments: '2}' } }],
  ];
  const source = chunks.map(tool_calls => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls } }] })}\n\n`).join("") + "data: [DONE]\n\n";
  assert.deepEqual(parseOpenAICompatibleStreamText(source).toolCalls,
    [{ id: "a", name: "fixture_noop", arguments: { a: 1 } }, { id: "b", name: "fixture_noop", arguments: { b: 2 } }]);
});

test("v6.6.3 completion cancels the body even if the server keeps it open", async () => {
  const { readOpenAICompatibleStreamSource } = await import("@/lib/agent/provider-response");
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n")); },
    cancel() { cancelled = true; },
  });
  assert.equal(await readOpenAICompatibleStreamSource(new Response(body)), "data: [DONE]");
  assert.equal(cancelled, true);
});

test("v6.6.4 malformed upstream never becomes HTTP success, a successful log or a cache hit", async (t) => {
  const { handleAgentChatStreamPost } = await import("@/features/agent/chat-stream-application");
  const { handleAgentChatPost } = await import("@/features/agent/chat-application");
  const { readChatLogs } = await import("@/lib/agent/log-store");
  for (const handler of [handleAgentChatStreamPost, handleAgentChatPost]) {
    const target = await fixture(); let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
      calls++; return new Response('data: {"error":{"message":"private-upstream-secret"}}\n\ndata: [DONE]\n\n');
    });
    for (let repeat = 0; repeat < 2; repeat++) {
      const response = await handler(new Request("http://localhost/api/agent/chat", {
        method: "POST", body: JSON.stringify(request(target.id)),
      }));
      const source = await response.text();
      assert.doesNotMatch(source, /private-upstream-secret|"type":"done"|"cacheHit":true/);
      assert.match(source, /Provider returned an invalid response object/);
    }
    assert.equal(calls, 2);
    const rows = readChatLogs({ targetId: target.id });
    assert.equal(rows.length, 2); assert.ok(rows.every(row => !row.ok));
    assert.doesNotMatch(JSON.stringify(rows), /private-upstream-secret/);
    t.mock.restoreAll();
  }
});

test("v6.6.1/.2 local NDJSON uses the same whole-body deadline and line budget", async (t) => {
  const { requestProviderText, PROVIDER_EVENT_BYTE_LIMIT } = await import("@/lib/agent/provider-response");
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream()));
  await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 25, ndjson: true }), /deadline/);
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => new Response("x".repeat(PROVIDER_EVENT_BYTE_LIMIT + 1)));
  await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000, ndjson: true }), /event exceeds/);
});

test("v6.6.3/.4 NDJSON preserves incremental deltas but refuses malformed or secret-bearing errors", async (t) => {
  const { requestProviderText } = await import("@/lib/agent/provider-response");
  const events: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async () => new Response('{"type":"delta","delta":"text"}\n{"type":"done","usage":{"prompt_tokens":3}}'));
  await requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000, ndjson: true,
    onNdjsonEvent: value => { events.push(value); } });
  assert.deepEqual(events.map(event => event.type), ["delta", "done"]);
  t.mock.restoreAll();
  for (const source of ['{"type":"error","error":"private-secret"}\n', '{"type":"delta","delta":42}\n', '{"type":"delta","delta":"text"}\n']) {
    t.mock.method(globalThis, "fetch", async () => new Response(source));
    await assert.rejects(requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000, ndjson: true }),
      (error: unknown) => !((error as Error).message.includes("private-secret")));
    t.mock.restoreAll();
  }
});

test("v6.6.0/.4 direct streaming entry refuses redirects and never emits a private HTTP error", async (t) => {
  const { handleAgentChatStreamPost } = await import("@/features/agent/chat-stream-application");
  const target = await fixture();
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    assert.equal(init?.redirect, "error");
    return new Response("private-upstream-secret", { status: 401, statusText: "private-status" });
  });
  const response = await handleAgentChatStreamPost(new Request("http://localhost/api/agent/chat/stream", {
    method: "POST", body: JSON.stringify(request(target.id)),
  }));
  const source = await response.text();
  assert.match(source, /Provider request failed \(401\)/);
  assert.doesNotMatch(source, /private-upstream-secret|private-status|"type":"done"/);
});

test("v6.6.3 null deltas, multiple lanes and non-function or conflicting tool identities fail closed", async () => {
  const { parseOpenAICompatibleStreamText } = await import("@/lib/agent/provider-response");
  for (const choices of [[{ delta: null }], [{ delta: {} }, { delta: {} }], [{ delta: { tool_calls: [
    { index: 0, id: "call", type: "custom", function: { name: "fixture", arguments: "{}" } },
  ] } }]]) assert.throws(() => parseOpenAICompatibleStreamText(stream({ choices })), /Provider/);
  const first = stream({ choices: [{ delta: { tool_calls: [{ index: 0, id: "a", function: { name: "fixture", arguments: "{}" } }] } }] }).split("data: [DONE]")[0];
  const conflicting = stream({ choices: [{ delta: { tool_calls: [{ index: 0, id: "b" }] } }] });
  assert.throws(() => parseOpenAICompatibleStreamText(first + conflicting), /conflicting/);
});

test("v6.6.3 direct SSE callbacks deliver valid deltas before upstream completion", async (t) => {
  const { requestProviderText } = await import("@/lib/agent/provider-response");
  let controller!: ReadableStreamDefaultController<Uint8Array>, first!: () => void;
  const arrived = new Promise<void>(resolve => { first = resolve; });
  const body = new ReadableStream<Uint8Array>({ start(value) { controller = value; } });
  t.mock.method(globalThis, "fetch", async () => new Response(body));
  const events: Record<string, unknown>[] = [];
  let settled = false;
  const pending = requestProviderText("https://fixture.invalid", {}, { timeoutMs: 1000, stream: true,
    onSseEvent: payload => { events.push(payload); first(); } });
  void pending.then(() => { settled = true; }, () => undefined);
  controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n'));
  await arrived;
  assert.equal(events.length, 1); assert.equal(settled, false);
  controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
  await pending;
});
