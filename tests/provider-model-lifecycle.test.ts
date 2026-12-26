import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { agentTargets } from "@/lib/agent/catalog";
import type { ResolvedTarget } from "@/lib/agent/types";
import { clearProviderCapabilityCache, readProviderDiscoveryPolicy, resolveProviderCapabilityRoute } from "@/lib/agent/provider-capabilities";
import { assertProviderModelDispatch, effectiveModelCapabilities, readProviderModelContract } from "@/lib/agent/provider-model-lifecycle";
import { evaluateProviderRequestPolicy } from "@/lib/agent/provider-request-policy";
import { getBenchmarkTargetCapability } from "@/features/benchmark/model-capabilities";
import { readProviderCapabilityCatalog } from "@/features/providers/capability-application";
import { POST } from "@/app/api/providers/capabilities/route";
import { configuredProviderFallbackModels } from "@/lib/agent/providers";

function target(id = "deepseek-api", model = "deepseek-v4-pro", key = "account-a"): ResolvedTarget {
  return { ...agentTargets.find((entry) => entry.id === id)!, resolvedModel: model, resolvedBaseUrl: "https://provider.test/v1", resolvedApiKey: key };
}
const catalog = (models: string[]) => new Response(JSON.stringify({ data: models.map((id) => ({ id })) }));
beforeEach(clearProviderCapabilityCache);

test("fallback configuration is explicit, target-scoped and rejects malformed maps", () => {
  const previous = process.env.FIRST_LLM_PROVIDER_FALLBACK_MODELS;
  try {
    process.env.FIRST_LLM_PROVIDER_FALLBACK_MODELS = JSON.stringify({ "kimi-api": ["kimi-k3", " kimi-k3 "], "deepseek-api": [] });
    assert.deepEqual(configuredProviderFallbackModels(target("kimi-api", "kimi-k2.6")), ["kimi-k3"]);
    assert.deepEqual(configuredProviderFallbackModels(target()), []);
    assert.deepEqual(configuredProviderFallbackModels(target("anthropic-claude", "claude-fable-5")), []);
    for (const raw of ["null", "[]", "not-json", '{"kimi-api":"kimi-k3"}', '{"kimi-api":[null]}']) {
      process.env.FIRST_LLM_PROVIDER_FALLBACK_MODELS = raw;
      assert.throws(() => configuredProviderFallbackModels(target()), /must map target IDs/);
    }
  } finally { if (previous === undefined) delete process.env.FIRST_LLM_PROVIDER_FALLBACK_MODELS; else process.env.FIRST_LLM_PROVIDER_FALLBACK_MODELS = previous; }
});

test("v6.2.0 retired identities and temporary redirects are distinct from active models", () => {
  for (const model of ["kimi-k2.5", "kimi-latest", "moonshot-v1-auto", "kimi-k2-thinking-turbo"]) assert.equal(readProviderModelContract("kimi-api", model).status, "retired");
  const alias = readProviderModelContract("deepseek-api", "deepseek-v4-flash");
  assert.equal(alias.status, "redirect");
  assert.equal(alias.canonicalModel, "deepseek-flash");
  assert.equal(alias.modelVersion, "DeepSeek-V4.1-Flash");
  assert.equal(readProviderModelContract("deepseek-api", "deepseek-v4-pro").status, "active");
  assert.equal(readProviderModelContract("anthropic-claude", "claude-opus-4-7").status, "active");
  assert.equal(readProviderModelContract("kimi-api", "custom-account-model").status, "unreviewed");
  assert.ok(!readProviderDiscoveryPolicy("kimi-api")!.candidates.includes("kimi-k2.5"));
});

test("v6.2.1 discovery cache is scoped to credentials, endpoint and transport", async () => {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (_url, init) => { const key = new Headers(init?.headers).get("authorization") || ""; requests.push(key); return catalog(key.endsWith("account-a") ? ["deepseek-v4-pro"] : ["deepseek-flash"]); };
  const a = await resolveProviderCapabilityRoute({ target: target(), thinkingMode: "standard", fetchImpl });
  a.advertisedModels.push("corrupted");
  const b = await resolveProviderCapabilityRoute({ target: target("deepseek-api", "deepseek-v4-pro", "account-b"), thinkingMode: "standard", fetchImpl });
  const cached = await resolveProviderCapabilityRoute({ target: target(), thinkingMode: "standard", fetchImpl });
  assert.equal(requests.length, 2);
  assert.deepEqual(b.advertisedModels, ["deepseek-flash"]);
  assert.deepEqual(cached.advertisedModels, ["deepseek-v4-pro"]);
  assert.equal(b.target.resolvedModel, "deepseek-v4-pro");
  assert.equal(b.dispatchAllowed, false);
  await resolveProviderCapabilityRoute({ target: target(), thinkingMode: "standard", fetchImpl, freshProbe: true });
  assert.equal(requests.length, 3);
});

test("v6.2.1 malformed and oversized catalogs fail safely without poisoning cached state", async () => {
  for (const body of [JSON.stringify({ data: [null] }), "x".repeat(1_048_577)]) {
    const result = await resolveProviderCapabilityRoute({ target: target(), thinkingMode: "standard", freshProbe: true, fetchImpl: async () => new Response(body) });
    assert.equal(result.probed, false);
    assert.equal(result.fallbackTargets.length, 0);
    assert.equal(result.target.resolvedModel, "deepseek-v4-pro");
  }
  const result = await resolveProviderCapabilityRoute({ target: target(), thinkingMode: "standard", fetchImpl: async () => { throw new Error("credential-secret"); } });
  assert.ok(!result.warning?.includes("credential-secret"));
});

test("v6.2.1 Anthropic catalog uses protocol-specific authentication and refuses redirects", async () => {
  let calls = 0;
  const result = await resolveProviderCapabilityRoute({ target: { ...target("anthropic-claude", "claude-fable-5"), transport: "anthropic" }, thinkingMode: "standard", fetchImpl: async (_url, init) => {
    calls += 1;
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("x-api-key"), "account-a");
    assert.equal(headers.get("authorization"), null);
    assert.equal(init?.redirect, "error");
    return catalog(["claude-fable-5"]);
  } });
  assert.equal(calls, 1);
  assert.equal(result.probed, true);
});

test("v6.2.2 retired models cannot dispatch even when an account advertises them", async () => {
  const retired = target("kimi-api", "kimi-k2.5");
  assert.throws(() => assertProviderModelDispatch(retired), /retired/);
  const route = await resolveProviderCapabilityRoute({ target: retired, thinkingMode: "standard", fetchImpl: async () => catalog(["kimi-k2.5", "kimi-k3"]) });
  assert.equal(route.dispatchAllowed, false);
  assert.equal(route.target.resolvedModel, "kimi-k2.5");
  assert.deepEqual(route.migrationCandidates, ["kimi-k3"]);
  assert.equal(route.fallbackTargets.length, 0);
});

test("v6.2.2 only explicit, advertised and compatible candidates enter the fallback chain", async () => {
  const route = await resolveProviderCapabilityRoute({ target: target(), thinkingMode: "standard", candidateModels: ["deepseek-chat", "deepseek-v4-flash", "not-advertised"], fetchImpl: async () => catalog(["deepseek-v4-pro", "deepseek-chat", "deepseek-v4-flash", "deepseek-flash"]) });
  assert.equal(route.target.resolvedModel, "deepseek-v4-pro");
  assert.deepEqual(route.fallbackTargets.map((entry) => entry.resolvedModel), ["deepseek-v4-flash"]);
  assert.throws(() => assertProviderModelDispatch({ ...target("anthropic-claude", "claude-fable-5"), resolvedBaseUrl: "https://api.anthropic.com/v1", transport: "openai-compatible" }), /transport/);
  assert.doesNotThrow(() => assertProviderModelDispatch(target("anthropic-claude", "claude-opus-4-7")));
  assert.throws(() => assertProviderModelDispatch(target("anthropic-claude", "claude-opus-4-20250514")), /retired/);
});

test("v6.2.3 native modality remains gated by exact model and executable evidence", () => {
  const m2 = readProviderModelContract("minimax-m3", "MiniMax-M2.7");
  const m3 = readProviderModelContract("minimax-m3", "MiniMax-M3");
  assert.equal(m2.vendorCapabilities.vision, false);
  assert.equal(m3.vendorCapabilities.vision, true);
  assert.equal(effectiveModelCapabilities(m3).vision, "probe-required");
  assert.throws(() => assertProviderModelDispatch(target("minimax-m3", "MiniMax-M3"), { vision: true }), /verified vision/);
  const capability = getBenchmarkTargetCapability({ ...target("minimax-m3", "MiniMax-M3"), modelDefault: "MiniMax-M3" });
  assert.deepEqual(capability.modelModalities, ["text", "image", "video"]);
  assert.deepEqual(capability.effectiveModalities, ["text"]);
  const result = readProviderCapabilityCatalog();
  assert.equal(result.policy.automaticModelMigration, false);
  assert.equal(result.policy.accountIsolatedCache, true);
  assert.ok(result.targets.every((entry) => !JSON.stringify(entry).includes("resolvedApiKey")));
});

test("v6.4 catalog-only model identities fail before dispatch", () => {
  for (const [id, model] of [
    ["anthropic-claude", "claude-opus-5-5"],
    ["anthropic-claude", "claude-sonnet-5-5"],
    ["minimax-m3", "MiniMax-M3.1-Flash-Preview"],
    ["kimi-api", "kimi-for-coding"],
    ["glm-api", "glm-5.3"],
  ]) {
    assert.throws(() => assertProviderModelDispatch(target(id, model)), /Catalog-only model/);
  }
  assert.doesNotThrow(() => assertProviderModelDispatch(target("minimax-m3", "MiniMax-M3")));
});

test("v6.4 exact request policy and fallback candidates respect request requirements", async () => {
  const unsupported = evaluateProviderRequestPolicy({ targetId: "anthropic-claude", model: "claude-opus-5-5",
    transport: "anthropic", thinking: true, toolChoice: "required" });
  assert.equal(unsupported.allowed, false);
  assert.ok(unsupported.blockers.some((blocker) => blocker.includes("force a tool")));
  const route = await resolveProviderCapabilityRoute({ target: target("minimax-m3", "MiniMax-M3"),
    thinkingMode: "standard", required: { vision: true }, candidateModels: ["MiniMax-M2.7", "MiniMax-M3.1-Flash-Preview"],
    fetchImpl: async () => catalog(["MiniMax-M3", "MiniMax-M2.7", "MiniMax-M3.1-Flash-Preview"]) });
  assert.equal(route.dispatchAllowed, false);
  assert.deepEqual(route.fallbackTargets, []);
});

test("catalog probes require operator authority and reject invalid input before any remote request", async () => {
  const previous = process.env.FIRST_LLM_OPERATOR_TOKEN;
  process.env.FIRST_LLM_OPERATOR_TOKEN = "local-test-operator";
  try {
    const request = (body: unknown, token?: string) => new Request("http://127.0.0.1/api/providers/capabilities", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    assert.equal((await POST(request({ targetId: "kimi-api" }))).status, 401);
    for (const body of [null, [], { targetId: "kimi-api", thinkingMode: "wrong" }, { targetId: "kimi-api", unknown: true }]) assert.equal((await POST(request(body, "local-test-operator"))).status, 400);
  } finally { if (previous === undefined) delete process.env.FIRST_LLM_OPERATOR_TOKEN; else process.env.FIRST_LLM_OPERATOR_TOKEN = previous; }
});
