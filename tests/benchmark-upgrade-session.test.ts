import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import type { UpgradePlanInput } from "@/features/benchmark/upgrade-planner";

const dir = mkdtempSync(path.join(tmpdir(), "llm-upgrade-session-"));
const originalDir = process.env.LOCAL_AGENT_DATA_DIR;
let store: typeof import("@/features/benchmark/upgrade-store");
let route: typeof import("@/app/api/benchmarks/upgrade/route");
let logs: typeof import("@/lib/agent/log-store");
let reports: typeof import("@/features/benchmark/upgrade-report");
let inputForReport: (typeof import("@/features/benchmark/upgrade-session"))["reportInput"];
before(async () => {
  // The log path is bound on import. Isolate the real durable stores before loading them.
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  store = await import("@/features/benchmark/upgrade-store");
  route = await import("@/app/api/benchmarks/upgrade/route");
  logs = await import("@/lib/agent/log-store");
  reports = await import("@/features/benchmark/upgrade-report");
  ({ reportInput: inputForReport } = await import("@/features/benchmark/upgrade-session"));
});
after(() => {
  if (originalDir === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
  else process.env.LOCAL_AGENT_DATA_DIR = originalDir;
  rmSync(dir, { recursive: true, force: true });
});
const recipe = { changeKind: "model", contextWindow: 4096, maxTokens: 128, thinkingMode: "standard" };
function makeInput(): UpgradePlanInput {
  const q = upgradeReportFixture(3, true);
  return {
    pack: { label: "隔离换模回归", cases: q.cases.map((c) => ({ ...c, source: "合成测试材料" })) },
    baselineId: "local-qwen35-0.8b-4bit",
    candidateId: "local-qwen35-4b-4bit",
    mode: "stratified",
    holdoutPercent: 100,
    subset: "holdout",
    seed: "session-test",
    rounds: 1,
    budget: { kind: "calls", calls: 6 },
  };
}
async function post(action: string, id: string, body: object = {}) {
  return route.POST(
    new Request("http://localhost/api/benchmarks/upgrade", {
      method: "POST",
      body: JSON.stringify({ action, id, ...body }),
      headers: { "Content-Type": "application/json" },
    }),
  );
}
const freeze = (id: string, input = makeInput()) =>
  store.freezeUpgrade(id, { input }, recipe, reports.defaultUpgradePolicy());

test("HTTP freeze rebuilds whole pairs and identities and retries the same manifest exactly once", async () => {
  const id = randomUUID(),
    input = makeInput();
  input.rounds = 2;
  input.budget = { kind: "calls", calls: 9 };
  input.pack.cases.forEach((row) => {
    row.critical = false;
  });
  const body = {
    plan: { input, selected: [{ caseId: "forged" }], totalCalls: 900, baselineId: "forged" },
    identities: [{ variantKey: "untrusted" }, { variantKey: "untrusted" }],
    settings: recipe,
    policy: reports.defaultUpgradePolicy(),
  };
  const first = await post("freeze", id, body);
  assert.equal(first.status, 200);
  const second = await post("freeze", id, body);
  assert.equal(second.status, 200);
  assert.deepEqual(await second.json(), await first.json());
  const saved = store.readUpgrade(id).session;
  assert.equal(saved.plan.selected.length, 2);
  assert.equal(saved.plan.totalCalls, 8);
  assert.ok(
    saved.plan.selected.every((row) => input.pack.cases.some((entry) => entry.caseId === row.caseId)),
  );
  assert.equal(saved.plan.baselineId, input.baselineId);
  assert.match(saved.identities[0].variantKey, /^[a-f0-9]{64}$/);
  assert.notEqual(saved.identities[0].variantKey, saved.identities[1].variantKey);
  assert.equal(store.listUpgrades().filter((row) => row.id === id).length, 1);
  assert.equal(
    (await post("freeze", id, { ...body, settings: { ...recipe, maxTokens: 256 } })).status,
    409,
  );
  const disguised = { ...input, candidateId: "not-in-evaluation-catalog" };
  assert.equal((await post("freeze", randomUUID(), { ...body, plan: { input: disguised } })).status, 400);
  assert.equal((await post("run", "bad", { stage: "pilot" })).status, 400);
  const modelVar = "LOCAL_QWEN35_4B_4BIT_MODEL";
  const previous = process.env[modelVar];
  try {
    process.env[modelVar] = "regression-new-artifact";
    assert.throws(() => store.claimUpgrade(id, "pilot"), store.UpgradeConflict);
    assert.deepEqual(store.readUpgrade(id).session.jobs, {});
  } finally {
    if (previous === undefined) delete process.env[modelVar];
    else process.env[modelVar] = previous;
  }
});

test(
  "simultaneous workers grant one machine claim; retries return the running or final receipt",
  { timeout: 15_000 },
  async (t) => {
    const ids = [randomUUID(), randomUUID()];
    ids.forEach((id) => freeze(id));
    // Each child keeps its PID alive until the parent releases it. This exercises the
    // on-disk lock across processes rather than merely calling a synchronous function twice.
    const code = `
    const {claimUpgrade}=require("./features/benchmark/upgrade-store");
    process.on("message",id=>{
      try {process.send({claimed:claimUpgrade(id,"evaluation").claimed});}
      catch (e){process.send({claimed:false,error:e.code || e.name});}
    });
    process.send("ready");`;
    const children = ids.map(() =>
      spawn(process.execPath, ["--require", "tsx/cjs", "-e", code], {
        env: { ...process.env, LOCAL_AGENT_DATA_DIR: dir },
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      }),
    );
    t.after(async () => {
      await Promise.all(
        children.map(async (child) => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          const exited = once(child, "exit");
          child.kill();
          await exited;
        }),
      );
    });
    await Promise.all(children.map((child) => once(child, "message")));
    const replies = children.map((child) => once(child, "message"));
    children.forEach((child, i) => child.send(ids[i]));
    const claims = (await Promise.all(replies)).map(([result]) => result.claimed);
    assert.equal(claims.filter(Boolean).length, 1);
    const owner = ids[claims.indexOf(true)],
      other = ids[claims.indexOf(false)];
    assert.deepEqual(store.readUpgrade(other).session.jobs, {});
    assert.equal(store.claimUpgrade(owner, "evaluation").claimed, false);
    assert.throws(() => store.claimUpgrade(other, "evaluation"), store.UpgradeConflict);
    const job = store.readUpgrade(owner).session.jobs.evaluation!;
    assert.equal((await post("run", owner, { stage: "evaluation" })).status, 200);
    assert.deepEqual(store.readUpgrade(owner).session.jobs.evaluation, job);
    store.finishUpgrade(owner, "evaluation", "completed");
    const replay = await post("run", owner, { stage: "evaluation" });
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).session.jobs.evaluation.runId, job.runId);
    assert.equal(store.readUpgrade(owner).session.jobs.evaluation?.status, "completed");
    assert.equal(store.claimUpgrade(other, "pilot").claimed, true);
    store.finishUpgrade(other, "pilot", "stopped");
  },
);

test("archived votes and policy revisions remain bound to their original complete answers", async () => {
  const id = randomUUID(),
    policy = reports.defaultUpgradePolicy();
  const session = freeze(id);
  assert.throws(() => store.saveUpgradeRevision(id, randomUUID(), policy), /答卷/);
  const { session: running } = store.claimUpgrade(id, "evaluation");
  const runId = running.jobs.evaluation!.runId;
  const { log } = upgradeReportFixture(3, true);
  log.runId = runId;
  log.id = "log-" + randomUUID();
  // Logs carry stable item IDs and original round numbers, independently of
  // the displayed order and even when different answers share source text.
  for (const [i, g] of log.results.entries()) {
    const identity = session.identities[i];
    g.targetId = i === 0 ? session.plan.baselineId : session.plan.candidateId;
    g.modelIdentity = identity;
    g.resolvedModel = identity.requestedModel;
    for (const s of g.samples) {
      s.runtimeEvidence!.actualModel = identity.requestedModel;
      s.runtimeEvidence!.actualQuantization = identity.quantization;
    }
  }
  logs.appendBenchmarkLog(log);
  store.finishUpgrade(id, "evaluation", "completed");
  const [pair] = reports.buildUpgradePairs(inputForReport(session, log));
  assert.ok(pair.canVote);
  assert.equal(
    (await post("vote", id, { vote: { pairId: "foreign", choice: "candidate", reason: "" } })).status,
    400,
  );
  const unchecked = { pairId: pair.id, choice: "candidate", reason: "口吻更自然" };
  assert.equal((await post("vote", id, { vote: unchecked })).status, 400);
  const vote = { ...unchecked, check: { left: "baseline", baseline: "pass", candidate: "pass" } };
  assert.equal((await post("vote", id, { vote })).status, 200);
  assert.equal((await post("vote", id, { vote })).status, 200);
  assert.equal(store.readUpgrade(id).session.votes.length, 1);
  const key = randomUUID();
  assert.equal((await post("revision", id, { key, policy })).status, 200);
  const original = store.readUpgrade(id).session.revisions[0];
  const archivedProgress = await route
    .GET(new Request(`http://localhost/api/benchmarks/upgrade?id=${id}&view=progress`))
    .json();
  assert.deepEqual(archivedProgress, { jobs: store.readUpgrade(id).session.jobs, progress: null });
  assert.equal(original.report.scenarios[0].reviewed, 1);
  assert.deepEqual(original.votes, [{ ...vote, swap: { original: "candidate", left: "baseline" } }]);
  assert.equal(
    (await post("vote", id, { vote: { ...vote, choice: "skip", reason: "待复核" } })).status,
    200,
  );
  const revised = { ...policy, qualityWeight: 40, latencyWeight: 60 };
  const confirmation = { ...policy, decisionScope: "confirmation", qualityWeight: 100, latencyWeight: 0 };
  for (const changed of [
    confirmation,
    { ...revised, byScenario: { "给熟人回消息": confirmation } },
  ]) {
    assert.equal((await post("revision", id, { key: randomUUID(), policy: changed })).status, 409);
  }
  assert.equal((await post("revision", id, { key, policy: revised })).status, 409);
  assert.equal((await post("revision", id, { key, policy })).status, 200);
  const response = await post("revision", id, { key: randomUUID(), policy: revised });
  assert.equal(response.status, 200);
  const detail = store.readUpgrade(id);
  assert.deepEqual(detail.session.revisions[0], original);
  assert.equal(detail.session.revisions.length, 2);
  assert.equal(detail.session.revisions[1].votes[0].choice, "skip");
  assert.equal(detail.session.revisions[1].report.scenarios[0].reviewed, 0);
  assert.deepEqual(detail.session.policy, original.policy);
  assert.equal(detail.evaluation?.id, log.id);
  assert.equal(logs.readBenchmarkLogs({ runId }).length, 1);
});

test("HTTP freeze enforces a UTF-8 byte limit and returns a retryable lock conflict without exposing the data path", async () => {
  const id = randomUUID();
  const body = {
    action: "freeze",
    id,
    plan: { input: makeInput() },
    settings: recipe,
    policy: reports.defaultUpgradePolicy(),
  };
  const send = (contentType: string, content: string) =>
    route.POST(
      new Request("http://localhost/api/benchmarks/upgrade", {
        method: "POST",
        headers: { "Content-Type": contentType },
        body: content,
      }),
    );
  assert.equal((await send("text/plain", JSON.stringify(body))).status, 415);
  // No Content-Length: Request constructed from the decoded text is smaller
  // than the limit in JS code units and larger than the limit in UTF-8 bytes.
  const tooLarge = JSON.stringify({ ...body, note: "题".repeat(750_000) });
  assert.ok(tooLarge.length < 2 * 1024 * 1024 && Buffer.byteLength(tooLarge) > 2 * 1024 * 1024);
  assert.equal((await send("application/json", tooLarge)).status, 413);
  const lock = path.join(dir, "benchmark-upgrades-v1.json.lock");
  writeFileSync(lock, JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() }), {
    flag: "wx",
  });
  try {
    const locked = await send("application/json; charset=UTF-8", JSON.stringify(body));
    assert.equal(locked.status, 409);
    const reply = await locked.json();
    assert.match(reply.error, /[\u4e00-\u9fff]/);
    assert.ok(!reply.error.includes(dir));
  } finally {
    rmSync(lock, { force: true });
  }
  assert.ok(!store.listUpgrades().some((s) => s.id === id));
  const retry = await send("application/json; charset=UTF-8", JSON.stringify(body));
  assert.equal(retry.status, 200);
  assert.equal(store.listUpgrades().filter((s) => s.id === id).length, 1);
});

test("active progress GET only returns jobs and current counters", async () => {
  const id = randomUUID();
  freeze(id);
  const { session } = store.claimUpgrade(id, "evaluation");
  const runId = session.jobs.evaluation!.runId;
  const progress = await import("@/lib/agent/benchmark-progress-store");
  progress.createBenchmarkProgress({
    runId,
    totalGroups: 2,
    totalSamples: 6,
    runNote: "private text never polled",
  });
  progress.advanceBenchmarkProgress(runId, {
    ok: true,
    targetLabel: "model",
    providerProfile: "balanced",
    thinkingMode: "standard",
    workloadLabel: "private work",
  });
  const summary = await route
    .GET(new Request(`http://localhost/api/benchmarks/upgrade?id=${id}&view=progress`))
    .json();
  assert.deepEqual(summary, {
    jobs: session.jobs,
    progress: { runId, status: "running", completedSamples: 1, totalSamples: 6 },
  });
  assert.equal(JSON.stringify(summary).includes("private"), false);
  store.finishUpgrade(id, "evaluation", "stopped");
});
