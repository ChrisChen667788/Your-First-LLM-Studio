import { judgementCases } from "./private-judgement";
import { createHash } from "node:crypto";
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { withHistory, type History } from "./upgrade-history";
import { priorRequests } from "./upgrade-accounting";
import { UpgradeRecoveryConflict } from "./upgrade-recovery";
import { clampBenchmarkContextWindowForTarget, type PlannedSampleTask } from "./run-plan";
import { scoreAndRecordBenchmarkSample } from "./score-and-record-sample";
import type { UpgradeSession, UpgradeStage } from "./upgrade-session";

type Phase = "waiting" | "sent" | "inferred" | "scored" | "failed";
type Slot = {
  target: string;
  itemId: string;
  run: number;
  phase: Phase;
  owner: string;
  binding?: string;
  sample?: AgentBenchmarkSample;
  prior?: AgentBenchmarkSample["priorAttempts"];
};
type Kind = "reuse" | "rescore" | "failed" | "waiting" | "unknown";
type Row = { side: "baseline" | "candidate"; task: number; round: number; kind: Kind };
export type RecoveryReview = {
  runId: string;
  rows: Row[];
  counts: Record<Kind, number>;
  calls: number;
};
const databases = ["main", "backup"] as const;
const fail = (): never => {
  throw new UpgradeRecoveryConflict(
    "恢复记录与本次运行不符。请检查原记录，未重新派发。 Recovery record mismatch. No calls were sent.",
  );
};
const checksum = (key: string, index: number, fingerprint: string, json: string) =>
  createHash("sha256")
    .update(JSON.stringify([key, index, fingerprint, json]))
    .digest("hex");

function shape(session: UpgradeSession, stage: UpgradeStage) {
  const { plan } = session;
  const namespace = "upgrade-" + session.id + "-" + stage;
  const rounds = stage === "pilot" ? 1 : plan.rounds;
  const trial = stage === "pilot" ? judgementCases(plan) : [];
  const size = stage === "pilot" ? trial.length || 1 : plan.selected.length * rounds;
  const targets = [plan.baselineId, plan.candidateId];
  const slotAt = (index: number) => {
    const offset = index % size;
    const task = Math.floor(offset / rounds);
    const caseId = stage === "pilot" ? trial[task]?.caseId ?? "timing-probe" : plan.selected[task].caseId;
    return { target: targets[Math.floor(index / size)], itemId: caseId, run: offset + 1 };
  };
  return { namespace, targets, size, slotAt, rounds, fingerprint: session.recovery!.fingerprint };
}

// Initialization and the job claim share the same SQLite transaction in both
// mirrors. A missing slot can therefore never be inferred to be unsent.
export function initializeCheckpoints(history: History, session: UpgradeSession, stage: UpgradeStage) {
  const { namespace, size, slotAt, fingerprint } = shape(session, stage);
  for (const schema of databases) {
    history.db.exec(`CREATE TABLE IF NOT EXISTS ${schema}.upgrade_slots (
      namespace TEXT, ordinal INTEGER, payload TEXT NOT NULL, sha TEXT NOT NULL,
      PRIMARY KEY(namespace,ordinal)) WITHOUT ROWID`);
    const insert = history.db.prepare(`INSERT INTO ${schema}.upgrade_slots VALUES(?,?,?,?)`);
    for (let i = 0; i < size * 2; i++) {
      const json = JSON.stringify({ ...slotAt(i), owner: session.jobs[stage]!.runId, phase: "waiting" });
      insert.run(namespace, i, json, checksum(namespace, i, fingerprint, json));
    }
  }
}

function readSlots(session: UpgradeSession, stage: UpgradeStage): Slot[] {
  const { namespace, size, slotAt, fingerprint } = shape(session, stage);
  const rows = withHistory("read", (h) =>
    h.db
      .prepare("SELECT ordinal,payload,sha FROM upgrade_slots WHERE namespace=? ORDER BY ordinal")
      .all(namespace),
  );
  if (rows.length !== size * 2) fail();
  return rows.map(({ ordinal, payload, sha }, i) => {
    if (ordinal !== i || typeof payload !== "string" || checksum(namespace, i, fingerprint, payload) !== sha)
      fail();
    const s: Slot = JSON.parse(String(payload));
    const expected = slotAt(i);
    if (
      s.itemId !== expected.itemId ||
      s.run !== expected.run ||
      s.target !== expected.target ||
      (s.sample && (!s.sample.itemId?.endsWith(":" + expected.itemId) || s.sample.run !== expected.run))
    )
      fail();
    return s;
  });
}

function classify(slot: Slot, session: UpgradeSession): Kind {
  if (slot.phase === "waiting") return "waiting";
  if (slot.phase === "sent") return "unknown";
  const s = slot.sample;
  if (!s || s.dispatchUnknown) return "unknown";
  if (slot.phase === "failed") return s.dispatched && !s.ok ? "failed" : "unknown";
  const target = session.recovery?.targets.find((t) => t.targetId === slot.target);
  const model = session.identities[slot.target === session.plan.baselineId ? 0 : 1];
  const ev = s.runtimeEvidence;
  if (
    !s.ok ||
    !s.dispatched ||
    s.skipped ||
    !target?.canReuse ||
    !ev ||
    ev.runtimeFingerprint !== target.runtime ||
    ev.actualArtifactRevision !== model.artifactRevision ||
    ev.actualModel !== model.requestedModel ||
    ev.effectiveThinkingMode !== session.settings.thinkingMode ||
    ev.effectiveContextWindow !==
      clampBenchmarkContextWindowForTarget(slot.target, session.settings.contextWindow) ||
    (model.adapterId ?? null) !== ev.actualAdapterId ||
    (model.adapterDigest ?? null) !== ev.actualAdapterDigest
  )
    return "unknown";
  if (slot.phase === "inferred") return s.outputTruncated ? "unknown" : "rescore";
  return slot.phase === "scored" ? "reuse" : "unknown";
}

export function recoveryReview(session: UpgradeSession, stage: UpgradeStage): RecoveryReview | undefined {
  const job = session.jobs[stage];
  if (
    !job?.checkpoints ||
    job.status === "running" ||
    !(job.retryable || job.status === "failed" || job.status === "stopped")
  )
    return;
  const { size, rounds } = shape(session, stage);
  const counts = { reuse: 0, rescore: 0, failed: 0, waiting: 0, unknown: 0 };
  const rows = readSlots(session, stage).map((slot, i): Row => {
    const kind = classify(slot, session);
    counts[kind]++;
    return {
      side: i < size ? "baseline" : "candidate",
      task: Math.floor((i % size) / rounds) + 1,
      round: (i % rounds) + 1,
      kind,
    };
  });
  return { runId: job.runId, rows, counts, calls: counts.failed + counts.waiting };
}

export function openUpgradeCheckpoints(session: UpgradeSession, stage: UpgradeStage) {
  const { namespace, size, targets, fingerprint } = shape(session, stage);
  const slots = readSlots(session, stage);
  const runId = session.jobs[stage]!.runId;
  function find(target: string, task: PlannedSampleTask) {
    const index = targets.indexOf(target) * size + task.sampleRun - 1;
    const slot = slots[index];
    const binding = checksum(
      namespace,
      index,
      fingerprint,
      JSON.stringify([task.itemId, task.prompt, task.evaluator, task.maxTokens, task.contextWindow]),
    );
    if (
      !slot ||
      slot.target !== target ||
      !task.itemId.endsWith(":" + slot.itemId) ||
      slot.run !== task.sampleRun ||
      (slot.phase !== "waiting" && slot.binding !== binding)
    )
      fail();
    return { index, slot, binding, kind: classify(slot, session) };
  }
  function save(target: string, task: PlannedSampleTask, phase: Phase, sample?: AgentBenchmarkSample) {
    const { index, slot, binding, kind } = find(target, task);
    if (
      phase === "sent"
        ? kind !== "waiting" && (kind !== "failed" || slot.owner === runId)
        : phase === "scored"
          ? slot.phase !== "inferred"
          : slot.owner !== runId || slot.phase !== "sent"
    )
      fail();
    const priorCalls = phase === "sent" && slot.sample ? priorRequests(slot.sample) : slot.prior;
    const updated: Slot = {
      ...slot,
      owner: runId,
      binding,
      phase,
      prior: priorCalls,
      sample: sample && { ...sample, ...(priorCalls?.length && { priorAttempts: priorCalls }) },
    };
    const prior = checksum(namespace, index, fingerprint, JSON.stringify(slot));
    const payload = JSON.stringify(updated);
    const sha = checksum(namespace, index, fingerprint, payload);
    withHistory("write", (h) => {
      const active = h.progress(session.id).jobs[stage];
      if (active?.runId !== runId || active.status !== "running") fail();
      for (const schema of databases) {
        const touched = h.db
          .prepare(
            `UPDATE ${schema}.upgrade_slots SET payload=?,sha=? WHERE namespace=? AND ordinal=? AND sha=? RETURNING ordinal`,
          )
          .get(payload, sha, namespace, index, prior);
        if (!touched) fail();
      }
    });
    slots[index] = updated;
  }
  const needsCall = (target: string, task: PlannedSampleTask) => {
    const { kind } = find(target, task);
    return kind === "waiting" || kind === "failed";
  };
  return {
    needsCall,
    async replay(target: string, task: PlannedSampleTask): Promise<AgentBenchmarkSample | null> {
      const { slot, kind } = find(target, task);
      if (kind === "reuse")
        return { ...slot.sample!, resumedFromCheckpoint: true, priorAttempts: priorRequests(slot.sample!) };
      if (kind === "rescore") {
        const graded = await scoreAndRecordBenchmarkSample(slot.sample!, task);
        save(target, task, "scored", graded);
        return { ...graded, resumedFromCheckpoint: true, priorAttempts: priorRequests(graded) };
      }
      if (kind === "unknown")
        return {
          run: task.sampleRun,
          itemId: task.itemId,
          ok: false,
          dispatchUnknown: true,
          priorAttempts: slot.prior,
          warning: "Unconfirmed request or runtime identity. Not retried.",
          latencyMs: 0,
          totalTokens: 0,
          completionTokens: 0,
          firstTokenLatencyMs: null,
          tokenThroughputTps: null,
        };
      return null;
    },
    begin(target: string, task: PlannedSampleTask) {
      save(target, task, "sent");
    },
    received(target: string, task: PlannedSampleTask, s: AgentBenchmarkSample) {
      const sample = {
        ...s,
        dispatched: true,
        run: task.sampleRun,
        itemId: task.itemId,
        ...(s.outputText !== undefined && {
          outputText: s.outputText.slice(0, BENCHMARK_OUTPUT_LIMIT),
          outputTruncated: s.outputTruncated || s.outputText.length > BENCHMARK_OUTPUT_LIMIT,
        }),
      };
      save(target, task, s.ok ? "inferred" : "failed", sample);
      return find(target, task).slot.sample?.priorAttempts;
    },
    graded(target: string, task: PlannedSampleTask, sample: AgentBenchmarkSample) {
      if (sample.ok) save(target, task, "scored", sample);
    },
  };
}
