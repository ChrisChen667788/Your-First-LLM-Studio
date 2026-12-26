import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test, type TestContext } from "node:test";
import { NextRequest } from "next/server";
import type { ResolvedTarget } from "@/lib/agent/types";
import { buildPromptCacheRequestBinding } from "@/lib/agent/prompt-cache-binding";
import { createToolApprovalScope, matchesToolApprovalOwner } from "@/lib/agent/tool-approval-scope";
import { compactAgentContext } from "@/features/agent/context-compaction";
import { decideAgentRequestAdmission } from "@/features/agent/request-admission";
import { createEmbeddingSpaceDescriptor, summarizeEmbeddingMigration } from "@/features/retrieval/embedding-space-contract";

const directory = mkdtempSync(path.join(os.tmpdir(), "competitive-reconciliation-"));
const oldDirectory = process.env.LOCAL_AGENT_DATA_DIR;
process.env.LOCAL_AGENT_DATA_DIR = directory;
after(() => {
  rmSync(directory, { recursive: true, force: true });
  if (oldDirectory === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
  else process.env.LOCAL_AGENT_DATA_DIR = oldDirectory;
});

const target: ResolvedTarget = {
  id: "deepseek-api", label: "Fixture", providerLabel: "Fixture",
  transport: "openai-compatible", execution: "remote", description: "Local fixture only",
  modelEnv: "FIXTURE_MODEL", modelDefault: "deepseek-flash", baseUrlEnv: "FIXTURE_URL",
  baseUrlDefault: "https://fixture.invalid/v1", resolvedBaseUrl: "https://fixture.invalid/v1",
  resolvedModel: "deepseek-flash", resolvedApiKey: "fixture-not-a-real-key",
  supportsTools: true, recommendedContext: "4096", memoryProfile: "fixture", notes: [],
};

function clearEnvironment(t: TestContext, names: string[]) {
  for (const name of names) {
    const previous = process.env[name];
    process.env[name] = "";
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

test("review reconciliation: cache binds credential, exact model and prefix without exposing keys", () => {
  const input = { target, systemPrompt: "Keep project instructions", messages: [],
    providerProfile: "balanced" as const, thinkingMode: "standard" as const,
    contextWindow: 4096, toolsEnabled: false, retrievalEnabled: false };
  const original = buildPromptCacheRequestBinding(input)!;
  assert.deepEqual(buildPromptCacheRequestBinding(input), original);
  const otherAccount = buildPromptCacheRequestBinding({ ...input, target: { ...target, resolvedApiKey: "another-fixture-key" } })!;
  assert.notEqual(otherAccount.accountScopeDigest, original.accountScopeDigest);
  assert.notEqual(buildPromptCacheRequestBinding({ ...input, systemPrompt: "Changed" })!.promptPrefixDigest, original.promptPrefixDigest);
  assert.notEqual(buildPromptCacheRequestBinding({ ...input, target: { ...target, resolvedModel: "another-model" } })!.promptPrefixDigest, original.promptPrefixDigest);
  assert.doesNotMatch(JSON.stringify(original), /fixture-not-a-real-key/);
  assert.equal(buildPromptCacheRequestBinding({ ...input, target: { ...target, resolvedBaseUrl: "https://user:password@fixture.invalid" } }), null);
});

test("review reconciliation: approval scope separates credentials but is not authenticated identity", () => {
  const request = (cookie?: string) => new Request("http://localhost/api/agent/chat", {
    headers: { origin: "http://localhost", ...(cookie ? { cookie } : {}) },
  });
  const anonymous = createToolApprovalScope(request());
  const otherAnonymous = createToolApprovalScope(request());
  assert.equal(matchesToolApprovalOwner(anonymous, otherAnonymous), true);
  assert.notEqual(anonymous.traceId, otherAnonymous.traceId);
  assert.equal(matchesToolApprovalOwner(createToolApprovalScope(request("session=one")), createToolApprovalScope(request("session=two"))), false);
});

test("review reconciliation: local compaction retains input and does not bill provider tokens", async () => {
  const result = await compactAgentContext({
    messages: [{ role: "user", content: "old ".repeat(2500) }, { role: "assistant", content: "old reply" }],
    currentInput: "Keep this turn", contextWindow: 1024,
  });
  assert.equal(result.receipt.strategy, "atomic-prefix-trim");
  assert.equal(result.receipt.providerBilledTokens, 0);
  assert.equal(result.receipt.retainedMessages, result.messages.length + 1);
  assert.ok(result.receipt.droppedMessages > 0);
});

test("review reconciliation: local admission is text-only and bounded, not vendor Decisions", () => {
  assert.equal(decideAgentRequestAdmission({ target, modalities: ["image"] }).ok, false);
  const long = decideAgentRequestAdmission({ target, decodeProfile: "long", maxOutputTokens: 16385 });
  assert.equal(long.ok, false);
  assert.equal(long.outputTokenLimit, 16384);
  assert.equal(long.timeoutMs, 180000);
});

test("review reconciliation: middleware denies cross-site, wrong Host and declared oversized bodies", async (t) => {
  clearEnvironment(t, ["FIRST_LLM_TRUSTED_ORIGINS"]);
  const { middleware } = await import("../middleware");
  const request = (headers: Record<string, string>) => new NextRequest("http://localhost/api/agent/tool/decision", {
    method: "POST", headers: { host: "localhost", origin: "http://localhost", ...headers },
  });
  assert.equal((await middleware(request({ "sec-fetch-site": "cross-site" }))).status, 403);
  assert.equal((await middleware(request({ host: "elsewhere.invalid" }))).status, 400);
  assert.equal((await middleware(request({ origin: "https://elsewhere.invalid" }))).status, 403);
  assert.equal((await middleware(request({ "content-length": String(8 * 1024 * 1024 + 1) }))).status, 413);
  assert.equal((await middleware(request({}))).headers.get("x-middleware-next"), "1");
});

test("review reconciliation: Responses profiles reject incomplete output and require explicit overflow", async (t) => {
  const { runOpenAiCompatibleConformance } = await import("@/features/runtime/openai-compatible-conformance");
  let incomplete = false;
  let overflow = false;
  let emptyCatalog = false;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls += 1;
    if (url.endsWith("/models")) return Response.json({ data: emptyCatalog ? [] : [{ id: "fixture" }] });
    if (url.endsWith("/chat/completions")) return Response.json({ choices: [{ message: { content: "CONFORMANCE_OK" } }], usage: { prompt_tokens: 2, completion_tokens: 2 } });
    assert.ok(url.endsWith("/responses"));
    const body = JSON.parse(String(init?.body));
    assert.equal(body.truncation, "disabled");
    if (String(body.input).includes("START_OVERFLOW_")) {
      overflow = true;
      return Response.json({ error: { code: "context_length_exceeded" } }, { status: 400 });
    }
    return Response.json({ status: incomplete ? "incomplete" : "completed", output_text: "CONFORMANCE_OK", usage: { input_tokens: 2, output_tokens: 2 } });
  });
  const input = { serverId: "fixture", baseUrl: "http://127.0.0.1:12345", model: "fixture" };
  assert.equal((await runOpenAiCompatibleConformance({ ...input, probeProfile: "responses" })).ok, true);
  incomplete = true;
  assert.equal((await runOpenAiCompatibleConformance({ ...input, probeProfile: "responses" })).ok, false);
  incomplete = false;
  assert.equal((await runOpenAiCompatibleConformance({ ...input, probeProfile: "responses-overflow", contextWindow: 512 })).ok, true);
  assert.equal(overflow, true);
  emptyCatalog = true;
  const before = calls;
  assert.equal((await runOpenAiCompatibleConformance({ ...input, probeProfile: "responses" })).ok, false);
  assert.equal(calls, before + 1);
});

test("review reconciliation: hosted-search adapter separates citations and tool counts from tokens", async (t) => {
  const { requestDeepSeekHostedSearch } = await import("@/lib/agent/deepseek-responses");
  let completed = true;
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    assert.equal(init?.redirect, "error");
    return Response.json({ status: completed ? "completed" : "incomplete", output: [
      { type: "message", content: [{ type: "output_text", text: "Fixture answer", annotations: [
        { url: "https://example.com/source", title: "Source" }, { url: "https://example.com/?token=secret", title: "Unsafe" },
      ] }] },
    ], usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12, server_tool_use: { tool_search: 1, tool_fetch: 2 } } });
  });
  const input = { target, systemPrompt: "fixture", messages: [], currentInput: "fixture", maxOutputTokens: 64, timeoutMs: 1000, thinking: false };
  const result = await requestDeepSeekHostedSearch(input);
  assert.equal(result.usage.totalTokens, 12);
  assert.deepEqual(result.serverToolUse, { search: 1, fetch: 2, imageSearch: 0 });
  assert.equal(result.citations.length, 1);
  assert.doesNotMatch(result.content, /token=secret/);
  completed = false;
  await assert.rejects(requestDeepSeekHostedSearch(input), /did not complete/);
});

test("review reconciliation: embedding identity changes require corpus migration", () => {
  const input = { endpoint: "https://fixture.invalid/v1/embeddings", model: "embed", dimensions: 8, revision: "one" };
  const before = createEmbeddingSpaceDescriptor(input);
  const after = createEmbeddingSpaceDescriptor({ ...input, revision: "two" });
  assert.notEqual(before.digest, after.digest);
  assert.equal(summarizeEmbeddingMigration({ activeDigest: after.digest, totalRows: 4, activeRows: 3 }).status, "reindex-required");
  assert.equal(summarizeEmbeddingMigration({ activeDigest: after.digest, totalRows: 4, activeRows: 4 }).status, "ready");
});

test("review reconciliation: SWIFT preflight cannot authorize an executable worker", async (t) => {
  clearEnvironment(t, ["MODELSCOPE_SWIFT_CONTROL_HMAC_KEY", "MODELSCOPE_SWIFT_EXPECTED_PACKAGES", "MODELSCOPE_SWIFT_CHECKPOINT_PLUGIN_ALLOWLIST"]);
  const { preflightSwiftWorkerSafety } = await import("@/features/finetune/swift-worker-safety");
  const result = await preflightSwiftWorkerSafety({ restoredCheckpointPlugins: ["unapproved"], topology: { worldSize: 1, tensorParallel: 1, pipelineParallel: 1 } });
  assert.equal(result.ok, false);
  assert.equal(result.executable, false);
  assert.equal(result.workerSupport.executableWorkerPresent, false);
  assert.equal(result.checks.controlMessageVerified, false);
  assert.deepEqual(result.deniedPlugins, ["unapproved"]);
});

test("review reconciliation: package closure and owned cleanup remain non-executing plans", async () => {
  const api = await import("@/features/workflows/package-lineage");
  const ref = { packageId: "fixture", version: 1, digest: "a".repeat(64) };
  const lineage = { root: ref, packages: [{ ref, resources: [{ resourceId: "one", sourceDestinationId: "source" }] }], destinationBindings: [{ sourceDestinationId: "source", destinationId: "destination" }] };
  const compiled = api.compileWorkflowPackageLineage(lineage);
  assert.equal(compiled.executable, false);
  assert.throws(() => api.compileWorkflowPackageLineage({ ...lineage, destinationBindings: [] }), /No destination binding/);
  const issued = api.issueWorkflowInvocationGrant({ invocationId: "invocation", actorId: "actor", workspaceId: "workspace", lineage, scopes: ["invoke", "resource:create", "resource:cleanup-owned"] });
  const authorization = { token: issued.token, invocationId: "invocation", actorId: "actor", workspaceId: "workspace", closureDigest: compiled.closureDigest, destinationDigest: compiled.destinationDigest, scope: "invoke" as const };
  assert.equal(api.authorizeWorkflowInvocation(authorization), true);
  assert.equal(api.authorizeWorkflowInvocation({ ...authorization, actorId: "other" }), false);
  api.recordWorkflowInvocationResources({ grantId: issued.grant.id, invocationId: "invocation", resourceIds: ["owned"] });
  assert.equal(api.buildWorkflowInvocationCleanupPlan({ grantId: issued.grant.id, invocationId: "invocation", resourceIds: ["owned"] }).execution, "not-performed");
  assert.throws(() => api.buildWorkflowInvocationCleanupPlan({ grantId: issued.grant.id, invocationId: "invocation", resourceIds: ["unowned"] }), /unowned/);
  api.revokeWorkflowInvocationGrant(issued.grant.id);
  assert.equal(api.authorizeWorkflowInvocation(authorization), false);
});
