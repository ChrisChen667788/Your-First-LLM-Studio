import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, before, beforeEach } from "node:test";
import type { AgentTarget, ResolvedTarget } from "@/lib/agent/types";

const directory = mkdtempSync(path.join(os.tmpdir(), "first-llm-connection-lifecycle-"));
const priorDirectory = process.env.LOCAL_AGENT_DATA_DIR;
const priorKey = process.env.CONNECTION_LIFECYCLE_TEST_API_KEY;
const realFetch = globalThis.fetch;
process.env.LOCAL_AGENT_DATA_DIR = directory;
process.env.CONNECTION_LIFECYCLE_TEST_API_KEY = "fixture-only-key";
globalThis.fetch = async () => { throw new Error("Unmocked network access is forbidden."); };
let fixture: AgentTarget;
let original: AgentTarget;

before(async () => {
  const { agentTargets } = await import("@/lib/agent/catalog");
  fixture = agentTargets.find((entry) => entry.id === "deepseek-api")!;
  original = { ...fixture };
  Object.assign(fixture, {
    modelEnv: "", baseUrlEnv: "", apiKeyEnv: "CONNECTION_LIFECYCLE_TEST_API_KEY",
    baseUrlDefault: "https://connection.invalid/v1", modelDefault: "deepseek-v4-pro",
  });
});

beforeEach(async () => {
  fixture.modelDefault = "deepseek-v4-pro";
  const { clearProviderCapabilityCache } = await import("@/lib/agent/provider-capabilities");
  clearProviderCapabilityCache();
});

after(() => {
  Object.assign(fixture, original);
  globalThis.fetch = realFetch;
  if (priorDirectory === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
  else process.env.LOCAL_AGENT_DATA_DIR = priorDirectory;
  if (priorKey === undefined) delete process.env.CONNECTION_LIFECYCLE_TEST_API_KEY;
  else process.env.CONNECTION_LIFECYCLE_TEST_API_KEY = priorKey;
  rmSync(directory, { recursive: true, force: true });
});

function catalog(models: string[], hasMore = false) {
  return Response.json({ data: models.map((id) => ({ id })), has_more: hasMore });
}

function probeReply(init?: RequestInit) {
  const body = JSON.parse(String(init?.body));
  assert.equal(body.model, fixture.modelDefault);
  return Response.json({ choices: [{ message: body.tools
    ? { tool_calls: [{ id: "fixture-call", function: { name: "list_files", arguments: "{}" } }] }
    : { content: "CHAT_OK" } }] });
}

test("retired connection checks skip every remote request and persist useful failed stages", async (t) => {
  fixture.modelDefault = "deepseek-chat";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("Must not dispatch retired model"); });
  const { runRemoteConnectionCheck } = await import("@/lib/agent/connection-check");
  const result = await runRemoteConnectionCheck(fixture.id, { mode: "full", evidencePurpose: "release-probe" });
  assert.equal(calls, 0);
  assert.equal(result.ok, false);
  assert.deepEqual(result.stages.map((stage) => stage.id), ["models", "chat", "tool_calls"]);
  assert.ok(result.stages.every((stage) => !stage.ok && /retired/.test(stage.summary)));
  assert.match(result.stages[1].summary, /skipped/);
  assert.match(result.stages[2].summary, /skipped/);
  const { readConnectionCheckLogs, getObservabilityPaths } = await import("@/lib/agent/log-store");
  const logs = readConnectionCheckLogs({ targetId: fixture.id });
  assert.equal(logs.at(-1)?.evidencePurpose, "release-probe");
  assert.deepEqual(logs.at(-1)?.stages, JSON.parse(JSON.stringify(result.stages)));
  assert.ok(!readFileSync(getObservabilityPaths().connectionCheckFile, "utf8").includes("fixture-only-key"));
});

for (const mode of ["quick", "full"] as const) {
  test(`${mode} check blocks chat and tools when complete catalog omits configured model`, async (t) => {
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
      calls.push(url);
      return catalog(["deepseek-flash"]);
    });
    const { runRemoteConnectionCheck } = await import("@/lib/agent/connection-check");
    const result = await runRemoteConnectionCheck(fixture.id, { mode, log: false });
    assert.deepEqual(calls, ["https://connection.invalid/v1/models"]);
    assert.equal(result.ok, false);
    assert.equal(result.resolvedModel, "deepseek-v4-pro");
    assert.equal(result.stages.length, mode === "full" ? 3 : 2);
    assert.ok(result.stages.every((stage) => !stage.ok));
    assert.match(result.stages[0].summary, /absent/);
    assert.ok(result.stages.slice(1).every((stage) => /skipped/.test(stage.summary)));
  });
}

test("connection checks force fresh bounded discovery and never use a cached positive catalog", async (t) => {
  const { resolveProviderCapabilityRoute } = await import("@/lib/agent/provider-capabilities");
  const resolved: ResolvedTarget = { ...fixture, resolvedModel: fixture.modelDefault,
    resolvedBaseUrl: fixture.baseUrlDefault, resolvedApiKey: "fixture-only-key" };
  const cached = await resolveProviderCapabilityRoute({ target: resolved, thinkingMode: "standard", fetchImpl: async () => catalog([fixture.modelDefault]) });
  assert.equal(cached.dispatchAllowed, true);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls++;
    assert.equal(url, "https://connection.invalid/v1/models");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.ok(init?.signal);
    return catalog([]);
  });
  const { runRemoteConnectionCheck } = await import("@/lib/agent/connection-check");
  const result = await runRemoteConnectionCheck(fixture.id, { mode: "quick", log: false });
  assert.equal(calls, 1);
  assert.equal(result.ok, false);
  assert.match(result.stages[1].summary, /skipped/);
});

const unavailableCatalogs: Array<[string, () => Response]> = [
  ["failed", () => { throw new Error("do-not-leak-secret"); }],
  ["HTTP failure", () => new Response("do-not-leak-secret", { status: 403 })],
  ["partial", () => catalog(["deepseek-flash"], true)],
  ["malformed", () => Response.json({ data: [null] })],
  ["oversized", () => new Response("x".repeat(1_048_577))],
];

for (const [label, response] of unavailableCatalogs) {
  test(`${label} discovery preserves configured-only probes without claiming discovery success`, async (t) => {
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.endsWith("/models")) return response();
      assert.equal(url, "https://connection.invalid/v1/chat/completions");
      return probeReply(init);
    });
    const { runRemoteConnectionCheck } = await import("@/lib/agent/connection-check");
    const result = await runRemoteConnectionCheck(fixture.id, { mode: "full", log: false });
    assert.equal(calls.length, 3);
    assert.equal(calls.filter((url) => url.endsWith("/models")).length, 1);
    assert.deepEqual(result.stages.map((stage) => stage.ok), [false, true, true]);
    assert.equal(result.ok, false);
    assert.match(result.stages[0].summary, /configured model deepseek-v4-pro; no fallback/);
    assert.ok(!JSON.stringify(result).includes("do-not-leak-secret"));
  });
}

test("successful full check probes only configured model and does not execute returned tools", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls++;
    if (url.endsWith("/models")) return catalog(["deepseek-flash", fixture.modelDefault]);
    assert.equal(url, "https://connection.invalid/v1/chat/completions");
    return probeReply(init);
  });
  const { runRemoteConnectionCheck } = await import("@/lib/agent/connection-check");
  const result = await runRemoteConnectionCheck(fixture.id, { mode: "full", log: false });
  assert.equal(calls, 3);
  assert.equal(result.ok, true);
  assert.equal(result.resolvedModel, "deepseek-v4-pro");
  assert.deepEqual(result.stages.map((stage) => stage.ok), [true, true, true]);
});
