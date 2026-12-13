import assert from "node:assert/strict";
import test from "node:test";

import { buildBenchmarkDecisionIntelligence } from "@/features/benchmark/decision-intelligence-service";
import { buildMultimodalExecutionPlan } from "@/features/benchmark/multimodal-execution-readiness";
import { buildV170BenchmarkCandidateMultimodalState } from "@/features/experiments/v170-benchmark-candidate-multimodal";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import { makeLog, rows } from "./fixtures/math500-comparison";

function stateFor(logs: StoredBenchmarkLog[]) {
  return buildV170BenchmarkCandidateMultimodalState({
    decision: buildBenchmarkDecisionIntelligence({
      logs,
      rows,
      dataset: { revision: "fixture", sha256: "a".repeat(64), rowCount: 500 },
    }),
    multimodalPlan: buildMultimodalExecutionPlan(),
    logs,
  });
}

test("v1.7.0 keeps a single complete baseline evidence-needed", () => {
  const state = stateFor([makeLog("baseline", "2026-08-10T00:00:00.000Z", 160)]);
  assert.equal(state.candidatePromotionStatus, "evidence-needed");
  assert.equal(state.localStatus, "hold");
  assert.equal(state.slices.find((entry) => entry.id === "candidate-distinct-run")?.status, "hold");
});

test("v1.7.0 rejects a duplicate model binding as a new candidate", () => {
  const state = stateFor([
    makeLog("baseline", "2026-08-10T00:00:00.000Z", 160),
    makeLog("same-model-repeat", "2026-08-11T00:00:00.000Z", 170),
  ]);
  assert.equal(state.candidatePromotionStatus, "hold");
  assert.equal(state.slices.find((entry) => entry.id === "candidate-distinct-binding")?.status, "hold");
});

test("v1.7.0 accepts a distinct candidate binding but holds without official native execution", () => {
  const state = stateFor([
    makeLog("baseline", "2026-08-10T00:00:00.000Z", 160),
    makeLog("candidate", "2026-08-11T00:00:00.000Z", 170, "local-qwen3-4b-4bit"),
  ]);
  assert.equal(state.candidatePromotionStatus, "pass");
  assert.equal(state.multimodalExecutionStatus, "hold");
  assert.equal(state.localStatus, "hold");
  assert.equal(state.slices.find((entry) => entry.id === "official-native-execution")?.status, "hold");
});
