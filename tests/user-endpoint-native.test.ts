import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { POST } from "@/app/api/benchmarks/endpoints/route";
import { resolveEvaluationTarget } from "@/features/benchmark/evaluation-targets";
import { runUserManagedChat } from "@/features/runtime/user-managed-chat";
import { catalogService } from "@/features/runtime/user-managed-catalog";
import {
  discoverUserManagedEndpoint, EndpointRefreshConflict, listUserManagedTargets, readUserManagedEndpoints,
} from "@/features/runtime/user-managed-endpoints";

async function service(t: TestContext) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "first-llm-catalog-"));
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = directory;
  const calls: string[] = [];
  const requests: Record<string,unknown>[] = [];
  const fixture = {
    catalog: [] as object[], native: [] as object[], nativeStatus: 200,
    chat: {} as Record<string, unknown>, receivedCredentials: false,
  };
  const server = createServer(async (req, res) => {
    calls.push(req.method + " " + req.url);
    if (req.headers["x-first-llm-operator-key"] || req.headers.authorization) fixture.receivedCredentials = true;
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: fixture.catalog }));
    if (req.url === "/api/tags" || req.url === "/api/v1/models") {
      res.statusCode = fixture.nativeStatus;
      return res.end(JSON.stringify({ models: fixture.native }));
    }
    if (req.url !== "/v1/chat/completions") { res.statusCode = 404; return res.end(); }
    let data = "";
    for await (const chunk of req) data += chunk;
    requests.push(JSON.parse(data));
    const frame = {
      model: JSON.parse(data).model, choices: [{ delta: { content: "yes" }, finish_reason: "stop" }],
      ...fixture.chat,
    };
    res.setHeader("Content-type", "text/event-stream");
    res.end("data: " + JSON.stringify(frame) + "\n\ndata: [DONE]\n\n");
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/v1";
  const current = () => resolveEvaluationTarget(listUserManagedTargets()[0], "standard");
  const chat = (target = current()) =>
    runUserManagedChat({ target, messages: [{ role: "user", content: "local test only" }], maxTokens: 5 });
  return { fixture, calls, base, current, chat, requests };
}

test("Ollama uses native digests and excludes hosted and embedding models before a prompt can be sent", async t => {
  const { fixture, base, current, calls, chat } = await service(t);
  assert.equal(catalogService("http://127.0.0.1:11434/v1", undefined), "ollama");
  const model = "tiny:latest";
  const tag = {
    name: model, model, size: 123456, digest: "a".repeat(64),
    details: { parameter_size: "752.39M", quantization_level: "Q8_0", context_length: 262144 },
  };
  fixture.catalog = [model, "online", "renamed", "embed", "hidden:cloud", "unmatched"].map(id => ({ id }));
  fixture.native = [tag, { model: "online", remote_host: "remote.example.org" },
    { model: "renamed", remote_model: "hosted" }, { model: "hidden:cloud" },
    { model: "embed", capabilities: ["embedding"] }];
  const res = await POST(new Request("http://localhost/api/benchmarks/endpoints", {
    method: "POST", headers: { "content-type": "application/json",
      "x-first-llm-operator-key": process.env.FIRST_LLM_OPERATOR_TOKEN || "test-only" },
    body: JSON.stringify({ baseUrl: base, service: "ollama" }),
  }));
  assert.equal(res.status, 200);
  const { discovered } = await res.json();
  assert.equal(discovered.excluded, 5);
  assert.deepEqual(discovered.models, [model]);
  assert.deepEqual(calls, ["GET /v1/models", "GET /api/tags"]);
  assert.equal(fixture.receivedCredentials, false);
  const target = current();
  assert.equal(target.parameterScale, "752.39M");
  assert.equal(target.quantizationLabel, "Q8_0");
  assert.equal(target.artifactRevision, tag.digest);
  const response = await chat();
  assert.equal(response.content, "yes");
  assert.equal(response.runtimeEvidence.actualQuantization, undefined);
  assert.equal(response.runtimeEvidence.actualArtifactRevision, undefined);
  assert.equal(response.runtimeEvidence.effectiveContextWindow, undefined);
  tag.digest = "b".repeat(64);
  await assert.rejects(chat(target), EndpointRefreshConflict);
  assert.equal(calls.filter(c => c.startsWith("POST")).length, 1);
  await discoverUserManagedEndpoint(base);
  assert.notEqual(current().id, target.id);
  assert.equal(current().artifactRevision, tag.digest);
  fixture.native = [{ ...tag, remote_host: "remote.example.org" }];
  await assert.rejects(chat(), EndpointRefreshConflict);
  assert.equal(calls.filter(c => c.startsWith("POST")).length, 1);
});

test("LM Studio separates loaded context and supported maximum, selects the exact variant and invalidates stale pins", async t => {
  const { fixture, base, current, calls, chat } = await service(t);
  assert.equal(catalogService("http://127.0.0.1:1234/v1", undefined), "lm-studio");
  const model = {
    key: "publisher/mixture", type: "llm", quantization: { name: "Q4_K_M" },
    variants: ["publisher/mixture@q4_k_m", "publisher/mixture@q5_k_m"],
    selected_variant: "publisher/mixture@q4_k_m", max_context_length: 262144,
    params_string: "26B-A4B", size_bytes: 16_000_000_000, loaded_instances: [{ id: "chat-A", config: { context_length: 8192 } }],
  };
  fixture.native = [model, { key: "embed", type: "embedding" }];
  fixture.catalog = [{ id: "chat-A" }, { id: "embed" }, { id: "publisher/mixture@q5_k_m" }];
  const discovery = await discoverUserManagedEndpoint(base, "lm-studio");
  assert.deepEqual(discovery.models, ["chat-A"]);
  assert.equal(discovery.artifacts![0].loadedContext, 8192);
  assert.equal(discovery.artifacts![0].maxContext, 262144);
  assert.equal(discovery.artifacts![0].selectedVariant, model.selected_variant);
  assert.equal(current().artifactRevision, undefined);
  assert.equal(current().sourceRepoId, undefined);
  assert.equal(current().parameterScale, "26B-A4B");
  assert.deepEqual(calls, ["GET /v1/models", "GET /api/v1/models"]);
  const target = current();
  model.loaded_instances[0].config.context_length = 4096;
  await assert.rejects(chat(), EndpointRefreshConflict);
  await discoverUserManagedEndpoint(base);
  assert.notEqual(current().id, target.id);
  model.selected_variant = "publisher/mixture@q5_k_m";
  model.quantization.name = "Q5_K_M";
  await assert.rejects(chat(), EndpointRefreshConflict);
  assert.ok(calls.every(c => !c.startsWith("POST")));
  await discoverUserManagedEndpoint(base);
  assert.equal(current().quantizationLabel, "Q5_K_M");
  assert.equal((await chat()).runtimeEvidence.effectiveContextWindow, undefined);
});

test("an empty catalog is not a network error, and native failures or duplicate aliases preserve the last good selection", async t => {
  const { fixture, calls, base, current } = await service(t);
  const first = await discoverUserManagedEndpoint(base, "lm-studio");
  assert.deepEqual(first.models, []);
  assert.deepEqual(calls, ["GET /v1/models"]);
  fixture.catalog = [{ id: "small" }];
  fixture.native = [{ key: "small", type: "llm", loaded_instances: [] }];
  await discoverUserManagedEndpoint(base);
  const good = current();
  fixture.nativeStatus = 401;
  await assert.rejects(discoverUserManagedEndpoint(base), /own authentication/);
  assert.deepEqual(current(), good);
  fixture.nativeStatus = 200;
  fixture.native.push({ key: "other", type: "llm", loaded_instances: [{ id: "small" }] });
  await assert.rejects(discoverUserManagedEndpoint(base), /Ambiguous native/);
  assert.deepEqual(current(), good);
  fixture.catalog = [];
  await discoverUserManagedEndpoint(base);
  assert.deepEqual(listUserManagedTargets(), []);
  assert.equal(readUserManagedEndpoints()[0].artifacts, undefined);
  const previous = calls.length;
  await assert.rejects(discoverUserManagedEndpoint(base, "unknown"), /protocol/);
  assert.equal(calls.length, previous);
});

test("a compatible endpoint declaring artifact metadata must match its catalog at dispatch and response", async t => {
  const { fixture, calls, base, chat } = await service(t);
  const row = { id: "tiny", quantization: "Q4", artifact_revision: "a".repeat(64) };
  fixture.catalog = [row];
  await discoverUserManagedEndpoint(base, "compatible");
  row.quantization = "Q6";
  await assert.rejects(chat(), EndpointRefreshConflict);
  assert.ok(!calls.some(c => c.startsWith("POST")));
  await discoverUserManagedEndpoint(base);
  fixture.chat = { quantization: "Q4" };
  await assert.rejects(chat(), /differs from the selected/);
  fixture.chat = { artifact_revision: "b".repeat(64) };
  await assert.rejects(chat(), /differs from the selected/);
  fixture.chat = { quantization: "Q6", artifact_revision: row.artifact_revision };
  const reply = await chat();
  assert.equal(reply.runtimeEvidence.actualArtifactRevision, row.artifact_revision);
  assert.equal(reply.runtimeEvidence.actualQuantization, "Q6");
});

test("a standard native Ollama benchmark requests a visible answer and never claims an unreported mode", async t => {
  const { fixture, base, current, requests } = await service(t);
  const model = "tiny:latest";
  fixture.catalog=[{id:model}];
  fixture.native=[{model,name:model,digest:"b".repeat(64),size:16}];
  await discoverUserManagedEndpoint(base,"ollama");
  const {runBenchmarkSample}=await import("@/features/benchmark/run-sample-orchestration");
  for (const mode of ["standard","thinking"] as const) {
    const reply=await runBenchmarkSample(current(),4096,256,"Private fixture","balanced",{
      personalOutputBudget:true,singleAttempt:true,thinkingMode:mode,
    });
    assert.equal(reply.ok,true);
    assert.equal(reply.runtimeEvidence?.effectiveThinkingMode,undefined);
  }
  assert.deepEqual(requests.map(r=>r.reasoning_effort),["none",undefined]);
});
