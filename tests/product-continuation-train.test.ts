import releaseState from "../release-state.json";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { PRODUCT_CONTINUATION_PLANS } from "@/features/experiments/product-continuation-catalog";
import { RELEASE_TRAIN_ACTIVE_VERSION, RELEASE_TRAIN_DEVELOPMENT_VERSION,
  RELEASE_TRAIN_MILESTONES } from "@/features/experiments/release-train";

test("fifteen product-continuation source milestones are contiguous and remain evidence-needed", () => {
  const expected = [...Array.from({ length: 10 }, (_, index) => `v6.4.${index}`),
    ...Array.from({ length: 5 }, (_, index) => `v6.5.${index}`)];
  assert.deepEqual(PRODUCT_CONTINUATION_PLANS.map((plan) => plan.version), expected);
  assert.equal(RELEASE_TRAIN_ACTIVE_VERSION, releaseState.activeMilestone);
  assert.equal(RELEASE_TRAIN_DEVELOPMENT_VERSION, releaseState.activeMilestone);
  assert.equal(RELEASE_TRAIN_MILESTONES.length, 420);
  assert.equal(new Set(RELEASE_TRAIN_MILESTONES.map((item) => item.version)).size, 420);
  for (const plan of PRODUCT_CONTINUATION_PLANS) {
    const milestone = RELEASE_TRAIN_MILESTONES.find((item) => item.version === plan.version);
    assert.ok(milestone, `Missing milestone ${plan.version}`);
    assert.equal(milestone.status, "evidence-needed");
    assert.equal(milestone.nextSlice, plan.externalGate);
    assert.ok(existsSync(plan.implementation), `Missing implementation: ${plan.implementation}`);
    assert.ok(existsSync(plan.test), `Missing test: ${plan.test}`);
    assert.ok(milestone.acceptance.some((item) => item.includes("external distribution")));
  }
});
