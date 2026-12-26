import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { estimateUpgradePerformance, isBenchmarkOutOfMemory, readMlxMeasurement } from "@/features/benchmark/upgrade-performance";
import type { AgentBenchmarkResult, AgentBenchmarkSample } from "@/lib/agent/types";

const ok: AgentBenchmarkSample = {
  ok: true, run: 1, latencyMs: 400, firstTokenLatencyMs: 70, firstVisibleTokenLatencyMs: 100,
  completionTokens: 16, totalTokens: 36, tokenThroughputTps: 40,
};
const zero = { p50: 0, p95: 0, p99: 0 };
function group(samples: AgentBenchmarkSample[]): AgentBenchmarkResult {
  return { targetId: "trial", targetLabel: "Trial", resolvedModel: "model", runs: samples.length, okRuns: samples.filter(s => s.ok).length,
    contextWindow: 4096, avgFirstTokenLatencyMs: 0, avgLatencyMs: 0, avgTokenThroughputTps: 0,
    firstTokenLatencyPercentiles: zero, totalLatencyPercentiles: zero, tokenThroughputPercentiles: zero, samples };
}

test("pilot counts warm response separately from a single preparation, with no native, disk or memory guesses", () => {
  const pilot = group([ok, { ...ok, resumedFromCheckpoint: true, latencyMs: 99999 }]);
  const external = estimateUpgradePerformance(pilot, 6);
  assert.equal(external.measured, 1);
  assert.equal(external.peakMlxBytes, null);
  assert.equal(external.weightFileBytes, null);
  assert.equal(external.preparationMs, null);
  assert.equal(external.nativeDecodeTps, null);
  assert.equal(external.meanVisibleMs, 100);
  assert.deepEqual(external.budgetMs, [1800, 3600]);
  pilot.loadEvidence = { state: "cold", coldLoadMs: 1700, preparationMs: 2200 };
  const mlx = readMlxMeasurement({ total_parameters: 30e9, active_parameters: 3e9, weight_file_bytes: 17e9,
    mlx_peak_bytes: 20e9, native_decode_tps: 115, input_tokens: 20 });
  pilot.samples[0] = { ...ok, runtimeEvidence: mlx };
  const managed = estimateUpgradePerformance(pilot, 6);
  assert.deepEqual(managed.budgetMs, [4000, 5800]);
  assert.deepEqual([managed.totalParameters, managed.activeParameters, managed.weightFileBytes, managed.peakMlxBytes],
    [30e9, 3e9, 17e9, 20e9]);
  assert.equal(managed.nativeDecodeTps, 115);
  assert.deepEqual(readMlxMeasurement({ mlx_peak_bytes: -1, total_parameters: Infinity, native_decode_tps: "fast" }), {});
});

test("OOM, skipped tasks, and absent samples never produce an optimistic completion budget", () => {
  const samples = [ok, { ...ok, ok: false, warning: "GPU out of memory" }, { ...ok, ok: false, skipped: true, warning: "unsupported" }];
  const measured = estimateUpgradePerformance(group(samples), 10);
  assert.deepEqual([measured.succeeded, measured.failed, measured.skipped, measured.oom], [1, 1, 1, 1]);
  assert.equal(measured.budgetMs, null);
  assert.equal(estimateUpgradePerformance(group([]), 10).budgetMs, null);
  assert.equal(isBenchmarkOutOfMemory("Gateway timed out"), false);
  assert.equal(isBenchmarkOutOfMemory("out_of_memory"), true);
});

test("managed prewarm can wait or cancel after 125 seconds and reports an explicit memory error without restarting", async t => {
  const dir = mkdtempSync(join(tmpdir(), "upgrade-loader-"));
  const oldDir = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    rmSync(dir, {recursive: true, force: true});
    if (oldDir === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = oldDir;
  });
  const { prewarmTarget } = await import("@/features/benchmark/run-local-prewarm");
  const { registerBenchmarkRunController, abortBenchmarkRun, clearBenchmarkRunController } = await import("@/lib/agent/benchmark-run-control");
  for (const outcome of ["ready", "cancelled", "oom", "missing-runtime"] as const) {
    await t.test(outcome, async sub => {
      const targetId = "local-qwen35-0.8b-4bit";
      let clock = Date.now();
      let healthChecks = 0, posts = 0;
      const id = "simulated-long-load-" + outcome;
      registerBenchmarkRunController(id);
      sub.after(() => clearBenchmarkRunController(id));
      sub.mock.method(Date, "now", () => clock);
      sub.mock.method(globalThis, "fetch", async (url: string) => {
        const route = new URL(url).pathname;
        if (route === "/v1/models/prewarm") {
          posts++;
          return outcome === "missing-runtime"
            ? Response.json({ detail: "mlx_lm is required. Install it with pip." }, {status:500})
            : Response.json({ ok: true });
        }
        assert.equal(route, "/health");
        if (posts === 0) return Response.json({status: "ok", loaded_alias: null});
        healthChecks++;
        if (healthChecks === 1) {
          clock += 125_000;
          if (outcome === "cancelled") abortBenchmarkRun(id);
          return Response.json({status: "ok", loading_alias: targetId, loading_elapsed_ms: 125_000});
        }
        return Response.json(outcome === "oom" ? {status: "ok", loading_error: "out of memory"} :
          {status: "ok", loaded_alias: targetId, loaded_metrics: {load_ms: 125000}});
      });
      if (outcome === "ready") assert.equal(await prewarmTarget(targetId, id), 125000);
      else await assert.rejects(prewarmTarget(targetId, id), outcome === "cancelled" ? /stopped/i : outcome === "missing-runtime" ? /mlx_lm.*Python/ : /out of memory/i);
      assert.equal(posts, 1);
    });
  }
});
