import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("official run API preserves the requested or recorded target before launching any worker", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "official-target-"));
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = root;
  const launchedTargets: string[] = [];
  const launchArgs: string[][] = [];
  const spawn = t.mock.method(
    childProcess,
    "spawn",
    (_command: string, args: string[]) => {
      launchArgs.push(args);
      launchedTargets.push(args[args.indexOf("--target-id") + 1]);
      return { pid: 123, unref() {} };
    },
  );
  syncBuiltinESMExports();
  t.after(() => {
    spawn.mock.restore();
    syncBuiltinESMExports();
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
    rmSync(root, { recursive: true, force: true });
  });
  const { POST } = await import("@/app/api/benchmarks/official-runs/route");
  const { createBenchmarkProgress, failBenchmarkProgress } =
    await import("@/lib/agent/benchmark-progress-store");
  const { appendExperimentEvent } =
    await import("@/features/experiments/timeline-service");
  const post = (body: Record<string, unknown>) =>
    POST(
      new Request("http://localhost/api/benchmarks/official-runs", {
        method: "POST",
        headers: {
          "x-first-llm-operator-key":
            process.env.FIRST_LLM_OPERATOR_TOKEN || "",
        },
        body: JSON.stringify(body),
      }),
    );
  const defaultTarget = "local-qwen35-0.8b-4bit";
  const candidate = "local-qwen35-4b-4bit";
  const logDir = path.join(root, "official-benchmark-runs");

  for (const targetId of ["wrong-4b", "local-qwen3-0.6b", "local-qwen3-4b-4bit", "", null, 4]) {
    const rejected = await post({ action: "start", targetId });
    assert.equal(rejected.status, 400);
    assert.match(
      (await rejected.json()).error,
      /unsupported official benchmark target/i,
    );
  }
  assert.equal(existsSync(logDir), false);
  assert.deepEqual(launchedTargets, []);
  assert.equal((await post({ action: "start" })).status, 202);
  assert.equal(
    (await post({ action: "start", targetId: candidate })).status,
    202,
  );
  assert.deepEqual(launchedTargets, [defaultTarget, candidate]);

  const runId = "math500-full-candidate";
  createBenchmarkProgress({
    runId,
    totalGroups: 1,
    totalSamples: 500,
    pendingGroups: [
      {
        key: candidate + ":balanced:standard",
        targetLabel: "Local",
        providerProfile: "balanced",
        thinkingMode: "standard",
      },
    ],
  });
  failBenchmarkProgress(
    runId,
    "fixture: interrupted before the first group started",
  );
  const initialFiles = readdirSync(logDir).sort();
  const mismatch = await post({
    action: "resume",
    runId,
    targetId: defaultTarget,
  });
  assert.equal(mismatch.status, 400);
  assert.match(
    (await mismatch.json()).error,
    /belongs to local-qwen35-4b-4bit/,
  );
  assert.deepEqual(launchedTargets, [defaultTarget, candidate]);
  assert.deepEqual(readdirSync(logDir).sort(), initialFiles);
  assert.equal((await post({ action: "resume", runId })).status, 202);
  assert.equal(
    (await post({ action: "resume", runId, targetId: candidate })).status,
    202,
  );

  const { validateLegacyResumeRequest } = await import("@/features/benchmark/official-run-service");
  const { runBenchmarkResultGroup } = await import("@/features/benchmark/run-result-group");
  const { getEvaluationTarget } = await import("@/features/benchmark/evaluation-targets");
  const { sameBenchmarkVariant } = await import("@/features/benchmark/model-identity");
  const { persistBenchmarkSampleCheckpoint } = await import("@/features/benchmark/run-sample-checkpoint");
  const task = { workloadId: "math-500-qualified", workloadLabel: "Math", itemId: "item-1", sampleRun: 1, contextWindow: 8192, maxTokens: 512, prompt: "1+1" };
  const sample = { ok: true, run: 1, outputText: "2", firstTokenLatencyMs: 5, latencyMs: 100, completionTokens: 1, totalTokens: 4, tokenThroughputTps: 10,
    evaluation: { status: "scored" as const, evaluatorId: "fixture", evaluatorVersion: "1", configId: "1", rationale: "correct" } };
  persistBenchmarkSampleCheckpoint({ runId, groupKey: candidate + ":balanced:standard", task, sample });
  const legacyResume = await post({ action: "resume", runId });
  assert.equal(legacyResume.status, 400);
  assert.match((await legacyResume.json()).error, /1 条检查点/);
  assert.equal((await post({ action: "resume", runId, reuseUnverifiedLegacy: true })).status, 202);
  assert.ok(launchArgs.at(-1)?.includes("--reuse-unverified-legacy"));
  const officialRequest = { benchmarkMode: "dataset" as const, datasetId: "math-500-qualified",
    datasetSampleLimit: 500, runs: 1, contextWindow: 8192, providerProfile: "balanced" as const, thinkingMode: "standard" as const,
    targetIds: [candidate], reuseUnverifiedLegacy: true };
  assert.equal(validateLegacyResumeRequest(runId, officialRequest), undefined);
  assert.match(validateLegacyResumeRequest(runId, { ...officialRequest, contextWindow: 4096 })!, /fixed controls/);
  assert.match(validateLegacyResumeRequest(runId, { ...officialRequest, targetIds: [defaultTarget] })!, /different target/);
  const target = getEvaluationTarget(candidate)!;
  const calls: string[] = [];
  const fetch = t.mock.method(globalThis, "fetch", async (_url, init) => {
    calls.push(JSON.parse(String(init.body)).messages.at(-1).content);
    return new Response(JSON.stringify({ type: "done", model: candidate, content: "new answer", finish_reason: "stop" }) + "\n");
  });
  const oldGroup = candidate + ":balanced:standard";
  const changed = { ...task, itemId: "item-2", sampleRun: 2 };
  persistBenchmarkSampleCheckpoint({ runId, groupKey: oldGroup, task: changed, sample });
  const result = await runBenchmarkResultGroup({ runId, target, reuseUnverifiedLegacy: true,
    mode: { providerProfile: "balanced", thinkingMode: "standard" }, profileModes: [], profileBatchScope: "full-suite", contextWindow: 8192,
    resolvedPlan: { benchmarkMode: "dataset", prompt: "math", items: [] },
    plannedTasks: [task, { ...changed, maxTokens: 256, prompt: "2+2" }, { ...task, itemId: "item-3", sampleRun: 3, prompt: "3+3" }], remoteComparisonTasks: [], comparisonLocalContextWindow: null,
  });
  assert.deepEqual(calls, ["2+2", "3+3"]);
  assert.equal(result.samples[0].resumedFromCheckpoint, true);
  assert.equal(result.samples[0].legacyIdentityUnverified, true);
  assert.equal(result.samples[0].runtimeEvidence, undefined);
  assert.equal(result.modelIdentity?.legacyUnverifiedSamples, 1);
  assert.equal(result.modelIdentity?.actualModel, null);
  assert.equal(sameBenchmarkVariant(result, result), false);
  fetch.mock.restore();
  failBenchmarkProgress(runId, "Stopped after checking legacy recovery.");

  const interruptedId = "math500-full-interrupted";
  createBenchmarkProgress({
    runId: interruptedId,
    totalGroups: 1,
    totalSamples: 500,
  });
  failBenchmarkProgress(
    interruptedId,
    "fixture: interrupted inside the active group",
  );
  assert.equal(
    (
      await post({
        action: "resume",
        runId: interruptedId,
        targetId: candidate,
      })
    ).status,
    400,
  );
  assert.equal(existsSync(path.join(logDir, interruptedId + ".log")), false);
  appendExperimentEvent({
    kind: "benchmark",
    status: "started",
    relatedId: interruptedId,
    title: "Benchmark run started",
    summary: "fixture",
    targetIds: [candidate],
  });
  assert.equal(
    (await post({ action: "resume", runId: interruptedId })).status,
    202,
  );
  appendExperimentEvent({
    kind: "benchmark",
    status: "started",
    relatedId: interruptedId,
    title: "Benchmark run started",
    summary: "conflicting historical attempt",
    targetIds: [defaultTarget],
  });
  assert.equal(
    (await post({ action: "resume", runId: interruptedId })).status,
    400,
  );
  assert.deepEqual(launchedTargets, [
    defaultTarget,
    candidate,
    candidate,
    candidate,
    candidate,
    candidate,
  ]);
});
