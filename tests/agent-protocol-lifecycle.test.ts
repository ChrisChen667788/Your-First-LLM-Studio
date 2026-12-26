import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";

import { normalizeAgentUsage } from "@/lib/agent/usage";
import { prepareAgentReplay } from "@/features/agent/replay-validation";
import { applyAgentStreamEvent, createPendingAgentTurn, streamAgentPrompt, type AgentChatRequestInput } from "@/features/agent/chat-actions";
import { flattenTurns, normalizeStoredSessions } from "@/features/agent/session-model";
import type { AgentMessage, AgentTarget } from "@/lib/agent/types";

const dataDirectory = mkdtempSync(path.join(os.tmpdir(), "first-llm-protocol-test-"));
const oldDataDirectory = process.env.LOCAL_AGENT_DATA_DIR;
process.env.LOCAL_AGENT_DATA_DIR = dataDirectory;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Unmocked network access is forbidden in protocol tests."); };
const registeredTargets: AgentTarget[] = [];
after(async () => {
  const { agentTargets } = await import("@/lib/agent/catalog");
  for (const fixture of registeredTargets) agentTargets.splice(agentTargets.indexOf(fixture), 1);
  globalThis.fetch = realFetch;
  if (oldDataDirectory === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
  else process.env.LOCAL_AGENT_DATA_DIR = oldDataDirectory;
  rmSync(dataDirectory, { recursive: true, force: true });
});

function target(id: string, transport: AgentTarget["transport"] = "openai-compatible", execution: AgentTarget["execution"] = "remote"): AgentTarget {
  return { id, transport, execution, label: id, providerLabel: "Offline fixture", description: "Test only",
    modelDefault: "fixture-model", modelEnv: "", baseUrlDefault: "https://protocol.invalid/v1", baseUrlEnv: "",
    supportsTools: true, recommendedContext: "8192", memoryProfile: "fixture", notes: [] };
}

async function registerTarget(value: AgentTarget) {
  const { agentTargets } = await import("@/lib/agent/catalog");
  agentTargets.push(value);
  registeredTargets.push(value);
  return value;
}

function sse(chunks: unknown[], complete = true) {
  return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\r\n\r\n`).join("") + (complete ? "data: [DONE]\r\n\r\n" : ""), {
    headers: { "Content-Type": "text/event-stream" },
  });
}

const openaiUsage = { prompt_tokens: 100, completion_tokens: 9, total_tokens: 109, prompt_tokens_details: { cached_tokens: 60, cache_write_tokens: 15 } };
const anthropicUsage = { input_tokens: 10, output_tokens: 7, cache_read_input_tokens: 80, cache_creation_input_tokens: 20,
  cache_creation: { ephemeral_5m_input_tokens: 12, ephemeral_1h_input_tokens: 8 } };

function request(targetId: string, input = "Hello protocol fixture"): AgentChatRequestInput {
  return { targetId, input, messages: [], systemPrompt: "Offline fixture", enableTools: false, enableRetrieval: false,
    contextWindow: 8192, providerProfile: "balanced", thinkingMode: "standard" };
}

function httpRequest(body: AgentChatRequestInput, signal?: AbortSignal) {
  return new Request("http://localhost/api/agent/chat/stream", { method: "POST", body: JSON.stringify(body), signal });
}

function pendingTurn() {
  return createPendingAgentTurn({ id: "turn-1", target: target("fixture"), prompt: "Hello", providerProfile: "balanced", thinkingMode: "standard" });
}

test("v6.2.4 native usage preserves absence, explicit zero, and exact provider counters", () => {
  assert.equal(normalizeAgentUsage(null), undefined);
  assert.equal(normalizeAgentUsage({}), undefined);
  assert.equal(normalizeAgentUsage({ prompt_tokens: -1, completion_tokens: Infinity, total_tokens: "4" }), undefined);
  assert.equal(normalizeAgentUsage({ prompt_tokens: 10 })?.cachedInputTokens, undefined);
  assert.equal(normalizeAgentUsage({ prompt_tokens: 10 })?.cacheCreationInputTokens, undefined);
  assert.equal(normalizeAgentUsage({ prompt_tokens: 10, prompt_tokens_details: { cached_tokens: NaN, cache_write_tokens: -1 } })?.cachedInputTokens, undefined);
  assert.equal(normalizeAgentUsage(openaiUsage)?.cacheCreationInputTokens, 15);
  assert.equal(normalizeAgentUsage({ prompt_tokens_details: { cached_tokens: 0 } })?.cachedInputTokens, 0);
  const deepseek = normalizeAgentUsage({ prompt_tokens: 100, prompt_cache_hit_tokens: 75, prompt_cache_miss_tokens: 25 });
  assert.equal(deepseek?.cachedInputTokens, 75);
  assert.equal(deepseek?.cacheCreationInputTokens, undefined);
  assert.equal(deepseek?.nativeUsage?.[0].fields.prompt_cache_miss_tokens, 25);
  const claude = normalizeAgentUsage(anthropicUsage, "anthropic");
  assert.equal(claude?.promptTokens, 110);
  assert.equal(claude?.totalTokens, 117);
  assert.equal(claude?.cacheCreationInputTokens, 20);
  assert.equal(claude?.nativeUsage?.[0].fields["cache_creation.ephemeral_1h_input_tokens"], 8);
  assert.equal(claude?.nativeUsage?.[0].fields.input_tokens, 10);
});

test("v6.2.4 cumulative stream usage merges partial snapshots without double counting", async () => {
  const { parseOpenAICompatibleStreamText } = await import("@/lib/agent/providers");
  const response = sse([{ usage: openaiUsage }, { usage: {} }, { choices: [], usage: { completion_tokens: 11, total_tokens: 111 } }, { usage: null }]);
  const parsed = parseOpenAICompatibleStreamText(await response.text());
  assert.equal(parsed.usage?.cachedInputTokens, 60);
  assert.equal(parsed.usage?.promptTokens, 100);
  assert.equal(parsed.usage?.totalTokens, 111);
  assert.equal(parsed.usage?.nativeUsage?.length, 1);
});

test("v6.2.4 actual nonstream OpenAI-compatible dispatch preserves native cache usage", async (t) => {
  const fixture = await registerTarget(target("protocol-local", "openai-compatible", "local"));
  const { runAgentRequest } = await import("@/lib/agent/providers");
  let inferenceCalls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/health")) return Response.json({ ok: true });
    assert.equal(url, "https://protocol.invalid/v1/chat/completions");
    assert.equal(JSON.parse(String(init?.body)).stream, undefined);
    inferenceCalls++;
    return Response.json({ choices: [{ message: { content: "Fixture answer." } }], usage: openaiUsage });
  });
  const result = await runAgentRequest({ ...request(fixture.id), disableLocalFallback: true }, "Fixture");
  assert.equal(result.usage?.cachedInputTokens, 60);
  assert.equal(result.usage?.cacheCreationInputTokens, 15);
  assert.equal(result.usage?.nativeUsage?.[0].fields["prompt_tokens_details.cached_tokens"], 60);
  assert.equal(inferenceCalls, 1);
});

test("v6.2.4/.6 actual streamed tool loop retains reasoning adjacency and usage from every request", async (t) => {
  const fixture = await registerTarget(target("protocol-openai"));
  const { runAgentRequest } = await import("@/lib/agent/providers");
  const bodies: Array<{ messages: Array<Record<string, unknown>> }> = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.equal(url, "https://protocol.invalid/v1/chat/completions");
    bodies.push(JSON.parse(String(init?.body)));
    if (bodies.length === 1) return sse([{ usage: openaiUsage, choices: [{ delta: {
      reasoning_content: "Keep this reasoning.", content: "", tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "protocol_fixture_noop", arguments: "{}" } }],
    } }] }]);
    return sse([{ usage: openaiUsage, choices: [{ delta: { content: "Fixture complete." } }] }]);
  });
  const result = await runAgentRequest({ ...request(fixture.id, "Use a tool"), enableTools: true }, "Fixture");
  assert.equal(bodies.length, 2);
  const replay = bodies[1].messages.slice(-2);
  assert.equal(replay[0].reasoning_content, "Keep this reasoning.");
  assert.equal(replay[1].role, "tool");
  assert.equal(replay[1].tool_call_id, "call-1");
  assert.equal(result.usage?.cachedInputTokens, 120);
  assert.equal(result.usage?.cacheCreationInputTokens, 30);
  assert.equal(result.usage?.nativeUsage?.length, 2);
});

test("v6.2.4/.6 actual Anthropic dispatch preserves signed thinking and native creation counters", async (t) => {
  const fixture = await registerTarget(target("protocol-anthropic", "anthropic"));
  const { runAgentRequest } = await import("@/lib/agent/providers");
  const thinking = { type: "thinking", thinking: "Fixture thought", signature: "opaque-signature" };
  const blocks = [thinking, { type: "tool_use", id: "native-1", name: "protocol_fixture_noop", input: {} }];
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.ok(url.endsWith("/messages"));
    assert.equal(new Headers(init?.headers).get("anthropic-version"), "2023-06-01");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.temperature, 0.7);
    assert.equal(body.top_p, 0.9);
    count++;
    if (count === 2) {
      const messages = body.messages;
      assert.deepEqual(messages.at(-2).content, blocks);
      assert.equal(messages.at(-1).content[0].tool_use_id, "native-1");
    }
    return Response.json({ content: count === 1 ? blocks : [{ type: "text", text: "Fixture complete." }], usage: anthropicUsage });
  });
  const result = await runAgentRequest({ ...request(fixture.id, "Use a tool"), enableTools: true, temperature: 0.7, topP: 0.9 }, "Fixture");
  assert.equal(count, 2);
  assert.equal(result.usage?.cachedInputTokens, 160);
  assert.equal(result.usage?.cacheCreationInputTokens, 40);
  assert.equal(result.usage?.promptTokens, 220);
  assert.equal(result.usage?.nativeUsage?.length, 2);
});

test("v6.2.6 duplicate provider call ids are rejected before a tool continuation or retry", async (t) => {
  const fixture = await registerTarget(target("protocol-duplicate"));
  const { runAgentRequest } = await import("@/lib/agent/providers");
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    count++;
    return sse([{ choices: [{ delta: { tool_calls: [0, 1].map((index) => ({ index, id: "duplicate", type: "function",
      function: { name: "protocol_fixture_noop", arguments: "{}" } })) } }] }]);
  });
  await assert.rejects(runAgentRequest({ ...request(fixture.id, "Use a tool"), enableTools: true }, "Fixture"), /Duplicate replay/);
  assert.equal(count, 1);
});

test("v6.2.5 durable attribution excludes local cache reuse and old logs from native billing", async () => {
  const { appendChatLog, readChatLogs, getObservabilityPaths } = await import("@/lib/agent/log-store");
  const { buildInteractionCacheAttribution } = await import("@/features/agent/interaction-cache");
  const usage = normalizeAgentUsage(openaiUsage)!;
  const base = { kind: "chat" as const, targetId: "attribution-fixture", targetLabel: "Fixture", providerLabel: "Fixture", execution: "remote" as const,
    resolvedModel: "fixture", resolvedBaseUrl: "https://protocol.invalid", startedAt: "2026-09-21T00:00:00Z", completedAt: "2026-09-21T00:00:01Z",
    latencyMs: 1, ok: true, inputPreview: "fixture", outputPreview: "fixture", toolRunsCount: 0, usage };
  appendChatLog({ ...base, id: "native", cacheHit: false });
  appendChatLog({ ...base, id: "local-hit", cacheHit: true });
  appendChatLog({ ...base, id: "legacy", cacheHit: false, usage: { promptTokens: 100, completionTokens: 9, totalTokens: 109 } });
  const rows = readChatLogs({ targetId: base.targetId });
  assert.deepEqual(rows.map((row) => row.usageSource), ["provider-response", "local-response-cache", "unknown"]);
  assert.deepEqual(rows[1].usage, { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  assert.equal(rows[1].cachedResponseUsage?.nativeUsage?.[0].fields["prompt_tokens_details.cached_tokens"], 60);
  assert.equal(rows.reduce((sum, row) => sum + row.usage.totalTokens, 0), 218);
  assert.ok(readFileSync(getObservabilityPaths().chatLogFile, "utf8").includes("prompt_tokens_details.cached_tokens"));
  const attribution = buildInteractionCacheAttribution(rows);
  assert.equal(attribution.hits, 1);
  assert.equal(attribution.observedPromptTokensOnHits, 100);
  assert.deepEqual(attribution.nativeBilling.cachedInput, { observations: 1, tokens: 60 });
  assert.deepEqual(attribution.nativeBilling.cacheCreationInput, { observations: 1, tokens: 15 });
  assert.deepEqual(attribution.nativeBilling.fieldCoverage, {
    cachedInputReported: 1, cachedInputMissing: 0, cachedInputZero: 0,
    cacheCreationReported: 1, cacheCreationMissing: 0, cacheCreationZero: 0,
  });
  assert.equal(attribution.nativeBilling.observations, 1);
  assert.equal(attribution.nativeBilling.invoiceReconciled, false);
  assert.equal(attribution.nativeBilling.financialSavings, null);
  assert.notEqual(attribution.attributionDigest, buildInteractionCacheAttribution(rows.slice(1)).attributionDigest);
  assert.deepEqual(buildInteractionCacheAttribution(rows.slice(1)).nativeBilling.cachedInput, { observations: 0, tokens: null });
});

test("v6.2.5 legacy cached logs are normalized idempotently without rewriting history", async () => {
  const { getObservabilityPaths, readChatLogs } = await import("@/lib/agent/log-store");
  const file = getObservabilityPaths().chatLogFile;
  appendFileSync(file, JSON.stringify({ id: "legacy-hit", targetId: "legacy-cache-fixture", completedAt: "2026-09-21T00:00:01Z",
    cacheHit: true, usage: normalizeAgentUsage(openaiUsage) }) + "\n");
  const before = readFileSync(file, "utf8");
  const first = readChatLogs({ targetId: "legacy-cache-fixture" });
  assert.equal(first[0].usage.totalTokens, 0);
  assert.equal(first[0].cachedResponseUsage?.totalTokens, 109);
  assert.deepEqual(readChatLogs({ targetId: "legacy-cache-fixture" }), first);
  assert.equal(readFileSync(file, "utf8"), before);
});

const call = { role: "assistant", content: "", reasoning_content: "exact reasoning", tool_calls: [{ id: "a", type: "function", function: { name: "fixture", arguments: "{}" } }] };
const result = { role: "tool", content: "result", tool_call_id: "a" };

test("v6.2.6 replay rejects orphan, duplicate, non-adjacent and cross-format results", () => {
  for (const messages of [[result], [call, result, result], [call, { role: "user", content: "interruption" }, result],
    [call, { ...result, tool_call_id: "wrong" }], [call, result, call, result], [call],
    [{ ...call, tool_calls: [call.tool_calls[0], call.tool_calls[0]] }, result],
    [call, { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "wrong format" }] }]]) {
    assert.throws(() => prepareAgentReplay(messages), /replay/i);
  }
});

test("v6.2.6 compaction retains or drops whole parallel tool exchanges with original thinking", async () => {
  const parallel = { ...call, tool_calls: [...call.tool_calls, { ...call.tool_calls[0], id: "b" }] };
  const messages = [{ role: "user", content: "old" }, parallel, { ...result, tool_call_id: "b" }, result];
  assert.deepEqual(prepareAgentReplay(messages, { maxMessages: 2 }), messages.slice(1));
  assert.equal(prepareAgentReplay(messages, { tokenBudget: 1 })[0], parallel);
  const { buildProviderMessages } = await import("@/lib/agent/providers");
  const history = [...messages, ...Array.from({ length: 8 }, (_, index) => ({ role: "assistant", content: String(index) }))];
  const compacted = buildProviderMessages(history as AgentMessage[], "latest");
  assert.ok(!compacted.some((message) => (message as { tool_call_id?: string }).tool_call_id));
  assert.equal(compacted.at(-1)?.content, "latest");
  assert.throws(() => buildProviderMessages([result] as unknown as AgentMessage[], "latest"), /replay/i);
  assert.deepEqual(prepareAgentReplay([{ role: "system", content: "policy" }, ...messages], { maxMessages: 1 }),
    [{ role: "system", content: "policy" }, ...messages.slice(1)]);
  assert.throws(() => prepareAgentReplay([{ role: "user", content: "a" }, { role: "system", content: "late" }]), /system message/u);
});

test("v6.2.6 Anthropic signed blocks remain byte-for-byte adjacent through compaction", () => {
  const assistant = { role: "assistant", content: [{ type: "thinking", thinking: "opaque", signature: "signed" },
    { type: "redacted_thinking", data: "opaque-data" }, { type: "tool_use", id: "a", name: "fixture", input: {} }] };
  const user = { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "result" }, { type: "text", text: "Continue" }] };
  assert.deepEqual(prepareAgentReplay([{ role: "user", content: "old" }, assistant, user], { maxMessages: 1 }), [assistant, user]);
  assert.throws(() => prepareAgentReplay([assistant, { ...user, content: [...user.content].reverse() }]), /precede/i);
  assert.throws(() => prepareAgentReplay([assistant, { ...user, content: [user.content[0], user.content[0]] }]), /duplicate/i);
  assert.throws(() => prepareAgentReplay([{ ...assistant, content: [{ type: "thinking", thinking: "opaque" }, assistant.content[2]] }, user]), /Signed thinking/u);
  assert.throws(() => prepareAgentReplay([{ ...assistant, content: [{ type: "redacted_thinking", data: "" }, assistant.content[2]] }, user]), /Redacted thinking/u);
});

test("v6.2.7 incomplete tail trimming removes the whole cancelled exchange, never an orphan", () => {
  const prefix = [{ role: "user", content: "earlier" }, { role: "assistant", content: "completed" }];
  const partial = { ...call, tool_calls: [...call.tool_calls, { ...call.tool_calls[0], id: "b" }] };
  assert.deepEqual(prepareAgentReplay([...prefix, partial, result], { incompleteTail: "trim" }), prefix);
  assert.throws(() => prepareAgentReplay([...prefix, result], { incompleteTail: "trim" }), /orphan/i);
});

test("v6.2.4 direct streaming handler returns and persists native usage; local hits remain separate", async (t) => {
  const fixture = await registerTarget(target("protocol-direct"));
  const { handleAgentChatStreamPost } = await import("@/features/agent/chat-stream-application");
  const { readChatLogs } = await import("@/lib/agent/log-store");
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.equal(url, "https://protocol.invalid/v1/chat/completions");
    assert.equal(JSON.parse(String(init?.body)).stream, true);
    count++;
    return sse([{ choices: [{ delta: { content: "Direct fixture answer." } }] }, { choices: [], usage: openaiUsage }, { usage: {} }]);
  });
  for (let index = 0; index < 2; index++) {
    const response = await handleAgentChatStreamPost(httpRequest(request(fixture.id)));
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(events.at(-1).type, "done");
    const usage = index === 0 ? events.at(-1).usage : events.at(-1).cachedResponseUsage;
    assert.equal(usage.cachedInputTokens, 60);
    assert.equal(usage.cacheCreationInputTokens, 15);
    if (index > 0) assert.deepEqual(events.at(-1).usage, { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  }
  assert.equal(count, 1);
  const logs = readChatLogs({ targetId: fixture.id });
  assert.equal(logs.length, 2);
  assert.equal(logs[0].usageSource, "provider-response");
  assert.equal(logs[1].usageSource, "local-response-cache");
  assert.equal(logs[1].usage.totalTokens, 0);
  assert.equal(logs[1].cachedResponseUsage?.totalTokens, 109);
});

test("v6.2.6 both HTTP entry points reject malformed replay before fetching or cache lookup", async (t) => {
  const { handleAgentChatStreamPost } = await import("@/features/agent/chat-stream-application");
  const { handleAgentChatPost } = await import("@/features/agent/chat-application");
  t.mock.method(globalThis, "fetch", async () => { assert.fail("Invalid replay must not dispatch"); });
  const body = { ...request("protocol-direct"), messages: [call] as AgentMessage[] };
  for (const handle of [handleAgentChatStreamPost, handleAgentChatPost]) {
    const malformed = await handle(httpRequest(body));
    assert.equal(malformed.status, 400);
    assert.match((await malformed.json()).error, /incomplete replay tool exchange/i);
    const complete = { ...body, messages: [call, result] as unknown as AgentMessage[] };
    assert.equal((await handle(httpRequest(complete))).status, 422);
  }
});

test("v6.2.5 nonstream HTTP cache hits expose historical usage separately from new provider usage", async (t) => {
  const fixture = await registerTarget(target("protocol-nonstream-cache"));
  const { handleAgentChatPost } = await import("@/features/agent/chat-application");
  const { readChatLogs } = await import("@/lib/agent/log-store");
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    count++;
    return sse([{ choices: [{ delta: { content: "Fixture answer." } }], usage: openaiUsage }]);
  });
  const first = await (await handleAgentChatPost(httpRequest(request(fixture.id)))).json();
  const second = await (await handleAgentChatPost(httpRequest(request(fixture.id)))).json();
  assert.equal(first.usage.cachedInputTokens, 60);
  assert.equal(second.cacheHit, true);
  assert.equal(second.usage.totalTokens, 0);
  assert.equal(second.cachedResponseUsage.cachedInputTokens, 60);
  assert.equal(count, 1);
  assert.equal(readChatLogs({ targetId: fixture.id }).reduce((sum, row) => sum + row.usage.totalTokens, 0), 109);
});

test("v6.2.7 truncated upstream never becomes a successful turn or a local cache entry", async (t) => {
  const fixture = await registerTarget(target("protocol-truncated"));
  const { handleAgentChatStreamPost } = await import("@/features/agent/chat-stream-application");
  const { readChatLogs } = await import("@/lib/agent/log-store");
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    count++;
    return sse([{ choices: [{ delta: { content: "Partial" } }], usage: openaiUsage }], false);
  });
  for (let index = 0; index < 2; index++) {
    const response = await handleAgentChatStreamPost(httpRequest(request(fixture.id)));
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(events.at(-1).type, "error");
    assert.ok(!events.some((event) => event.type === "done"));
  }
  assert.equal(count, 2);
  assert.ok(readChatLogs({ targetId: fixture.id }).every((row) => !row.ok && row.usage.cachedInputTokens === 60));
});

test("v6.2.7 cancellation of direct HTTP stream aborts upstream and records failure", async (t) => {
  const fixture = await registerTarget(target("protocol-cancel"));
  const { handleAgentChatStreamPost } = await import("@/features/agent/chat-stream-application");
  const { readChatLogs } = await import("@/lib/agent/log-store");
  const abort = new AbortController();
  let upstreamAborted = false;
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n'));
      init?.signal?.addEventListener("abort", () => { upstreamAborted = true; controller.error(new DOMException("Cancelled", "AbortError")); }, { once: true });
    },
  })));
  const response = await handleAgentChatStreamPost(httpRequest(request(fixture.id), abort.signal));
  const reader = response.body!.getReader();
  await reader.read();
  abort.abort();
  while (!(await reader.read()).done) { /* Drain the error envelope. */ }
  assert.equal(upstreamAborted, true);
  assert.equal(readChatLogs({ targetId: fixture.id }).at(-1)?.ok, false);
});

test("v6.2.7 reload retains interrupted output for inspection but excludes it from replay", async (t) => {
  const { writeLocalAgentSessions, readLocalAgentSessions } = await import("@/features/agent/session-persistence");
  const storage = new Map<string, string>();
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    setItem: (key: string, value: string) => storage.set(key, value), getItem: (key: string) => storage.get(key),
  } } });
  t.after(() => { if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow); else Reflect.deleteProperty(globalThis, "window"); });
  const partial = applyAgentStreamEvent(pendingTurn(), { type: "delta", delta: "Partial output" }, "empty");
  const complete = applyAgentStreamEvent({ ...pendingTurn(), id: "complete" }, { type: "done", content: "Completed" }, "empty");
  const sessions = normalizeStoredSessions([{ id: "session", updatedAt: "2026-09-21T00:00:00Z", turns: [] }]);
  writeLocalAgentSessions([{ ...sessions[0], turns: [complete, partial] }]);
  const loaded = readLocalAgentSessions()[0].turns;
  assert.equal(loaded[1].completion, "interrupted");
  assert.equal(loaded[1].response, "Partial output");
  assert.deepEqual(flattenTurns(loaded).map((message) => message.content), ["Hello", "Completed"]);
  assert.deepEqual(flattenTurns([{ ...pendingTurn(), completion: undefined, response: "Legacy complete" }]).map((message) => message.content), ["Hello", "Legacy complete"]);
});

test("v6.2.7 client cancellation excludes partial output and ignores late events", async (t) => {
  const abort = new AbortController();
  let turn = pendingTurn();
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"type":"delta","delta":"Partial"}\n')); },
  })));
  await assert.rejects(streamAgentPrompt({ request: request("fixture"), signal: abort.signal, requestFailed: "Failed", onEvent(event) {
    turn = applyAgentStreamEvent(turn, event, "empty");
    if (event.type === "delta") abort.abort();
  } }), { name: "AbortError" });
  assert.equal(turn.completion, "cancelled");
  assert.deepEqual(flattenTurns([turn]), []);
  assert.equal(applyAgentStreamEvent(turn, { type: "done", content: "Late" }, "empty"), turn);
});

test("v6.2.7 client EOF needs done and accepts a final done without a newline", async (t) => {
  let turn = pendingTurn();
  t.mock.method(globalThis, "fetch", async () => new Response('{"type":"delta","delta":"Partial"}\n'));
  await assert.rejects(streamAgentPrompt({ request: request("fixture"), requestFailed: "Failed", onEvent(event) {
    turn = applyAgentStreamEvent(turn, event, "empty");
  } }), /without a completion/);
  assert.equal(turn.completion, "interrupted");
  assert.deepEqual(flattenTurns([turn]), []);
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => new Response('{"type":"done","content":"Complete"}'));
  turn = pendingTurn();
  await streamAgentPrompt({ request: request("fixture"), requestFailed: "Failed", onEvent(event) {
    turn = applyAgentStreamEvent(turn, event, "empty");
  } });
  assert.equal(turn.completion, "complete");
  assert.equal(flattenTurns([turn]).at(-1)?.content, "Complete");
});

test("v6.4 delegated tool cancellation prevents the next side effect and retry", async (t) => {
  const fixture = await registerTarget(target("protocol-abort"));
  const { runAgentRequest } = await import("@/lib/agent/providers");
  const abort = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    abort.abort();
    return sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "abort-call", type: "function",
      function: { name: "protocol_fixture_noop", arguments: "{}" } }] } }] }]);
  });
  await assert.rejects(runAgentRequest({ ...request(fixture.id, "Use a tool"), enableTools: true }, "Fixture", { signal: abort.signal }), { name: "AbortError" });
  assert.equal(calls, 1);
});
