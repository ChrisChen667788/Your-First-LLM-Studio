import releaseState from "../release-state.json";
import assert from "node:assert/strict";
import { test } from "node:test";
import { RUNTIME_CONFORMANCE_CONTINUATION_PLANS } from "@/features/experiments/runtime-conformance-continuation-catalog";
import { RELEASE_TRAIN_ACTIVE_VERSION, RELEASE_TRAIN_DEVELOPMENT_VERSION, RELEASE_TRAIN_MILESTONES } from "@/features/experiments/release-train";

test("five runtime continuation milestones are contiguous and remain evidence-needed", () => {
  assert.deepEqual(RUNTIME_CONFORMANCE_CONTINUATION_PLANS.map((plan) => plan.version),
    ["v6.5.5", "v6.5.6", "v6.5.7", "v6.5.8", "v6.5.9"]);
  assert.equal(RELEASE_TRAIN_ACTIVE_VERSION, releaseState.activeMilestone);
  assert.equal(RELEASE_TRAIN_DEVELOPMENT_VERSION, releaseState.activeMilestone);
  assert.equal(RELEASE_TRAIN_MILESTONES.length, 420);
  assert.equal(new Set(RELEASE_TRAIN_MILESTONES.map((milestone) => milestone.version)).size, 420);
  for (const plan of RUNTIME_CONFORMANCE_CONTINUATION_PLANS) {
    const milestone = RELEASE_TRAIN_MILESTONES.find((entry) => entry.version === plan.version);
    assert.equal(milestone?.status, "evidence-needed");
    assert.equal(milestone?.track, "runtime");
    assert.ok(milestone?.evidence.includes(plan.test));
  }
});
