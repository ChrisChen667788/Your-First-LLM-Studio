import { randomUUID } from "node:crypto";
import { inspectMath500Bindings } from "./math500-run-analysis";
import { readQualifiedMath500Rows } from "./qualification-service";
import { MATH500_EVALUATOR_CONFIG_ID, MATH_VERIFY_EVALUATOR_ID, MATH_VERIFY_VERSION } from "./math-evaluator-port";
import { closeSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import type { AgentBenchmarkProgress } from "@/lib/agent/types";
import { readExperimentTimeline } from "@/features/experiments/timeline-service";
import { countLegacyBenchmarkCheckpoints } from "./run-sample-checkpoint";
import { buildGroupKey, type BenchmarkRequestBody } from "./run-plan";
import { readBenchmarkLogs } from "@/lib/agent/log-store";
import {
  listBenchmarkProgress,
  readBenchmarkProgress,
} from "@/lib/agent/benchmark-progress-store";
import {
  MATH500_FULL_RUN_PREFIX,
  OFFICIAL_BENCHMARK_RUN_SCHEMA_VERSION,
  type Math500FullRunEvidence,
  type OfficialBenchmarkRunAction,
  type OfficialBenchmarkRunReadModel,
} from "@/features/benchmark/official-run-contracts";

const RUNNER_SCRIPT = path.join(process.cwd(), "scripts", "run-v164-math500-full.mjs");
const SUPPORTED_TARGETS = [
  "local-qwen3-0.6b",
  "local-qwen35-4b-4bit",
  "local-qwen3-4b-4bit",
] as const;
const ACTIVE_HEARTBEAT_GRACE_MS = 90_000;

function isActiveProgress(progress: ReturnType<typeof readBenchmarkProgress>) {
  if (!progress || !["pending", "running"].includes(progress.status)) return false;
  const heartbeat = Date.parse(progress.workerHeartbeatAt || progress.updatedAt);
  return Number.isFinite(heartbeat) && Date.now() - heartbeat < ACTIVE_HEARTBEAT_GRACE_MS;
}

function buildEvidence(runId: string): Math500FullRunEvidence | null {
  const log = readBenchmarkLogs({ limit: 1000 })
    .filter((entry) => entry.runId === runId)
    .at(-1);
  if (!log || log.datasetId !== "math-500-qualified") return null;
  const result = log.results[0];
  if (!result) return null;
  const samples = result.samples || [];
  const successful = samples.filter((sample) => sample.ok);
  const scored = successful.filter(
    (sample) =>
      sample.evaluation?.status === "scored" &&
      typeof sample.passed === "boolean",
  );
  const correct = scored.filter((sample) => sample.passed === true);
  const legacyUnverifiedSamples = samples.filter(sample => sample.legacyIdentityUnverified).length;
  const rows = readQualifiedMath500Rows();
  const complete = !!rows && inspectMath500Bindings(samples, rows).complete;
  return {
    runId,
    generatedAt: log.generatedAt,
    targetId: result.targetId,
    targetLabel: result.targetLabel,
    resolvedModel: result.resolvedModel,
    totalSamples: samples.length,
    successfulSamples: successful.length,
    scoredSamples: scored.length,
    correctSamples: correct.length,
    failedSamples: samples.filter((sample) => !sample.ok).length,
    legacyUnverifiedSamples,
    resumedSamples: samples.filter((sample) => sample.resumedFromCheckpoint).length,
    accuracy: scored.length
      ? Number(((correct.length / scored.length) * 100).toFixed(2))
      : null,
    evaluatorId: complete ? MATH_VERIFY_EVALUATOR_ID : null,
    evaluatorVersion: complete ? MATH_VERIFY_VERSION : null,
    evaluatorConfigId: complete ? MATH500_EVALUATOR_CONFIG_ID : null,
    complete,
    evidenceStatus: complete && !legacyUnverifiedSamples ? "pass" : "hold",
    disclosure: legacyUnverifiedSamples ? `${legacyUnverifiedSamples} saved samples have unverified historical model identity. Aggregate accuracy contains historical outputs and is unsuitable for comparing model variants.` : complete
      ? "All 500 qualified MATH-500 items completed and were scored by the pinned Math-Verify evaluator. This is local model evidence, not a hosted leaderboard submission."
      : "Full MATH-500 evidence requires 500 qualified item IDs and the pinned evaluator on every result.",
  };
}

export function readOfficialBenchmarkRun(): OfficialBenchmarkRunReadModel {
  const recentProgress = listBenchmarkProgress({
    runIdPrefix: MATH500_FULL_RUN_PREFIX,
    limit: 10,
  });
  const latestProgress = recentProgress[0] || null;
  const latestCompleted = recentProgress.find(
    (progress) => buildEvidence(progress.runId)?.complete,
  );
  return {
    ok: true,
    schemaVersion: OFFICIAL_BENCHMARK_RUN_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    active: recentProgress.some(isActiveProgress),
    latestProgress,
    latestEvidence: latestCompleted ? buildEvidence(latestCompleted.runId) : null,
    recentProgress,
    legacyCheckpointCount: latestProgress && latestProgress.status !== "completed" ? SUPPORTED_TARGETS.reduce(
      (count, id) => count + countLegacyBenchmarkCheckpoints(latestProgress.runId, buildGroupKey(id, "balanced", "standard")), 0,
    ) : 0,
    supportedTargets: [...SUPPORTED_TARGETS],
    productionStatus: "hold",
    blockers: [
      "Local full-run evidence is not an external leaderboard submission or independent reproduction.",
      "Multimodal full datasets, licensed media, and compatible local vision/video runtimes are separate gates.",
    ],
  };
}

function requireSupportedTarget(value: unknown) {
  const target = SUPPORTED_TARGETS.find((id) => id === value);
  if (!target) {
    throw new Error(`Unsupported official benchmark target. Expected one of: ${SUPPORTED_TARGETS.join(", ")}.`);
  }
  return target;
}

function resumeTarget(progress: AgentBenchmarkProgress, requestedTarget: string | undefined) {
  const groups = [
    ...(progress.activeGroups || []),
    ...(progress.pendingGroups || []),
    ...(progress.recentGroups || []),
  ];
  const ids = new Set<string>();
  for (const group of groups) {
    const target = SUPPORTED_TARGETS.find((id) =>
      group.key === buildGroupKey(id, group.providerProfile, group.thinkingMode),
    );
    if (!target) throw new Error(`Cannot identify the original benchmark group for ${progress.runId}.`);
    ids.add(target);
  }
  if (progress.localPrewarm) ids.add(requireSupportedTarget(progress.localPrewarm.targetId));

  // Stopping or failing mid-group can clear all group lists. The start event
  // stores the selected target IDs before the worker processes any samples.
  if (!ids.size) {
    for (const event of readExperimentTimeline({ kinds: ["benchmark"], statuses: ["started"] })) {
      if (event.relatedId !== progress.runId) continue;
      for (const id of event.targetIds || []) ids.add(requireSupportedTarget(id));
    }
  }
  const [savedTarget] = ids;
  if (ids.size !== 1 || !savedTarget) {
    throw new Error(`Cannot verify a single original target for ${progress.runId}; start a new run.`);
  }
  if (requestedTarget !== undefined && requireSupportedTarget(requestedTarget) !== savedTarget) {
    throw new Error(`Cannot resume ${progress.runId} with a different target; it belongs to ${savedTarget}.`);
  }
  return savedTarget;
}

export function validateLegacyResumeRequest(runId: string, body: BenchmarkRequestBody) {
  if (!runId.startsWith(MATH500_FULL_RUN_PREFIX) || body.benchmarkMode !== "dataset" ||
      body.datasetId !== "math-500-qualified" || body.datasetSampleLimit !== 500 || body.runs !== 1 ||
      body.contextWindow !== 8192 || body.providerProfile !== "balanced" || body.thinkingMode !== "standard" ||
      body.profileModes !== undefined || body.targetIds?.length !== 1) {
    return "Legacy checkpoint reuse requires the original full MATH-500 run and its fixed controls.";
  }
  const progress = readBenchmarkProgress(runId);
  if (!progress || progress.totalSamples !== 500 || progress.totalGroups !== 1) return "Cannot verify the original full MATH-500 job.";
  try {
    resumeTarget(progress, body.targetIds[0]);
  } catch (error) {
    return error instanceof Error ? error.message : "Cannot verify the original target.";
  }
}

function normalizeMaxTokens(value: number | undefined) {
  return Number.isFinite(value)
    ? Math.max(128, Math.min(Math.trunc(value as number), 1024))
    : 512;
}

export function startOfficialBenchmarkRun(
  action: OfficialBenchmarkRunAction,
  baseUrl: string,
) {
  const current = readOfficialBenchmarkRun();
  if (current.active) {
    throw new Error(
      `An official benchmark run is already active (${current.latestProgress?.runId || "unknown"}).`,
    );
  }
  const requestedRunId = action.runId?.trim();
  const runId =
    action.action === "resume" && requestedRunId
      ? requestedRunId
      : `${MATH500_FULL_RUN_PREFIX}${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${randomUUID().slice(0, 8)}`;
  if (!runId.startsWith(MATH500_FULL_RUN_PREFIX) || !/^[a-zA-Z0-9._-]+$/.test(runId)) {
    throw new Error("Only a previously issued MATH-500 full-run id can be resumed.");
  }
  let targetId: string;
  if (action.action === "resume") {
    const progress = readBenchmarkProgress(runId);
    if (!progress || progress.runId !== runId) {
      throw new Error(`No resumable progress exists for ${runId}.`);
    }
    targetId = resumeTarget(progress, action.targetId);
    const legacy = countLegacyBenchmarkCheckpoints(runId, buildGroupKey(targetId, "balanced", "standard"));
    if (legacy && action.reuseUnverifiedLegacy !== true) throw new Error(`旧作业的 ${legacy} 条检查点缺少可核对的模型变体。请选择沿用旧检查点续跑，或创建新作业。 Legacy model identity unavailable.`);
  } else {
    targetId = action.targetId === undefined ? SUPPORTED_TARGETS[0] : requireSupportedTarget(action.targetId);
  }

  const logDir = getLocalAgentDataPath("official-benchmark-runs");
  mkdirSync(logDir, { recursive: true });
  const logPath = path.join(logDir, `${runId}.log`);
  const output = openSync(logPath, "a");
  try {
    const child = spawn(
      process.execPath,
      [
        RUNNER_SCRIPT,
        "--base-url",
        baseUrl,
        "--run-id",
        runId,
        "--target-id",
        targetId,
        "--max-tokens",
        String(normalizeMaxTokens(action.maxTokens)),
        ...(action.action === "resume" && action.reuseUnverifiedLegacy === true ? ["--reuse-unverified-legacy"] : []),
      ],
      {
        cwd: process.cwd(),
        detached: true,
        stdio: ["ignore", output, output],
        env: process.env,
      },
    );
    child.unref();
    return { runId, pid: child.pid, logPath };
  } finally {
    closeSync(output);
  }
}
