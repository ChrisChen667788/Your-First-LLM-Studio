import { benchmarkModelIdentity } from "./model-identity";
import { scoreAndRecordBenchmarkSample } from "./score-and-record-sample";
import { normalizeContextWindow } from "@/lib/agent/metrics";
import { resolveEvaluationTarget } from "./evaluation-targets";
import {
  buildGroupKey,
  clampBenchmarkContextWindowForTarget,
  groupBenchmarkTasksByWorkload,
  type BenchmarkPlan,
  type PlannedSampleTask,
} from "@/features/benchmark/run-plan";
import { assertBenchmarkRunActive, BenchmarkControlError } from "@/features/benchmark/run-control";
import {
  prewarmTarget,
  restartLocalBenchmarkGateway,
} from "@/features/benchmark/run-local-prewarm";
import {
  buildBenchmarkResultFromSamples,
  createSkippedBenchmarkSample,
} from "@/features/benchmark/run-result-builders";
import { assessBenchmarkTargetModalities } from "@/features/benchmark/model-capabilities";
import {
  isFatalRemoteBenchmarkSampleFailure,
  isFatalLocalBenchmarkSampleFailure,
  isRetryableLocalBenchmarkSampleFailure,
  runBenchmarkSample,
} from "@/features/benchmark/run-sample-orchestration";
import {
  advanceBenchmarkRunSampleProgress,
  completeBenchmarkRunGroup,
  startBenchmarkRunGroup,
} from "@/features/benchmark/run-progress";
import {
  persistBenchmarkSampleCheckpoint,
  readBenchmarkSampleCheckpoint,
} from "@/features/benchmark/run-sample-checkpoint";
import type {
  AgentBenchmarkProfileBatchScope,
  AgentBenchmarkResult,
  AgentBenchmarkSample,
  AgentProviderProfile,
  AgentTarget,
  AgentThinkingMode,
} from "@/lib/agent/types";

const LOCAL_BENCHMARK_MAX_CONSECUTIVE_FATAL_FAILURES = 3;
const LOCAL_BENCHMARK_MAX_CONSECUTIVE_FATAL_FAILURES_PER_WORKLOAD = 2;

export type BenchmarkResultGroupMode = {
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
};

export type BenchmarkResultGroupInput = {
  unavailable?: string;
  runId: string;
  target: AgentTarget;
  mode: BenchmarkResultGroupMode;
  resolvedPlan: BenchmarkPlan;
  contextWindow: number;
  requestedContextWindow?: number;
  reuseUnverifiedLegacy?: boolean;
  profileModes: BenchmarkResultGroupMode[];
  profileBatchScope: AgentBenchmarkProfileBatchScope;
  plannedTasks: PlannedSampleTask[];
  remoteComparisonTasks: PlannedSampleTask[];
  comparisonLocalContextWindow: number | null;
  heartbeat?: (phase: string) => void;
};

function resolveTasksForBenchmarkGroup(input: BenchmarkResultGroupInput) {
  if (
    input.target.execution === "remote" &&
    input.profileModes.length > 1 &&
    input.profileBatchScope === "comparison-subset"
  ) {
    return input.remoteComparisonTasks;
  }
  return input.plannedTasks;
}

function resolveContextWindowForBenchmarkGroup(input: BenchmarkResultGroupInput) {
  if (input.target.execution === "remote" && input.comparisonLocalContextWindow) {
    return Math.min(
      normalizeContextWindow(input.contextWindow, 8192),
      input.comparisonLocalContextWindow,
    );
  }
  return clampBenchmarkContextWindowForTarget(input.target.id, input.contextWindow);
}

export async function runBenchmarkResultGroup(
  input: BenchmarkResultGroupInput,
): Promise<AgentBenchmarkResult> {
  const { runId, target, mode } = input;
  assertBenchmarkRunActive(runId);
  input.heartbeat?.(`running-group:${target.id}:${mode.providerProfile}:${mode.thinkingMode}`);

  const resolvedTarget = resolveEvaluationTarget(target, mode.thinkingMode);
  const effectiveContextWindow = resolveContextWindowForBenchmarkGroup(input);
  const groupKey = buildGroupKey(target.id, mode.providerProfile, mode.thinkingMode);
  const identity = benchmarkModelIdentity(resolvedTarget, input.requestedContextWindow ?? input.contextWindow, mode.thinkingMode);
  const recovery = input.resolvedPlan.executionBudget?.recovery;
  const attempts = input.resolvedPlan.executionBudget?.attempts;
  const checkpointRun = recovery?.namespace ?? runId;
  const checkpointKey = JSON.stringify([groupKey, identity.variantKey, identity.requestedContextWindow, effectiveContextWindow, ...(recovery ? [recovery.fingerprint] : [])]);
  const tasksForGroup = resolveTasksForBenchmarkGroup(input);

  startBenchmarkRunGroup(runId, {
    key: groupKey,
    targetLabel: target.label,
    providerProfile: mode.providerProfile,
    thinkingMode: mode.thinkingMode,
    execution: target.execution,
    sampleCount: tasksForGroup.length,
  });

  const runPlannedSample = async (task: PlannedSampleTask) => {
    assertBenchmarkRunActive(runId);
    recovery?.checkStorage();
    input.heartbeat?.(`running-sample:${target.id}:${task.workloadId}`);
    const journal = recovery?.checkpoints;
    const replay = await journal?.replay(target.id,task);
    const candidate = !journal && !attempts?.select && (identity.artifactRevision || identity.quantization)
      ? readBenchmarkSampleCheckpoint(checkpointRun, checkpointKey, task) : null;
    let checkpoint = candidate && (!candidate.runtimeEvidence?.actualArtifactRevision || candidate.runtimeEvidence.actualArtifactRevision === identity.artifactRevision)
      ? candidate : null;
    if (checkpoint && recovery) {
      const evidence = checkpoint.runtimeEvidence;
      if (!recovery.reusable[target.id] || evidence?.runtimeFingerprint !== recovery.reusable[target.id] ||
          evidence.actualArtifactRevision !== identity.artifactRevision || evidence.actualModel !== identity.requestedModel ||
          evidence.effectiveContextWindow !== effectiveContextWindow || evidence.effectiveThinkingMode !== mode.thinkingMode ||
          (identity.adapterDigest ?? null) !== evidence.actualAdapterDigest || (identity.adapterId ?? null) !== evidence.actualAdapterId)
        checkpoint = null;
    }
    if (!journal && !checkpoint && input.reuseUnverifiedLegacy) {
      const legacy = readBenchmarkSampleCheckpoint(runId, groupKey, task);
      if (legacy?.evaluation?.status === "scored") {
        checkpoint = { ...legacy, runtimeEvidence: undefined, legacyIdentityUnverified: true };
      }
    }
    if (checkpoint || replay) {
      const resumed = replay || { ...checkpoint!, resumedFromCheckpoint: true };
      advanceBenchmarkRunSampleProgress(runId, {
        ok: resumed.ok,
        targetLabel: target.label,
        providerProfile: mode.providerProfile,
        thinkingMode: mode.thinkingMode,
        workloadLabel: task.workloadLabel,
      });
      attempts?.record(target.id, resumed);
      return resumed;
    }
    const unsupportedModality = assessBenchmarkTargetModalities(
      target,
      task.requiredModalities || ["text"],
    ).find((assessment) => !assessment.supported);
    if (unsupportedModality || input.unavailable) {
      const docsSuffix = unsupportedModality?.officialDocsUrl
        ? ` Official documentation: ${unsupportedModality.officialDocsUrl}`
        : "";
      const skipped = createSkippedBenchmarkSample(
        task,
        input.unavailable || `Skipped ${target.label}: ${unsupportedModality?.reason}${docsSuffix}`,
      );
      advanceBenchmarkRunSampleProgress(runId, {
        ok: false,
        targetLabel: target.label,
        providerProfile: mode.providerProfile,
        thinkingMode: mode.thinkingMode,
        workloadLabel: task.workloadLabel,
      });
      if (!journal) persistBenchmarkSampleCheckpoint({ runId: checkpointRun, groupKey: checkpointKey, task, sample: skipped });
      return skipped;
    }
    assertBenchmarkRunActive(runId);
    await input.resolvedPlan.executionBudget?.beforeDispatch?.(resolvedTarget);
    assertBenchmarkRunActive(runId);
    journal?.begin(target.id,task);
    const startedAt = Date.now();
    let sample = await runBenchmarkSample(
      resolvedTarget,
      effectiveContextWindow,
      task.maxTokens,
      task.prompt,
      mode.providerProfile,
      {
        ensureGateway: false,
        singleAttempt: Boolean(input.resolvedPlan.executionBudget),
        privateRun: input.resolvedPlan.executionBudget?.privateRun,
        legacyOllama: input.resolvedPlan.executionBudget?.legacyOllama,
        personalOutputBudget: task.personalOutputBudget,
        workloadId: task.workloadId,
        thinkingMode: mode.thinkingMode,
        runId,
        media: task.media,
      },
    ).catch(error => {
      if (error instanceof BenchmarkControlError) {
        const cancelled = {
          run: task.sampleRun, itemId: task.itemId, ok: false, dispatched: true, warning: "cancelled",
          latencyMs: Math.max(0, Date.now() - startedAt), completionTokens: 0, totalTokens: 0,
          firstTokenLatencyMs: null, tokenThroughputTps: null,
        };
        journal?.received(target.id,task,cancelled);
        attempts?.record(target.id,cancelled);
      }
      throw error;
    });

    if (!input.resolvedPlan.executionBudget && target.execution === "local" && target.runtimeOwnership !== "user-managed" && isRetryableLocalBenchmarkSampleFailure(sample)) {
      const restarted = await restartLocalBenchmarkGateway(resolvedTarget.resolvedBaseUrl);
      if (restarted) {
        try {
          await prewarmTarget(target.id, runId);
          sample = await runBenchmarkSample(
            resolvedTarget,
            effectiveContextWindow,
            task.maxTokens,
            task.prompt,
            mode.providerProfile,
            {
              ensureGateway: false,
              personalOutputBudget: task.personalOutputBudget,
              workloadId: task.workloadId,
              thinkingMode: mode.thinkingMode,
              runId,
              media: task.media,
            },
          );
        } catch {
          // Keep the original failed sample if recovery also failed.
        }
      }
    }

    recovery?.checkStorage();
    const earlier = journal?.received(target.id,task,sample);
    if (earlier?.length) sample = { ...sample, priorAttempts: earlier };
    const finalSample = await scoreAndRecordBenchmarkSample(sample, task);
    journal?.graded(target.id,task,finalSample);
    attempts?.record(target.id, finalSample);

    if (!journal) persistBenchmarkSampleCheckpoint({
      runId: checkpointRun,
      groupKey: checkpointKey,
      task,
      sample: finalSample,
    });

    advanceBenchmarkRunSampleProgress(runId, {
      ok: finalSample.ok,
      targetLabel: target.label,
      providerProfile: mode.providerProfile,
      thinkingMode: mode.thinkingMode,
      workloadLabel: task.workloadLabel,
    });

    return finalSample;
  };

  let samples: AgentBenchmarkSample[];
  if (target.execution === "remote") {
    samples = await runRemoteBenchmarkResultGroupSamples({
      runId,
      target,
      tasksForGroup,
      runPlannedSample,
      mode,
    });
  } else {
    samples = await runLocalBenchmarkResultGroupSamples({
      runId,
      target,
      resolvedPlan: input.resolvedPlan,
      tasksForGroup,
      runPlannedSample,
      mode,
    });
  }

  const result = buildBenchmarkResultFromSamples({
    target,
    resolvedTarget,
    requestedContextWindow: identity.requestedContextWindow,
    contextWindow: effectiveContextWindow,
    providerProfile: mode.providerProfile,
    thinkingMode: mode.thinkingMode,
    samples,
  });
  completeBenchmarkRunGroup(runId, groupKey);
  return result;
}

async function runRemoteBenchmarkResultGroupSamples(input: {
  runId: string;
  target: AgentTarget;
  tasksForGroup: PlannedSampleTask[];
  runPlannedSample: (task: PlannedSampleTask) => Promise<AgentBenchmarkSample>;
  mode: BenchmarkResultGroupMode;
}) {
  const collected: AgentBenchmarkSample[] = [];

  for (let taskIndex = 0; taskIndex < input.tasksForGroup.length; taskIndex += 1) {
    assertBenchmarkRunActive(input.runId);
    const task = input.tasksForGroup[taskIndex];
    const sample = await input.runPlannedSample(task);
    collected.push(sample);

    if (isFatalRemoteBenchmarkSampleFailure(sample)) {
      const remainingTasks = input.tasksForGroup.slice(taskIndex + 1);
      const warning = `Skipped remaining ${input.target.label} samples after fatal remote target failure: ${sample.warning || "remote target unavailable"}`;
      for (const skippedTask of remainingTasks) {
        const skippedSample = createSkippedBenchmarkSample(skippedTask, warning);
        collected.push(skippedSample);
        advanceBenchmarkRunSampleProgress(input.runId, {
          ok: false,
          targetLabel: input.target.label,
          providerProfile: input.mode.providerProfile,
          thinkingMode: input.mode.thinkingMode,
          workloadLabel: skippedTask.workloadLabel,
        });
      }
      break;
    }
  }

  return collected;
}

async function runLocalBenchmarkResultGroupSamples(input: {
  runId: string;
  target: AgentTarget;
  resolvedPlan: BenchmarkPlan;
  tasksForGroup: PlannedSampleTask[];
  runPlannedSample: (task: PlannedSampleTask) => Promise<AgentBenchmarkSample>;
  mode: BenchmarkResultGroupMode;
}) {
  let localSamples: AgentBenchmarkSample[] | null = null;
  const collected: AgentBenchmarkSample[] = [];
  const workloadGroups =
    input.resolvedPlan.benchmarkMode === "suite"
      ? groupBenchmarkTasksByWorkload(input.tasksForGroup)
      : [{ workloadId: "default", workloadLabel: "default", tasks: input.tasksForGroup }];
  let consecutiveFatalFailures = 0;

  for (let groupIndex = 0; groupIndex < workloadGroups.length; groupIndex += 1) {
    const workloadGroup = workloadGroups[groupIndex];
    let consecutiveFatalFailuresInWorkload = 0;

    if (groupIndex > 0 && input.target.runtimeOwnership !== "user-managed" && input.resolvedPlan.benchmarkMode === "suite") {
      try {
        await prewarmTarget(input.target.id, input.runId);
      } catch {
        // Let the first sample in the next workload surface the failure; do not abort the whole run here.
      }
    }

    for (let taskIndex = 0; taskIndex < workloadGroup.tasks.length; taskIndex += 1) {
      assertBenchmarkRunActive(input.runId);
      const deadline = input.resolvedPlan.executionBudget?.deadlineMs;
      if (deadline && Date.now() >= deadline) return collected;
      const task = workloadGroup.tasks[taskIndex];
      const sample = await input.runPlannedSample(task);
      collected.push(sample);

      if (isFatalLocalBenchmarkSampleFailure(sample)) {
        consecutiveFatalFailures += 1;
        consecutiveFatalFailuresInWorkload += 1;
      } else {
        consecutiveFatalFailures = 0;
        consecutiveFatalFailuresInWorkload = 0;
      }

      if (
        input.resolvedPlan.benchmarkMode === "suite" &&
        consecutiveFatalFailuresInWorkload >= LOCAL_BENCHMARK_MAX_CONSECUTIVE_FATAL_FAILURES_PER_WORKLOAD
      ) {
        const remainingTasksInWorkload = workloadGroup.tasks.slice(taskIndex + 1);
        const warning = `Skipped remaining ${workloadGroup.workloadLabel} samples after repeated fatal local runtime failures.`;
        for (const skippedTask of remainingTasksInWorkload) {
          const skippedSample = createSkippedBenchmarkSample(skippedTask, warning);
          collected.push(skippedSample);
          advanceBenchmarkRunSampleProgress(input.runId, {
            ok: false,
            targetLabel: input.target.label,
            providerProfile: input.mode.providerProfile,
            thinkingMode: input.mode.thinkingMode,
            workloadLabel: skippedTask.workloadLabel,
          });
        }
        consecutiveFatalFailures = 0;
        consecutiveFatalFailuresInWorkload = 0;
        break;
      }

      if (consecutiveFatalFailures >= LOCAL_BENCHMARK_MAX_CONSECUTIVE_FATAL_FAILURES) {
        const remainingWorkloadTasks = workloadGroup.tasks.slice(taskIndex + 1);
        const remainingTasks = [
          ...remainingWorkloadTasks,
          ...workloadGroups.slice(groupIndex + 1).flatMap((group) => group.tasks),
        ];
        const warning = "Local benchmark group stopped early after repeated fatal local runtime failures.";
        for (const skippedTask of remainingTasks) {
          const skippedSample = createSkippedBenchmarkSample(skippedTask, warning);
          collected.push(skippedSample);
          advanceBenchmarkRunSampleProgress(input.runId, {
            ok: false,
            targetLabel: input.target.label,
            providerProfile: input.mode.providerProfile,
            thinkingMode: input.mode.thinkingMode,
            workloadLabel: skippedTask.workloadLabel,
          });
        }
        localSamples = collected;
        break;
      }
    }

    if (localSamples) {
      break;
    }
  }

  return localSamples || collected;
}
