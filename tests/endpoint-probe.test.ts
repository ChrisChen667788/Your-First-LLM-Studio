import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { DELETE, POST } from "@/app/api/benchmarks/endpoints/route";
import {
  discoverUserManagedEndpoint,
  readUserManagedEndpoints,
  listUserManagedTargets,
} from "@/features/runtime/user-managed-endpoints";
import { probeLimits } from "@/features/benchmark/probe-limits";

const baseUrl = "http://127.0.0.1:20982/v1";
function request(body: unknown, origin = "http://localhost") {
  return new Request("http://localhost/api/benchmarks/endpoints", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "x-first-llm-operator-key": process.env.FIRST_LLM_OPERATOR_TOKEN || "test-only",
    },
    body: JSON.stringify(body),
  });
}

function scope(t: TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "studio-check-"));
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const state = {
    model: "a",
    answer: "7",
    finish: "stop",
    reported: "a",
    requests: 0,
    clipped: false,
    buffered: false,
    pause: undefined as Promise<void> | undefined,
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, "error");
    assert.ok(!new Headers(init.headers).has("x-first-llm-operator-key"));
    if (url === baseUrl + "/models") {
      const reply = Response.json({
        data: [
          { id: state.model },
          { id: "vector", type: "EMBEDDING" },
          { id: "ranking", type: "reranker" },
          { id: "remote", remote: true },
          { id: "voice", capabilities: ["audio"] },
          { id: "rank", capabilities: ["Reranker"] },
          { id: "vector2", capabilities: [" Embeddings "] },
        ],
      });
      await state.pause;
      return reply;
    }
    assert.equal(url, baseUrl + "/chat/completions");
    const payload = JSON.parse(init.body as string);
    assert.equal(payload.model, "a");
    assert.deepEqual(payload.messages, [{ role: "user", content: probeLimits.prompt }]);
    assert.ok([96, 512].includes(payload.max_tokens));
    state.requests++;
    const data = JSON.stringify({
      model: state.reported || undefined,
      measurement: { input_truncated: state.clipped },
      choices: [{ delta: { content: state.answer }, finish_reason: state.finish }],
    });
    return new Response("data: " + data + "\n\ndata: [DONE]\n\n", {
      headers: {
        "Content-Type": "text/event-stream",
        "x-studio-stream-source": state.buffered ? "buffered" : "upstream",
      },
    });
  });
  return state;
}

test("explicit local check accepts only a registered selection and a fixed task, never returns generated text", async (t) => {
  const state = scope(t);
  const catalog = await discoverUserManagedEndpoint(baseUrl);
  assert.deepEqual(catalog.models, ["a"]);
  assert.equal(catalog.excluded, 6);
  const initial = readUserManagedEndpoints();
  const body = { action: "check", model: "a", baseUrl, revision: initial[0].revision };
  const run = async () => (await (await POST(request(body))).json()).check;
  assert.equal((await POST(request({ ...body, prompt: "private" }))).status, 400);
  assert.equal((await POST(request({ ...body, model: "vector" }))).status, 409);
  assert.equal((await POST(request(body, "https://other.example"))).status, 400);
  assert.equal((await POST(request({ ...body, maxTokens: 513 }))).status, 400);
  assert.equal(state.requests, 0);
  assert.equal((await (await POST(request({ ...body, maxTokens: 512 }))).json()).check.status, "confirmed");
  assert.equal((await POST(request({ ...body, direct: true }))).status, 400);
  state.clipped = true;
  assert.equal((await run()).status, "incomplete");
  state.clipped = false;
  const ready = await run();
  assert.equal(ready.status, "confirmed");
  assert.equal(typeof ready.firstVisibleMs, "number");
  assert.ok(ready.generationMs >= ready.firstVisibleMs);
  assert.equal(ready.elapsedMs, ready.catalogMs + ready.generationMs);
  state.answer = "private reply";
  state.buffered = true;
  const other = await run();
  assert.equal(other.status, "unexpected");
  assert.equal(other.firstVisibleMs, null);
  assert.doesNotMatch(JSON.stringify(other), /private/);
  state.finish = "length";
  assert.equal((await run()).status, "limit");
  state.finish = "stop";
  state.answer = "7";
  state.reported = "";
  assert.equal((await run()).status, "unverified");
  state.reported = "other";
  assert.equal((await run()).status, "changed");
  state.model = "new";
  assert.equal((await POST(request(body))).status, 409);
  assert.equal(state.requests, 7);
  assert.deepEqual(readUserManagedEndpoints(), initial);
});

test("unchanged refresh retains its revision, stale disconnect and refresh cannot remove a newer selection", async (t) => {
  const state = scope(t);
  await discoverUserManagedEndpoint(baseUrl);
  const revision = readUserManagedEndpoints()[0].revision;
  await discoverUserManagedEndpoint(baseUrl);
  assert.equal(readUserManagedEndpoints()[0].revision, revision);
  state.model = "replacement";
  await discoverUserManagedEndpoint(baseUrl);
  for (const submit of [DELETE, POST]) assert.equal((await submit(request({ baseUrl, revision }))).status, 409);
  assert.equal(listUserManagedTargets()[0].modelDefault, "replacement");
});

test("two checks share a service limit and disconnect during discovery stops dispatch", async (t) => {
  const state = scope(t);
  await discoverUserManagedEndpoint(baseUrl);
  const revision = readUserManagedEndpoints()[0].revision;
  const body = { baseUrl, model: "a", action: "check", revision };
  let resume!: () => void;
  state.pause = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const flight = POST(request(body));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await (await POST(request(body))).json()).check.status, "busy");
  assert.equal((await DELETE(request({ baseUrl, revision }))).status, 200);
  resume();
  assert.equal((await flight).status, 409);
  assert.equal(state.requests, 0);
});
