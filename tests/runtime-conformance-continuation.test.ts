import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "runtime-conformance-continuation-"));
process.env.LOCAL_AGENT_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

function modelResponse(ids: string[] = ["test-model"]) {
  return new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }));
}

function chatResponse(content = "CONFORMANCE_OK", usage = { prompt_tokens: 3, completion_tokens: 2 }) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage }));
}

test("v6.5.5 absent exact model never reaches a paid chat endpoint", async (t) => {
  const { runOpenAiCompatibleConformance } = await import("@/features/runtime/openai-compatible-conformance");
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    return modelResponse(["another-model"]);
  });
  const report = await runOpenAiCompatibleConformance({ serverId: "absent", baseUrl: "http://127.0.0.1:12345", model: "test-model" });
  assert.equal(report.ok, false);
  assert.equal(report.checks.modelDiscovered, false);
  assert.deepEqual(urls, ["http://127.0.0.1:12345/v1/models"]);
  await assert.rejects(runOpenAiCompatibleConformance({ serverId: "empty", baseUrl: "http://127.0.0.1:12345", model: " " }), /Invalid conformance target identity/u);
  assert.equal(urls.length, 1);
});

test("v6.5.6 redirects and oversized responses fail before a chat request", async (t) => {
  const { runOpenAiCompatibleConformance } = await import("@/features/runtime/openai-compatible-conformance");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    calls += 1;
    assert.equal(init?.redirect, "manual");
    return new Response(null, { status: 302, headers: { location: "https://untrusted.example/models" } });
  });
  const redirected = await runOpenAiCompatibleConformance({ serverId: "redirect", baseUrl: "http://127.0.0.1:12345", model: "test-model", apiKey: "private-token" });
  assert.equal(redirected.ok, false);
  assert.match(redirected.error || "", /redirected/u);
  assert.equal(calls, 1);
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ data: [] }), { headers: { "content-length": "2000000" } }));
  const oversized = await runOpenAiCompatibleConformance({ serverId: "oversized", baseUrl: "http://127.0.0.1:12345", model: "test-model" });
  assert.equal(oversized.ok, false);
  assert.match(oversized.error || "", /size limit/u);
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => new Response("x".repeat(1024 * 1024 + 1)));
  const streamedOverflow = await runOpenAiCompatibleConformance({ serverId: "streamed-overflow", baseUrl: "http://127.0.0.1:12345", model: "test-model" });
  assert.equal(streamedOverflow.ok, false);
  assert.match(streamedOverflow.error || "", /size limit/u);
});

test("v6.5.7 upstream secrets never enter reports or the public read model", async (t) => {
  const { runOpenAiCompatibleConformance, readOpenAiCompatibleConformance } = await import("@/features/runtime/openai-compatible-conformance");
  const secret = "private-token-123";
  t.mock.method(globalThis, "fetch", async (url: string) => url.endsWith("/models")
    ? modelResponse() : new Response(JSON.stringify({ error: { message: `key ${secret} was rejected` } }), { status: 401 }));
  const report = await runOpenAiCompatibleConformance({ serverId: "secret", baseUrl: "http://127.0.0.1:12345/private-path", model: "test-model", apiKey: secret });
  assert.equal(report.ok, false);
  assert.doesNotMatch(JSON.stringify(report), /private-token-123/u);
  const evidence = readOpenAiCompatibleConformance();
  const stored = evidence.reports.find((entry) => entry.serverId === "secret");
  assert.equal(stored?.baseUrl, "http://127.0.0.1:12345");
  assert.doesNotMatch(JSON.stringify(evidence), /private-path|private-token-123/u);
  assert.doesNotMatch(readFileSync(path.join(dataDir, "openai-compatible-conformance.json"), "utf8"), /private-token-123/u);
});

test("v6.5.8 a bad baseline marker or usage prevents optional capability requests", async (t) => {
  const { runOpenAiCompatibleConformance } = await import("@/features/runtime/openai-compatible-conformance");
  let chats = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/models")) return modelResponse();
    chats += 1;
    return chatResponse("ALMOST_OK");
  });
  const wrongMarker = await runOpenAiCompatibleConformance({ serverId: "marker", baseUrl: "http://127.0.0.1:12345", model: "test-model", probeProfile: "structured-json" });
  assert.equal(wrongMarker.checks.responseMarker, false);
  assert.equal(wrongMarker.checks.structuredJson, false);
  assert.equal(chats, 1);
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async (url: string) => url.endsWith("/models")
    ? modelResponse() : chatResponse("CONFORMANCE_OK", { prompt_tokens: -1, completion_tokens: 2 }));
  const invalidUsage = await runOpenAiCompatibleConformance({ serverId: "usage", baseUrl: "http://127.0.0.1:12345", model: "test-model", probeProfile: "thinking" });
  assert.equal(invalidUsage.checks.usageShape, false);
  assert.equal(invalidUsage.checks.thinkingRequestAccepted, false);
});

test("v6.5.9 latest failing baseline revokes earlier passing readiness for the same server", async (t) => {
  const { runOpenAiCompatibleConformance, readOpenAiCompatibleConformance, conformanceEndpointDigest } = await import("@/features/runtime/openai-compatible-conformance");
  let baseline = "CONFORMANCE_OK";
  t.mock.method(globalThis, "fetch", async (url: string) => url.endsWith("/models") ? modelResponse() : chatResponse(baseline));
  const target = { serverId: "currentness", baseUrl: "http://127.0.0.1:12345", model: "test-model" };
  const first = await runOpenAiCompatibleConformance(target);
  assert.equal(first.ok, true);
  assert.equal(first.endpointDigest, conformanceEndpointDigest(`${target.baseUrl}/v1`));
  assert.notEqual(first.endpointDigest, conformanceEndpointDigest(`${target.baseUrl}/another-service`));
  baseline = "WRONG";
  assert.equal((await runOpenAiCompatibleConformance(target)).ok, false);
  const evidence = readOpenAiCompatibleConformance();
  assert.equal(evidence.latestBaselines.find((entry) => entry.serverId === target.serverId)?.ok, false);
  assert.notEqual(evidence.latestPassing?.serverId, target.serverId);

  baseline = "CONFORMANCE_OK";
  const old = await runOpenAiCompatibleConformance({ ...target, serverId: "stale-baseline" });
  assert.equal(old.ok, true);
  const file = path.join(dataDir, "openai-compatible-conformance.json");
  const { readDurableList } = await import("@/features/persistence/durable-list-store");
  const { replaceJsonFileDurably } = await import("@/features/persistence/durable-json-file");
  const reports = readDurableList<Awaited<ReturnType<typeof runOpenAiCompatibleConformance>>>(file,
    "runtime.openai-compatible-conformance.v1", "reports");
  replaceJsonFileDurably(file, { schemaVersion: "runtime.openai-compatible-conformance.v1", reports: reports.map((entry) =>
    entry.id === old.id ? { ...entry, generatedAt: new Date(Date.now() - 8 * 86_400_000).toISOString() } : entry) });
  assert.equal(readOpenAiCompatibleConformance().latestPassing, null);

  const { readRuntimeFleetConformanceEvidence } = await import("@/features/runtime/fleet-conformance");
  const fleetFile = path.join(dataDir, "runtime-fleet-conformance.json");
  const staleSnapshot = { id: "fleet-stale", generatedAt: new Date(Date.now() - 8 * 86_400_000).toISOString(),
    status: "pass" as const, servers: [], blockers: [] };
  replaceJsonFileDurably(fleetFile, { schemaVersion: "runtime.fleet-conformance.v1", snapshots: [staleSnapshot] });
  assert.equal(readRuntimeFleetConformanceEvidence().latestPassing, null);
  const freshSnapshot = { ...staleSnapshot, id: "fleet-fresh", generatedAt: new Date().toISOString() };
  replaceJsonFileDurably(fleetFile, { schemaVersion: "runtime.fleet-conformance.v1", snapshots: [freshSnapshot] });
  assert.equal(readRuntimeFleetConformanceEvidence().latestPassing?.id, "fleet-fresh");
});
