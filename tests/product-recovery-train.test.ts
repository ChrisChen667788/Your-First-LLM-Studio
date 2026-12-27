import releaseState from "../release-state.json";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { PRODUCT_RECOVERY_PLANS } from "@/features/experiments/product-recovery-catalog";
import { RELEASE_TRAIN_ACTIVE_VERSION, RELEASE_TRAIN_DEVELOPMENT_VERSION, RELEASE_TRAIN_MILESTONES } from "@/features/experiments/release-train";

test("product recovery adds fifteen contiguous source boundaries without changing public release authority", () => {
  const expected = [...Array.from({ length: 10 }, (_, n) => `v6.2.${n}`), ...Array.from({ length: 5 }, (_, n) => `v6.3.${n}`)];
  assert.deepEqual(PRODUCT_RECOVERY_PLANS.map((item) => item.version), expected);
  assert.equal(RELEASE_TRAIN_ACTIVE_VERSION, releaseState.activeMilestone);
  assert.equal(RELEASE_TRAIN_DEVELOPMENT_VERSION, releaseState.activeMilestone);
  assert.equal(RELEASE_TRAIN_MILESTONES.length, 420);
  assert.equal(new Set(RELEASE_TRAIN_MILESTONES.map((item) => item.version)).size, 420);
  for (const plan of PRODUCT_RECOVERY_PLANS) {
    const entry = RELEASE_TRAIN_MILESTONES.find((item) => item.version === plan.version)!;
    assert.equal(entry.status, "evidence-needed");
    assert.equal(entry.nextSlice, plan.externalGate);
    assert.ok(existsSync(plan.test), `Missing test: ${plan.test}`);
    assert.ok(entry.acceptance.some((value) => value.includes("No automatic paid-model migration")));
  }
});
