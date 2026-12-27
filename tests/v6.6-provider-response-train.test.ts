import releaseState from "../release-state.json";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PROVIDER_RESPONSE_LIFECYCLE_PLANS } from "@/features/experiments/provider-response-lifecycle-catalog";
import { RELEASE_TRAIN_ACTIVE_VERSION, RELEASE_TRAIN_DEVELOPMENT_VERSION, RELEASE_TRAIN_MILESTONES } from "@/features/experiments/release-train";

test("five provider response milestones are contiguous source controls, not public releases", () => {
  assert.deepEqual(PROVIDER_RESPONSE_LIFECYCLE_PLANS.map(plan => plan.version), ["v6.6.0", "v6.6.1", "v6.6.2", "v6.6.3", "v6.6.4"]);
  assert.equal(RELEASE_TRAIN_MILESTONES.length, 420);
  assert.equal(new Set(RELEASE_TRAIN_MILESTONES.map(entry => entry.version)).size, 420);
  assert.equal(RELEASE_TRAIN_MILESTONES.at(-1)?.version, "v6.6.19");
  assert.equal(RELEASE_TRAIN_ACTIVE_VERSION, releaseState.activeMilestone);
  assert.equal(readFileSync("VERSION", "utf8").trim(), releaseState.sourceVersion);
  assert.equal(JSON.parse(readFileSync("package.json", "utf8")).version, releaseState.sourceVersion);
  assert.equal(RELEASE_TRAIN_DEVELOPMENT_VERSION, releaseState.activeMilestone);
  for (const plan of PROVIDER_RESPONSE_LIFECYCLE_PLANS) {
    const milestone = RELEASE_TRAIN_MILESTONES.find(entry => entry.version === plan.version)!;
    assert.equal(milestone.status, "evidence-needed");
    assert.ok(milestone.acceptance.some(item => item.includes("HOLD") && item.includes("BLOCKED")));
    assert.match(milestone.nextSlice!, /independently/);
    assert.ok(existsSync(plan.implementation)); assert.ok(existsSync(plan.test));
    for (const file of milestone.evidence) assert.ok(existsSync(file), file);
  }
});

test("the documentation hub and roadmaps point to the same dated provider response plan and evidence", () => {
  const plan = "v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md";
  const evidence = "v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md";
  assert.ok(existsSync(`docs/${plan}`));
  assert.ok(existsSync(`docs/release-evidence/${evidence}`));
  for (const file of ["docs/README.md", "docs/development-roadmap.md", "docs/next-10-release-train.md"]) {
    const source = readFileSync(file, "utf8");
    assert.ok(source.includes(plan), file); assert.ok(source.includes(evidence), file);
    assert.match(source, /HOLD/); assert.match(source, /BLOCKED/);
  }
});
