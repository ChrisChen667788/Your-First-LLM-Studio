import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { BenchmarkHistoryResponse } from "@/features/benchmark/contracts";

test("five-question review uses the saved run, without returning prompts or answers in the history list", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "five-question-review-"));
  const earlierDir = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = root;
  t.after(() => {
    if (earlierDir === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = earlierDir;
    rmSync(root, { recursive: true, force: true });
  });

  const { buildPlan, expandPlanTasks } = await import("@/features/benchmark/run-plan");
  const { buildBenchmarkRunPayload } = await import("@/features/benchmark/run-payload");
  const { appendBenchmarkRunLog } = await import("@/features/benchmark/run-log");
  const { createManagedBenchmarkPromptSet, deleteManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  const { GET: history } = await import("@/app/api/benchmarks/history/route");
  const { GET: exportRun } = await import("@/app/api/benchmarks/export/route");
  const prompts = ["secret-A", "secret-B", "secret-C", "secret-D", "secret-E"];
  const ordinary = createManagedBenchmarkPromptSet({ label: "Normal set", prompts });
  const ordinaryPlan = buildPlan({ promptSetId: ordinary.id }, 2);
  assert.ok(!("error" in ordinaryPlan));
  assert.equal(ordinaryPlan.fiveQuestionSnapshot, undefined);
  const knownMistake = { kind: "observed" as const, note: "Dropped a currency unit" };
  const set = createManagedBenchmarkPromptSet({ label: "Personal set", prompts,
    fiveQuestionNotes: prompts.map((_, index) => ({
      scenario: "Extract an amount", source: "private source", ...(index === 1 && { concern: knownMistake }),
    })),
  });
  const plan = buildPlan({ promptSetId: set.id }, 2);
  assert.ok(!("error" in plan));
  deleteManagedBenchmarkPromptSet(set.id);

  const tasks = expandPlanTasks(plan, 4096, 128);
  const secondRound = tasks[3];
  const metrics = { p50: 10, p95: 10, p99: 10 };
  const payload = buildBenchmarkRunPayload({
    runId: "personal-saved-run", contextWindow: 4096, runs: 2, profileModes: [], plan,
    results: [{
      targetLabel: "Configured model", targetId: "target", resolvedModel: "model", runs: 1,
      okRuns: 1, contextWindow: 4096, avgLatencyMs: 10, avgFirstTokenLatencyMs: 1,
      avgTokenThroughputTps: 5, firstTokenLatencyPercentiles: metrics, totalLatencyPercentiles: metrics,
      tokenThroughputPercentiles: metrics, samples: [{
        itemId: secondRound.itemId, run: secondRound.sampleRun, outputText: "answer-only-in-log", ok: true,
        latencyMs: 10, firstTokenLatencyMs: 1, completionTokens: 1, totalTokens: 2, tokenThroughputTps: 5,
      }],
    }],
  });
  appendBenchmarkRunLog(payload);
  const listing: BenchmarkHistoryResponse = await history().json();
  assert.equal(listing.benchmarkHistory[0].hasFiveQuestionReview, true);
  for (const value of [...prompts, "answer-only-in-log", knownMistake.note]) {
    assert.equal(JSON.stringify(listing).includes(value), false);
  }
  const id = listing.benchmarkHistory[0].id;
  const response = await exportRun(new Request(`http://localhost/api/benchmarks/export?format=json&runId=${id}`));
  assert.equal(response.status, 200);
  const { entries: [saved] } = await response.json();
  assert.equal(saved.fiveQuestionSnapshot.length, 5);
  assert.deepEqual(saved.fiveQuestionSnapshot[1], {
    itemId: secondRound.itemId, prompt: prompts[1], scenario: "Extract an amount", concern: knownMistake,
  });
  assert.equal(saved.results[0].samples[0].itemId, secondRound.itemId);
  assert.equal(saved.results[0].samples[0].run, 4);
  assert.equal(saved.results[0].samples[0].outputText, "answer-only-in-log");
});
