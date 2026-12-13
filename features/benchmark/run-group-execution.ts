import {
  clearLocalBenchmarkRuntimePrewarmState,
  prepareLocalBenchmarkRuntime,
  releasePreparedLocalBenchmarkRuntime,
} from "@/features/benchmark/run-local-runtime-lifecycle";
import { recordLocalBenchmarkPrewarmFailure } from "@/features/benchmark/run-local-prewarm-failure";
import { runWithConcurrency } from "@/features/benchmark/run-concurrency";
import {
  runBenchmarkResultGroup,
  type BenchmarkResultGroupMode,
} from "@/features/benchmark/run-result-group";
import { assessBenchmarkTargetModalities } from "@/features/benchmark/model-capabilities";
import type { BenchmarkRunLifecycleRuntime } from "@/features/benchmark/run-lifecycle";
import type { BenchmarkPlan, PlannedSampleTask } from "@/features/benchmark/run-plan";
import type {
  AgentBenchmarkProfileBatchScope,
  AgentBenchmarkResult,
  BenchmarkLoadEvidence,
  AgentProviderProfile,
  AgentTarget,
  AgentThinkingMode,
} from "@/lib/agent/types";

const REMOTE_BENCHMARK_GROUP_CONCURRENCY = 2;

type BenchmarkGroupExecutionInput = {
  lifecycle: BenchmarkRunLifecycleRuntime;
  runId: string;
  resolvedPlan: BenchmarkPlan;
  contextWindow: number;
  requestedContextWindow: number;
  profileModes: BenchmarkResultGroupMode[];
  profileBatchScope: AgentBenchmarkProfileBatchScope;
  plannedTasks: PlannedSampleTask[];
  remoteComparisonTasks: PlannedSampleTask[];
  comparisonLocalContextWindow: number | null;
};

function hasRunnableBenchmarkTask(
  target: AgentTarget,
  tasks: PlannedSampleTask[],
) {
  return tasks.some((task) =>
    assessBenchmarkTargetModalities(
      target,
      task.requiredModalities || ["text"],
    ).every((assessment) => assessment.supported),
  );
}

export async function runLocalBenchmarkResultGroups({
  lifecycle,
  runId,
  localTargets,
  requestedProviderProfile,
  requestedThinkingMode,
  reuseUnverifiedLegacy,
  resolvedPlan,
  contextWindow,
  requestedContextWindow,
  profileModes,
  profileBatchScope,
  plannedTasks,
  remoteComparisonTasks,
  comparisonLocalContextWindow,
}: BenchmarkGroupExecutionInput & {
  localTargets: AgentTarget[];
  requestedProviderProfile: AgentProviderProfile;
  requestedThinkingMode: AgentThinkingMode;
  reuseUnverifiedLegacy: boolean;
}): Promise<AgentBenchmarkResult[]> {
  const results: AgentBenchmarkResult[] = [];

  for (const target of localTargets) {
    lifecycle.assertActive();
    if (resolvedPlan.executionBudget?.deadlineMs && Date.now() >= resolvedPlan.executionBudget.deadlineMs) break;
    if (!hasRunnableBenchmarkTask(target, plannedTasks)) {
      results.push(
        await runBenchmarkResultGroup({
          runId,
          target,
          mode: {
            providerProfile: requestedProviderProfile,
            thinkingMode: requestedThinkingMode,
          },
          resolvedPlan,
          contextWindow,
          requestedContextWindow,
          reuseUnverifiedLegacy,
          profileModes,
          profileBatchScope,
          plannedTasks,
          remoteComparisonTasks,
          comparisonLocalContextWindow,
          heartbeat: lifecycle.heartbeat,
        }),
      );
      continue;
    }
    let benchmarkBaseUrl: string | null;
    let loadEvidence: BenchmarkLoadEvidence | undefined;
    try {
      ({ benchmarkBaseUrl, loadEvidence } = await prepareLocalBenchmarkRuntime({
        runId,
        target,
      }));
    } catch (error) {
      clearLocalBenchmarkRuntimePrewarmState(runId);
      lifecycle.assertActive();
      results.push(
        recordLocalBenchmarkPrewarmFailure({
          runId,
          target,
          contextWindow,
          requestedContextWindow,
          providerProfile: requestedProviderProfile,
          thinkingMode: requestedThinkingMode,
          tasks: plannedTasks,
          warning: error instanceof Error ? error.message : "Prewarm failed.",
        }),
      );
      continue;
    }

    try {
      const group = await runBenchmarkResultGroup({
        runId,
        target,
        mode: {
          providerProfile: requestedProviderProfile,
          thinkingMode: requestedThinkingMode,
        },
        resolvedPlan,
        contextWindow,
        requestedContextWindow,
        reuseUnverifiedLegacy,
        profileModes,
        profileBatchScope,
        plannedTasks,
        remoteComparisonTasks,
        comparisonLocalContextWindow,
        heartbeat: lifecycle.heartbeat,
      });
      if (loadEvidence) group.loadEvidence = loadEvidence;
      results.push(group);
    } finally {
      await releasePreparedLocalBenchmarkRuntime({
        runId,
        benchmarkBaseUrl,
      });
    }
  }

  return results;
}

export async function runRemoteBenchmarkResultGroups({
  lifecycle,
  runId,
  remoteTargets,
  resolvedPlan,
  contextWindow,
  requestedContextWindow,
  profileModes,
  profileBatchScope,
  plannedTasks,
  remoteComparisonTasks,
  comparisonLocalContextWindow,
}: BenchmarkGroupExecutionInput & {
  remoteTargets: AgentTarget[];
}): Promise<AgentBenchmarkResult[]> {
  return runWithConcurrency(
    remoteTargets.flatMap((target) =>
      profileModes.map((mode) => () =>
        runBenchmarkResultGroup({
          runId,
          target,
          mode,
          resolvedPlan,
          contextWindow,
          requestedContextWindow,
          profileModes,
          profileBatchScope,
          plannedTasks,
          remoteComparisonTasks,
          comparisonLocalContextWindow,
          heartbeat: lifecycle.heartbeat,
        }),
      ),
    ),
    REMOTE_BENCHMARK_GROUP_CONCURRENCY,
    {
      beforeEach: () => lifecycle.assertActive(),
    },
  );
}
