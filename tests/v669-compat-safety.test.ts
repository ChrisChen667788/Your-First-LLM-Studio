import releaseState from "../release-state.json";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { after, test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { artifactUrl, hubCredentialOrigin, isPublicArtifactAddress, readArtifactHttp, requiresArtifactProxy, resolveArtifactAddress } from "@/features/models/artifact-http";
import { messagesVersion, validateMessagesWire } from "@/lib/agent/anthropic-wire";

const directory = mkdtempSync(path.join(os.tmpdir(), "compat-safety-"));
process.env.LOCAL_AGENT_DATA_DIR = directory;
// Transport fixtures only: allow our mock hub and reserved .invalid names through the proxy preflight.
process.env.no_proxy = [process.env.no_proxy || process.env.NO_PROXY, ".invalid", "huggingface.co"].filter(Boolean).join(",");
const noNetwork = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Unexpected external request in offline test."); };
after(() => { globalThis.fetch = noNetwork; rmSync(directory, { recursive: true, force: true }); });

async function mockTarget(t: TestContext, id: string, model: string, base: string) {
  const { agentTargets } = await import("@/lib/agent/catalog");
  const target = agentTargets.find(target => target.id === id)!;
  const previous = { ...target };
  Object.assign(target, { baseUrlEnv: "", baseUrlDefault: base, modelEnv: "", modelDefault: model, apiKeyEnv: "OFFLINE_V669_KEY" });
  process.env.OFFLINE_V669_KEY = "offline-fixture";
  t.after(() => { Object.assign(target, previous); delete process.env.OFFLINE_V669_KEY; });
}

test("v6.6.5 native model discovery and Messages share the selected version; incompatible sampling never reaches inference", async t => {
  await mockTarget(t, "anthropic-claude", "claude-sonnet-4-6", "https://api.anthropic.com/v1");
  const { runAgentRequest } = await import("@/lib/agent/providers");
  let calls = 0;
  const discoveryVersions: (string | null)[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get("anthropic-version"), "2026-10-21");
    if (url === "https://api.anthropic.com/v1/models") {
      discoveryVersions.push(new Headers(init.headers).get("anthropic-version"));
      return Response.json({ data: [{ id: "claude-sonnet-4-6" }] });
    }
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    calls++;
    assert.equal("temperature" in JSON.parse(String(init.body)), false);
    return Response.json({ content: [{ type: "text", text: "ok" }] });
  });
  process.env.FIRST_LLM_ANTHROPIC_API_VERSION = "2026-10-21";
  t.after(() => { delete process.env.FIRST_LLM_ANTHROPIC_API_VERSION; });
  const body = { input: "hello", targetId: "anthropic-claude", messages: [] };
  assert.equal((await runAgentRequest(body, "fixture")).content, "ok");
  await assert.rejects(runAgentRequest({ ...body, temperature: 1 }, "fixture"), /sampling overrides/);
  assert.equal(calls, 1);
  assert.deepEqual(discoveryVersions, ["2026-10-21"]);
  assert.equal(messagesVersion("https://compatible.invalid"), "2023-06-01");
  process.env.FIRST_LLM_ANTHROPIC_API_VERSION = "typo";
  assert.throws(() => messagesVersion("https://api.anthropic.com"), /Unsupported/);
});

test("v6.6.5 role-specific document/citation restrictions preserve legal signed and nested blocks", () => {
  const document = { type: "document" }, cited = { type: "text", citations: [{}] };
  const check = (role: string, content: unknown[]) => validateMessagesWire("2026-10-21", { messages: [{ role, content }] });
  assert.throws(() => check("assistant", [document]), /documents/);
  assert.throws(() => check("user", [{ type: "search_result", content: [cited] }]), /citations/);
  assert.doesNotThrow(() => check("assistant", [cited, { type: "thinking", signature: "fixture" }, { type: "web_fetch_tool_result", content: document }]));
  for (const key of ["top_k", "top_p", "temperature"]) {
    assert.throws(() => validateMessagesWire("2026-10-21", { [key]: 0 }), /sampling/);
    assert.doesNotThrow(() => validateMessagesWire("2023-06-01", { [key]: 0 }));
  }
});

test("v6.6.6 account-restricted K2 cannot fall through failed/absent discovery; new IDs do not silently migrate", async () => {
  const { resolveProviderCapabilityRoute } = await import("@/lib/agent/provider-capabilities");
  const { assertProviderModelDispatch } = await import("@/lib/agent/provider-model-lifecycle");
  const { agentTargets } = await import("@/lib/agent/catalog");
  const target = { ...agentTargets.find(t => t.id === "kimi-api")!, resolvedApiKey: "fixture", resolvedModel: "kimi-k2.6", resolvedBaseUrl: "https://kimi.invalid/v1" };
  for (const [status, models, allowed] of [[200, ["kimi-k2.6"], true], [503, [], false], [200, ["kimi-k3"], false]] as const) {
    const route = await resolveProviderCapabilityRoute({ target, thinkingMode: "standard", fetchImpl: async () => Response.json({ data: models.map(id => ({ id })) }, { status }) });
    assert.equal(route.dispatchAllowed, allowed);
    assert.equal(route.target.resolvedModel, "kimi-k2.6");
  }
  for (const [id, model] of [["kimi-api", "kimi-k3.1-pro"], ["kimi-api", "kimi-k3.1-pro-highspeed"],
    ["minimax-m3", "MiniMax-M3.1-Flash"], ["anthropic-claude", "claude-haiku-5-5"]]) {
    assert.throws(() => assertProviderModelDispatch({ ...target, id, resolvedModel: model }), /Catalog-only/);
  }
  assert.throws(() => assertProviderModelDispatch({ ...target, id: "minimax-m3", resolvedModel: "MiniMax-M2.7", transport: "anthropic" }), /transport/);
  assert.doesNotThrow(() => assertProviderModelDispatch({ ...target, id: "minimax-m3", resolvedModel: "MiniMax-M2.7" }));
});

test("workspace commands start in the selected directory without a configured login shell", async t => {
  const { runWorkspaceTool } = await import("@/lib/agent/server-tools");
  const previous = process.env.SHELL;
  t.after(() => {
    if (previous === undefined) delete process.env.SHELL;
    else process.env.SHELL = previous;
  });
  process.env.SHELL = "/nonexistent/login-shell";
  const result = await runWorkspaceTool("execute_command", { command: "pwd", cwd: "tests" });
  const output = JSON.parse(result.output);
  assert.equal(output.status, "ok");
  assert.equal(output.exitCode, 0);
  assert.equal(output.stdout.trim(), path.resolve("tests"));
});

test("v6.6.7 cancellation of real delegated npm child suppresses its delayed write and next tool round", async t => {
  await mockTarget(t, "anthropic-claude", "claude-sonnet-4-6", "https://api.anthropic.com");
  const { runAgentRequest } = await import("@/lib/agent/providers");
  mkdirSync("output", { recursive: true });
  const cwd = mkdtempSync(path.resolve("output", "cancel-fixture-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ scripts: { test: "node child.cjs" } }));
  writeFileSync(path.join(cwd, "child.cjs"), "const fs=require('fs'); fs.writeFileSync('ready',String(process.pid)); setTimeout(()=>fs.writeFileSync('late','yes'),800);");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "claude-sonnet-4-6" }] });
    calls++;
    return Response.json({ content: [{ type: "tool_use", id: "cmd", name: "execute_command", input: { command: "npm test --silent", cwd: path.relative(process.cwd(), cwd) } }] });
  });
  const controller = new AbortController();
  const result = runAgentRequest({ targetId: "anthropic-claude", input: "Use a tool", messages: [], enableTools: true }, "fixture", { signal: controller.signal });
  const rejection = assert.rejects(result, { name: "AbortError" });
  try {
    for (let i = 0; i < 200 && !existsSync(path.join(cwd, "ready")); i++) await delay(25);
    assert.ok(existsSync(path.join(cwd, "ready")), "actual child started");
  } finally { controller.abort(); await rejection; }
  await delay(900);
  assert.equal(existsSync(path.join(cwd, "late")), false);
  assert.equal(calls, 1);
});

test("v6.6.7 human approval pauses the batch; abort revokes the token before any protected write", async t => {
  await mockTarget(t, "anthropic-claude", "claude-sonnet-4-6", "https://api.anthropic.com");
  const { runAgentRequest } = await import("@/lib/agent/providers");
  const { runWorkspaceTool } = await import("@/lib/agent/server-tools");
  const args = { command: "mkdir output/v669-must-not-run" };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "claude-sonnet-4-6" }] });
    calls++;
    return Response.json({ content: [1, 2].map(i => ({ type: "tool_use", id: String(i), name: "execute_command", input: args })) });
  });
  const controller = new AbortController();
  const result = await runAgentRequest({ targetId: "anthropic-claude", input: "Use a tool", messages: [], enableTools: true }, "fixture", { signal: controller.signal });
  assert.equal(result.toolRuns.length, 1);
  assert.equal(calls, 1);
  const token = JSON.parse(result.toolRuns[0].output).confirmationToken;
  assert.ok(token);
  controller.abort();
  const replay = await runWorkspaceTool("execute_command", { ...args, confirmationToken: token });
  assert.match(replay.output, /Invalid or expired/);
  const { runAgentToolDecision } = await import("@/features/agent/tool-decision-application");
  await assert.rejects(runAgentToolDecision({ targetId: "anthropic-claude", toolName: "execute_command",
    input: args, confirmationToken: token, action: "approve" }), /expired, cancelled/);
});

test("v6.6.6 an old local answer cannot bypass an unavailable K2 account catalog", async t => {
  await mockTarget(t, "kimi-api", "kimi-k2.6", "https://account.invalid/v1");
  const { savePromptCache } = await import("@/lib/agent/cache-store");
  const { handleAgentChatPost } = await import("@/features/agent/chat-application");
  const body = { targetId: "kimi-api", input: "hello", messages: [], providerProfile: "speed" as const, thinkingMode: "standard" as const, contextWindow: 8192 };
  savePromptCache({ ...body, resolvedModel: "kimi-k2.6", retrievalEnabled: false, content: "cached fixture" });
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => { urls.push(String(url)); return new Response(null, { status: 503 }); });
  const response = await handleAgentChatPost(new Request("http://localhost/api/agent/chat", { method: "POST", body: JSON.stringify(body) }));
  assert.equal(response.ok, false);
  assert.match(await response.text(), /account-restricted/);
  assert.deepEqual(urls, ["https://account.invalid/v1/models"]);
});

test("v6.6.8 special ranges, alternate literal spellings, credentials and mixed DNS sets are rejected", async () => {
  for (const ip of ["0.3.4.5", "10.1.2.3", "100.64.0.1", "100.127.255.255", "169.254.169.254", "127.0.0.1", "172.31.0.1", "224.1.1.1",
    "::1", "::ffff:127.0.0.1", "fc01::1", "fe80::1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1"]) {
    assert.equal(isPublicArtifactAddress(ip), false, ip);
  }
  for (const url of ["http://2130706433/", "http://0x7f000001/", "http://[::ffff:7f00:1]/", "file:///tmp/file", "https://user:pass@example.com/"]) assert.throws(() => artifactUrl(url));
  assert.equal(isPublicArtifactAddress("8.8.8.8"), true);
  assert.equal(isPublicArtifactAddress("2606:4700:4700::1111"), true);
  const url = artifactUrl("https://download.invalid/");
  await assert.rejects(resolveArtifactAddress(url, AbortSignal.timeout(1000), async () => [{ address: "8.8.8.8" }, { address: "::1" }]), /DNS/);
  const controller = new AbortController();
  const stalled = resolveArtifactAddress(url, controller.signal, () => new Promise(() => {}));
  controller.abort();
  await assert.rejects(stalled, /cancelled/);
});

async function localServer(t: TestContext, handler: import("node:http").RequestListener) {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); return new Promise<void>(resolve => server.close(() => resolve())); });
  return "http://127.0.0.1:" + (server.address() as { port: number }).port;
}

test("v6.6.8 socket uses the checked address, not a second resolution; next redirect is revalidated", async t => {
  let host = "", lookups = 0, hits = 0;
  const origin = await localServer(t, (req, res) => { hits++; host = req.headers.host!; res.writeHead(302, { location: "/next" }); res.end(); });
  const fakeHost = origin.replace("127.0.0.1", "rebinding.invalid");
  await assert.rejects(readArtifactHttp(fakeHost, { source: "url", maxBytes: 32, signal: AbortSignal.timeout(2000) }, {
    resolve: async (url, signal) => ++lookups === 1 ? "127.0.0.1" : resolveArtifactAddress(url, signal, async () => [{ address: "169.254.169.254" }]),
  }), /DNS/);
  assert.equal(host, new URL(fakeHost).host);
  assert.equal(lookups, 2); assert.equal(hits, 1);
});

test("v6.6.8 a required outbound proxy is never silently bypassed, including on redirected hosts", async t => {
  const env = { HTTPS_PROXY: "http://proxy.invalid", NO_PROXY: "huggingface.co:443,.allowed.invalid" };
  assert.equal(requiresArtifactProxy(new URL("https://huggingface.co/file"), env), false);
  assert.equal(requiresArtifactProxy(new URL("https://huggingface.co:8443/file"), env), true);
  assert.equal(requiresArtifactProxy(new URL("https://huggingface.co.attacker.invalid"), env), true);
  assert.equal(requiresArtifactProxy(new URL("https://cdn.allowed.invalid/file"), env), false);
  const previous = process.env.https_proxy;
  process.env.https_proxy = "http://proxy.invalid";
  const excluded = process.env.no_proxy;
  process.env.no_proxy = "huggingface.co";
  t.after(() => {
    if (previous === undefined) delete process.env.https_proxy; else process.env.https_proxy = previous;
    process.env.no_proxy = excluded;
  });
  let visits = 0;
  await assert.rejects(readArtifactHttp("https://huggingface.co/file", { source: "url", signal: AbortSignal.timeout(2000), maxBytes: 64 }, {
    resolve: async () => "8.8.8.8", open: async () => {
      visits++;
      return Object.assign(Readable.from([]), { statusCode: 302, headers: { location: "https://cdn.invalid/" } }) as unknown as IncomingMessage;
    },
  }), /requires an outbound proxy/);
  assert.equal(visits, 1);
});

test("v6.6.9 cross-origin redirects permanently strip authorization, forbid downgrade and bound hops", async () => {
  const start = "https://huggingface.co/file", seen: boolean[] = [];
  const opts = { source: "hugging-face", token: "offline-fixture", maxBytes: 16, signal: AbortSignal.timeout(2000) };
  const res = (location?: string) => Object.assign(Readable.from(location ? [] : [Buffer.from("ok")]), {
    statusCode: location ? 302 : 200, headers: location ? { location } : {},
  }) as unknown as IncomingMessage;
  const result = await readArtifactHttp(start, opts, { resolve: async () => "8.8.8.8",
    open: async (_url, _address, headers) => {
      seen.push(!!headers.authorization);
      return res([ "https://cdn.invalid/f", start ][seen.length - 1]);
    },
  });
  assert.equal(result.bytes.toString(), "ok"); assert.deepEqual(seen, [true, false, false]);
  assert.equal(hubCredentialOrigin("hugging-face", new URL("https://huggingface.co.attacker.invalid")), false);
  for (const location of ["http://huggingface.co/file", "https://100.64.0.1/file", "/again"]) {
    await assert.rejects(readArtifactHttp(start, opts, { resolve: async () => "8.8.8.8", open: async () => res(location) }));
  }
});

test("v6.6.9 acquisition validates ranges before append and resumes a real loopback transfer to verified SHA", async t => {
  const data = Buffer.alloc(70000, 7);
  let bad = false;
  const origin = await localServer(t, (req, res) => {
    assert.equal(req.headers.authorization, undefined);
    const start = Number(req.headers.range!.match(/^bytes=(\d+)/)![1]);
    const end = Math.min(data.length, start + 65536) - 1;
    res.writeHead(206, { "content-range": `bytes ${bad ? 1 : start}-${end}/${data.length}`, etag: '"fixture"' });
    res.end(data.subarray(start, end + 1));
  });
  assert.throws(() => artifactUrl(origin), /Non-public/);
  process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN = origin;
  t.after(() => { delete process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN; });
  const { createModelAcquisitionJob, runModelAcquisitionTransferStep, updateModelAcquisitionJob } = await import("@/features/models/model-acquisition");
  const destination = path.join(directory, "model-downloads", "artifact.bin");
  const expectedSha256 = createHash("sha256").update(data).digest("hex");
  const job = createModelAcquisitionJob({ source: "url", modelId: "fixture", destination, artifactUrl: origin, expectedSha256 });
  const step = { jobId: job.id, chunkBytes: 65536 };
  assert.equal((await runModelAcquisitionTransferStep(step)).bytesDownloaded, 65536);
  bad = true;
  await assert.rejects(runModelAcquisitionTransferStep(step), /range/);
  assert.equal(readFileSync(destination + ".part").length, 65536);
  bad = false; updateModelAcquisitionJob({ jobId: job.id, action: "resume" });
  assert.equal((await runModelAcquisitionTransferStep(step)).verifiedSha256, expectedSha256);
  assert.deepEqual(readFileSync(destination), data);
});

test("v6.6.9 chunked oversized bodies fail without content-length", async t => {
  const origin = await localServer(t, (_req, res) => { res.write("12345678"); res.end("9"); });
  process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN = origin;
  t.after(() => { delete process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN; });
  await assert.rejects(readArtifactHttp(origin, { source: "url", maxBytes: 8, signal: AbortSignal.timeout(1000) }), /budget/);
});

test("five contiguous source milestones preserve public release and local evidence boundaries", async () => {
  const train = await import("@/features/experiments/release-train");
  const end = train.RELEASE_TRAIN_MILESTONES.findIndex(entry => entry.version === "v6.6.9") + 1;
  assert.equal(end, 410); // The November 2 validation record counted 410 through v6.6.9.
  assert.equal(train.RELEASE_TRAIN_MILESTONES[419]?.version, "v6.6.19");
  const batch = train.RELEASE_TRAIN_MILESTONES.slice(end - 5, end);
  assert.deepEqual(batch.map(entry => entry.version), ["v6.6.5", "v6.6.6", "v6.6.7", "v6.6.8", "v6.6.9"]);
  assert.equal(train.RELEASE_TRAIN_ACTIVE_VERSION, releaseState.activeMilestone);
  for (const entry of batch) {
    assert.equal(entry.status, "evidence-needed");
    assert.ok(entry.acceptance.some(line => line.includes("HOLD") && line.includes("BLOCKED")));
    for (const file of [...entry.scope, ...entry.evidence]) assert.ok(existsSync(file), file);
  }
  for (const file of ["docs/README.md", "docs/development-roadmap.md", "docs/next-10-release-train.md"]) {
    assert.ok(readFileSync(file, "utf8").includes("v6.6.5-v6.6.9-compat-safety-2026-11-02.md"), file);
  }
});
