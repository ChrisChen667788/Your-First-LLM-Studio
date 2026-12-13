import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("a persisted run with no process controller stays terminal after late worker callbacks", async t => {
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), "benchmark-run-stop-"));
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  const store = await import("@/lib/agent/benchmark-progress-store");
  const { hasActiveBenchmarkRunController } = await import("@/lib/agent/benchmark-run-control");
  const { readBenchmarkProgressRecord, requestBenchmarkProgressAction } = await import("@/features/benchmark/application");
  const { setLocalBenchmarkPrewarmState } = await import("@/features/benchmark/run-local-prewarm");
  const { assertBenchmarkRunActive, BenchmarkControlError } = await import("@/features/benchmark/run-control");

  const first = { key: "a", targetLabel: "A", providerProfile: "balanced", thinkingMode: "standard", sampleCount: 2 } as const;
  const next = { ...first, key: "b", targetLabel: "B" };
  const sample = { ...first, ok: true, workloadLabel: "我的题包" };
  for (const action of ["stop", "abandon"] as const) {
    await t.test(action, () => {
      const runId = "detached-" + action;
      store.createBenchmarkProgress({ runId, totalGroups: 2, totalSamples: 4, pendingGroups: [first, next] });
      store.startBenchmarkProgressGroup(runId, first);
      store.advanceBenchmarkProgress(runId, sample);
      assert.equal(hasActiveBenchmarkRunController(runId), false);

      const resolved = requestBenchmarkProgressAction({ runId, action });
      const terminal = readBenchmarkProgressRecord({ runId });
      assert.equal(resolved.status, action === "stop" ? "stopped" : "abandoned");
      assert.equal(terminal.status, resolved.status);
      assert.equal(terminal.completedSamples, 1);
      assert.deepEqual(terminal.pendingGroups?.map(group => group.key), action === "stop" ? ["b"] : []);
      assert.throws(() => assertBenchmarkRunActive(runId),
        error => error instanceof BenchmarkControlError && error.action === action);

      const lateCallbacks = [
        () => store.advanceBenchmarkProgress(runId, sample),
        () => setLocalBenchmarkPrewarmState(runId, { targetId: "b", targetLabel: "B", phase: "prewarming" }),
        () => store.completeBenchmarkProgressGroup(runId, first.key),
        () => store.failBenchmarkProgress(runId, "late worker error"),
        () => store.completeBenchmarkProgress(runId),
        () => requestBenchmarkProgressAction({ runId, action: action === "stop" ? "abandon" : "stop" }),
      ];
      for (const callback of lateCallbacks) {
        callback();
        assert.deepEqual(store.readBenchmarkProgress(runId), terminal);
      }
    });
  }
});
