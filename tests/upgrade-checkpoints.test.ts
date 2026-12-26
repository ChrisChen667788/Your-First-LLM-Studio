import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { PlannedSampleTask } from "@/features/benchmark/run-plan";
import type { UpgradeSession } from "@/features/benchmark/upgrade-session";
import type { AgentBenchmarkSample } from "@/lib/agent/types";

test("after a process kill, replay only complete receipts and hold unconfirmed calls even after another restart", async (t) => {
  const old = process.env.LOCAL_AGENT_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(), "checkpoint-"));
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (old === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = old;
    rmSync(dir, { recursive: true, force: true });
  });
  const createdAt = new Date().toISOString();
  const session = {
    id: randomUUID(),
    createdAt,
    jobs: { evaluation: { runId: randomUUID(), status: "running", startedAt: createdAt, checkpoints: true } },
    settings: { contextWindow: 4096, thinkingMode: "standard" },
    identities: ["old", "new"].map((requestedModel) => ({ requestedModel, artifactRevision: "w" })),
    plan: {
      selected: [{ caseId: "first" }],
      rounds: 2,
      totalCalls: 4,
      baselineId: "old",
      candidateId: "new",
      input: { pack: { label: "restart" } },
    },
    recovery: {
      fingerprint: "abc",
      targets: ["old", "new"].map((targetId) => ({ targetId, canReuse: true, runtime: "engine" })),
    },
    votes: [],
    revisions: [],
  } as unknown as UpgradeSession;
  const task = {
    sampleRun: 1,
    workloadId: "trial",
    itemId: "set:first",
    prompt: "yes?",
    maxTokens: 64,
    contextWindow: 4096,
    workloadLabel: "test",
  } as PlannedSampleTask;
  const answer = {
    ok: true,
    run: 1,
    latencyMs: 10,
    completionTokens: 1,
    totalTokens: 1,
    tokenThroughputTps: null,
    firstTokenLatencyMs: null,
    outputText: "yes",
    runtimeEvidence: {
      runtimeFingerprint: "engine",
      actualArtifactRevision: "w",
      actualModel: "old",
      effectiveThinkingMode: "standard",
      effectiveContextWindow: 4096,
      actualAdapterId: null,
      actualAdapterDigest: null,
    },
  } as AgentBenchmarkSample;
  const child = spawnSync(
    process.execPath,
    [
      "--require",
      "tsx/cjs",
      "-e",
      `
 const {withHistory}=require("./features/benchmark/upgrade-history");
 const {openUpgradeCheckpoints,initializeCheckpoints}=require("./features/benchmark/upgrade-checkpoints");
 const session=${JSON.stringify(session)};
 const task=${JSON.stringify(task)};
 session.jobs.evaluation.pid=process.pid;
 withHistory("write",h=>{h.put(session);initializeCheckpoints(h,session,"evaluation");});
 const journal=openUpgradeCheckpoints(session,"evaluation");
 journal.begin("old",task);
 journal.received("old",task,${JSON.stringify(answer)});
 journal.begin("new",task);
 process.kill(process.pid,"SIGKILL");
`,
    ],
    { encoding: "utf8", timeout: 12000 },
  );
  assert.equal(child.signal, "SIGKILL", child.stderr);
  assert.equal(child.error, undefined);
  const { readUpgradeSession } = await import("@/features/benchmark/upgrade-store");
  const { withHistory } = await import("@/features/benchmark/upgrade-history");
  const { recoveryReview, openUpgradeCheckpoints } = await import("@/features/benchmark/upgrade-checkpoints");
  const stopped = readUpgradeSession(session.id);
  assert.equal(stopped.jobs.evaluation!.status, "failed");
  const review = recoveryReview(stopped, "evaluation")!;
  assert.deepEqual(review.counts, { reuse: 0, rescore: 1, failed: 0, waiting: 2, unknown: 1 });
  assert.equal(review.calls, 2);
  const earlier = openUpgradeCheckpoints(stopped, "evaluation");
  function restart() {
    stopped.jobs.evaluation = {
      ...stopped.jobs.evaluation!,
      status: "running",
      runId: randomUUID(),
      pid: process.pid,
    };
    withHistory("write", (h) => h.put(stopped));
    return openUpgradeCheckpoints(stopped, "evaluation");
  }
  const resumed = restart();
  const second = { ...task, sampleRun: 2 };
  assert.throws(() => earlier.begin("new", second), /恢复记录/);
  assert.throws(() => resumed.begin("new", task), /恢复记录/);
  assert.throws(() => resumed.needsCall("old", { ...task, prompt: "changed" }), /恢复记录/);
  assert.equal(resumed.needsCall("new", task), false);
  assert.equal((await resumed.replay("new", task))?.dispatchUnknown, true);
  const graded = await resumed.replay("old", task);
  assert.equal(graded?.resumedFromCheckpoint, true);
  assert.equal(graded?.outputText, "yes");
  assert.deepEqual(graded?.priorAttempts, [{ state: "completed", elapsedMs: 10 }]);
  assert.equal(resumed.needsCall("old", second), true);
  resumed.begin("old", second);
  resumed.received("old", second, { ...answer, ok: false, warning: "HTTP 503" });
  assert.throws(() => resumed.begin("old", second), /恢复记录/);
  const retry = restart();
  retry.begin("old", second);
  retry.received("old", second, answer);
  const third = restart();
  assert.deepEqual(
    (await third.replay("old", second))?.priorAttempts?.map((p) => p.state),
    ["failed", "completed"],
  );
  assert.equal((await third.replay("new", task))?.dispatchUnknown, true);
  withHistory("write", (h) => h.db.exec("UPDATE upgrade_slots SET payload='{}' WHERE ordinal=1"));
  assert.throws(() => openUpgradeCheckpoints(stopped, "evaluation"), /恢复记录/);
  stopped.jobs.evaluation!.status="stopped";
  withHistory("write", h=>h.put(stopped));
  const {readUpgrade}=await import("@/features/benchmark/upgrade-store");
  assert.equal(readUpgrade(stopped.id).recoveryReview.evaluation,undefined);
  assert.equal(readUpgrade(stopped.id).session.id,stopped.id);
});
