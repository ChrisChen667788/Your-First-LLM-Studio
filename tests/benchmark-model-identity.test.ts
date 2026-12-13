import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("discovery, inference, history and checkpoint reuse distinguish Q4/Q5 behind one model alias", async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "evaluation-variants-"));
  const prior = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = directory;
  t.after(() => {
    if (prior === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = prior;
    rmSync(directory, { recursive: true, force: true });
  });
  const alias = "研究组/Example-30B-A3B";
  const wireModel = "loaded-instance-24";
  let quantization = "Q4_K_M";
  let acknowledged = true;
  const requests: Array<{ model: string }> = [];
  const ref = () => `/mock/lab/Example-30B-A3B-${quantization}`;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).endsWith("/v1/models")) return Response.json({ data: [
      { id: alias, repo: ref(), repo_id: "org/Example-30B-A3B", source_path: ref(), quantization },
    ] });
    assert.ok(String(url).endsWith("/v1/chat/completions/stream"));
    requests.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ type: "done", model: wireModel, repo: ref(), quantization, content: "两项", finish_reason: "stop",
      ...(acknowledged && {effective_context_window: 8192, effective_thinking_mode: "standard"}),
    }) + "\n");
  });

  const { syncDiscoveredLocalTargetsFromGateway } = await import("@/lib/agent/server-targets");
  const { runBenchmarkResultGroup } = await import("@/features/benchmark/run-result-group");
  const { createBenchmarkRunRequestContext, initializeBenchmarkRunRequestProgress } = await import("@/features/benchmark/run-request-context");
  const { sameBenchmarkVariant } = await import("@/features/benchmark/model-identity");
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { readBenchmarkStudioHistory } = await import("@/features/benchmark/history-application");
  const { computeComparisonsToLast } = await import("@/features/benchmark/run-results");

  async function run(runId: string) {
    const catalog = await syncDiscoveredLocalTargetsFromGateway();
    const target = catalog.find((item) => item.modelDefault === alias);
    assert.ok(target);
    const context = createBenchmarkRunRequestContext({ body: {
      targetIds: [target.id], prompt: "多少项？", contextWindow: 65536, runs: 1, thinkingMode: "thinking",
    }, runId });
    assert.ok(!("error" in context));
    initializeBenchmarkRunRequestProgress(context);
    const result = await runBenchmarkResultGroup({
      ...context, target, mode: { providerProfile: context.requestedProviderProfile, thinkingMode: context.requestedThinkingMode },
      comparisonLocalContextWindow: null,
    });
    assert.equal(result.okRuns, 1);
    assert.equal(result.modelIdentity?.requestedContextWindow, 65536);
    assert.equal(result.modelIdentity?.requestedThinkingMode, "thinking");
    assert.equal(result.modelIdentity?.requestedModel, alias);
    assert.equal(result.modelIdentity?.actualModel, wireModel);
    return result;
  }

  const a = await run("same-run");
  assert.equal(a.modelIdentity?.actualQuantization, "Q4_K_M");
  assert.equal(a.modelIdentity?.effectiveThinkingMode, "standard");
  assert.equal(a.modelIdentity?.effectiveContextWindow, 8192);
  assert.equal((await run("same-run")).samples[0].resumedFromCheckpoint, true);
  assert.equal(requests.length, 1);

  const workload = { prompt: "多少项？", benchmarkMode: "prompt" as const };
  appendBenchmarkLog({ ...workload, kind: "benchmark", id: "old", ok: true, runs: 1, contextWindow: 32768, results: [a], generatedAt: "2026-11-01T00:00:00Z" });
  quantization = "Q5_K_M";
  acknowledged = false;
  const b = await run("same-run");
  assert.equal(requests.length, 2);
  assert.deepEqual(requests.map(({ model }) => model), [alias, alias]);
  assert.equal(b.samples[0].resumedFromCheckpoint, undefined);
  assert.equal(b.modelIdentity?.effectiveContextWindow, null);
  assert.equal(b.modelIdentity?.effectiveThinkingMode, null);
  assert.notEqual(a.modelIdentity?.variantKey, b.modelIdentity?.variantKey);
  assert.ok(!sameBenchmarkVariant(a, b));
  assert.equal(computeComparisonsToLast([b], 32768, workload)[0].previousGeneratedAt, undefined);
  assert.equal(computeComparisonsToLast([a], 32768, workload)[0].previousGeneratedAt, "2026-11-01T00:00:00Z");
  appendBenchmarkLog({ ...workload, kind: "benchmark", id: "new", ok: true, runs: 1, contextWindow: 32768, results: [b], generatedAt: "2026-11-02T00:00:00Z" });
  const history = readBenchmarkStudioHistory().benchmarkHistory;
  assert.deepEqual(history.map(row => row.results[0].modelIdentity?.actualQuantization), ["Q5_K_M", "Q4_K_M"]);
  assert.ok(!JSON.stringify(history).includes("/mock/lab/"));
});
