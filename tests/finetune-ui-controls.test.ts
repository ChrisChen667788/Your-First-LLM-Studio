import assert from "node:assert/strict";
import test from "node:test";
import type { AgentFineTuneJob, AgentFineTuneOperation } from "@/lib/agent/types";
import { getFineTuneJobControls, getFineTuneRecoveryStatus } from "@/features/finetune/job-control-state";
import { getFineTuneStudioCopy } from "@/features/finetune/studio-copy";

const job: AgentFineTuneJob = {
  id: "ui-job", recipeId: "recipe", datasetId: "dataset", status: "staged",
  createdAt: "2026-09-21T00:00:00Z", updatedAt: "2026-09-21T00:00:00Z",
  adapterName: "adapter", bundlePath: "/fixture/job", outputDir: "/fixture/job/artifacts",
};
const operation: AgentFineTuneOperation = {
  id: "ui-export", kind: "export-adapter", status: "completed", title: "Export",
  createdAt: job.createdAt, updatedAt: job.updatedAt, outputDir: "/fixture/export", summary: "Exported", artifacts: [],
};

test("Start is limited to fresh jobs; Resume stays disabled and terminal jobs can rerun", () => {
  for (const status of ["draft", "staged", "queued", "running", "failed", "cancelled", "completed"] as const) {
    const state = getFineTuneJobControls({ ...job, status });
    assert.equal(state.canStart, status === "draft" || status === "staged");
    assert.equal(state.canRerun, ["failed", "cancelled", "completed"].includes(status));
    assert.equal(state.canResume, false);
  }
  for (const evidence of [{ startedAt: job.createdAt }, { launcherPid: 42 },
    { checkpointEvents: [{ step: 2, metric: "eval_loss" as const, value: 0.2, at: job.createdAt }] }]) {
    assert.equal(getFineTuneJobControls({ ...job, ...evidence }).canStart, false);
  }
  assert.equal(getFineTuneJobControls(job, true).canStart, false);
  assert.equal(getFineTuneJobControls({ ...job, status: "failed" }, true).canRerun, false);
});

test("export completion alone never becomes recovery verification", () => {
  assert.equal(getFineTuneRecoveryStatus(operation), "recoveryUnverified");
  assert.equal(getFineTuneRecoveryStatus({ ...operation, metadata: { recoveryStatus: "hold-unpinned" } }), "recoveryUnpinned");
  const metadata = { recoveryStatus: "completed", recoveryScope: "local-artifact-recovery",
    recoveryManifestDigest: "a".repeat(64), resumeExecuted: false };
  assert.equal(getFineTuneRecoveryStatus({ ...operation, metadata }), "recoveryArtifactsVerified");
  assert.equal(getFineTuneRecoveryStatus({ ...operation, metadata: { ...metadata, recoveryScope: "remote" } }), "recoveryUnverified");
  assert.equal(getFineTuneRecoveryStatus({ ...operation, metadata: { ...metadata, resumeExecuted: true } }), "recoveryUnverified");
  assert.equal(getFineTuneRecoveryStatus({ ...operation, status: "failed", metadata }), "recoveryUnverified");
  assert.equal(getFineTuneRecoveryStatus({ ...operation, kind: "evaluate" }), null);
});

test("English and Chinese controls expose the same concise worker and recovery states", () => {
  const en = getFineTuneStudioCopy(true);
  const zh = getFineTuneStudioCopy(false);
  for (const key of ["resumeJob", "resumeUnavailable", "freshJobRequired", "rerunJob",
    "recoveryArtifactsVerified", "recoveryUnpinned", "recoveryUnverified"] as const) {
    assert.ok(en[key]);
    assert.ok(zh[key]);
    assert.notEqual(en[key], zh[key]);
  }
  assert.match(en.rerunJob, /new job/u);
  assert.match(zh.rerunJob, /新建/u);
  assert.match(en.recoveryArtifactsVerified, /training not resumed/u);
  assert.match(zh.recoveryArtifactsVerified, /训练未恢复/u);
});
