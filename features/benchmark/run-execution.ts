import { restrictedTask } from "./private-scope";
import type { BenchmarkPlan, BenchmarkRequestBody } from "@/features/benchmark/run-plan";
import {
  runLocalBenchmarkResultGroups,
  runRemoteBenchmarkResultGroups,
} from "@/features/benchmark/run-group-execution";
import { completeBenchmarkRunExecution } from "@/features/benchmark/run-completion-policy";
import {
  advanceRuntimeRecoveryCheckpoint,
  startRuntimeRecoveryCheckpoint,
} from "@/features/models/runtime-recovery-performance";
import {
  buildBenchmarkRunSuccessOutcome,
  buildBenchmarkRunValidationErrorOutcome,
  type BenchmarkRunExecutionOutcome,
} from "@/features/benchmark/run-execution-outcome";
import {
  createBenchmarkRunRequestContext,
  initializeBenchmarkRunRequestProgress,
} from "@/features/benchmark/run-request-context";
import { withTelemetrySpan } from "@/features/telemetry/trace-adapter";
import type { BenchmarkRunLifecycleRuntime } from "@/features/benchmark/run-lifecycle";
import type { AgentBenchmarkResult } from "@/lib/agent/types";

const BENCHMARK_WORKER_HEARTBEAT_MS = 5000;

async function executeBenchmarkResultGroups({
  lifecycle,
  requestContext,
}: {
  lifecycle: BenchmarkRunLifecycleRuntime;
  requestContext: Exclude<
    ReturnType<typeof createBenchmarkRunRequestContext>,
    { error: string }
  >;
}): Promise<AgentBenchmarkResult[]> {
  return [
    ...(await runLocalBenchmarkResultGroups({
      lifecycle,
      runId: requestContext.runId,
      localTargets: requestContext.localTargets,
      requestedProviderProfile: requestContext.requestedProviderProfile,
      requestedThinkingMode: requestContext.requestedThinkingMode,
      reuseUnverifiedLegacy: requestContext.reuseUnverifiedLegacy,
      resolvedPlan: requestContext.resolvedPlan,
      contextWindow: requestContext.contextWindow,
      requestedContextWindow: requestContext.requestedContextWindow,
      profileModes: requestContext.profileModes,
      profileBatchScope: requestContext.profileBatchScope,
      plannedTasks: requestContext.plannedTasks,
      remoteComparisonTasks: requestContext.remoteComparisonTasks,
      comparisonLocalContextWindow:
        requestContext.progressPlan.comparisonLocalContextWindow,
    })),
    ...(await runRemoteBenchmarkResultGroups({
      lifecycle,
      runId: requestContext.runId,
      remoteTargets: requestContext.remoteTargets,
      resolvedPlan: requestContext.resolvedPlan,
      contextWindow: requestContext.contextWindow,
      requestedContextWindow: requestContext.requestedContextWindow,
      profileModes: requestContext.profileModes,
      profileBatchScope: requestContext.profileBatchScope,
      plannedTasks: requestContext.plannedTasks,
      remoteComparisonTasks: requestContext.remoteComparisonTasks,
      comparisonLocalContextWindow:
        requestContext.progressPlan.comparisonLocalContextWindow,
    })),
  ];
}

export async function executeBenchmarkRunRequest({
  body,
  lifecycle,
  executionBudget,
}: {
  executionBudget?: BenchmarkPlan["executionBudget"];
  body: BenchmarkRequestBody;
  lifecycle: BenchmarkRunLifecycleRuntime;
}): Promise<BenchmarkRunExecutionOutcome> {
  const runId = lifecycle.ensureRunId();
  const requestContext = createBenchmarkRunRequestContext({
    body,
    runId,
  });
  if ("error" in requestContext) {
    return buildBenchmarkRunValidationErrorOutcome(requestContext.error);
  }

  const restricted = requestContext.resolvedPlan.personalCaseSnapshot?.some(restrictedTask);
  // A hook alone cannot guarantee that inference uses the private transport.
  if ((restricted || executionBudget?.privateRun) &&
      (executionBudget?.privateRun !== true || !executionBudget.beforeDispatch || requestContext.remoteTargets.length))
    return buildBenchmarkRunValidationErrorOutcome("LOCAL_SCOPE_BLOCKED");
  requestContext.resolvedPlan.executionBudget = executionBudget;
  const attempts = executionBudget?.attempts;
  if (attempts?.select) {
    if (requestContext.remoteTargets.length) return buildBenchmarkRunValidationErrorOutcome("失败重试仅允许冻结的本地配置。");
    const select = attempts.select;
    const progress = requestContext.progressPlan;
    progress.plannedGroups = progress.plannedGroups.map((group, i) => ({
      ...group,
      sampleCount: requestContext.plannedTasks.filter(task => select(requestContext.localTargets[i].id, task)).length,
    })).filter(group => group.sampleCount > 0);
    progress.totalGroups = progress.plannedGroups.length;
    progress.totalSamples = progress.plannedGroups.reduce((n, group) => n + group.sampleCount, 0);
    if (progress.totalSamples !== attempts.selectedCount)
      return buildBenchmarkRunValidationErrorOutcome("失败请求与冻结题单不一致，已停止派发。");
  }
  return withTelemetrySpan(
    "benchmark.run",
    {
      "benchmark.run.id": runId,
      "benchmark.target.count": requestContext.targetIds.length,
      "benchmark.task.count": requestContext.plannedTasks.length,
      "benchmark.remote.comparison.enabled":
        requestContext.remoteComparisonTasks.length > 0,
    },
    async () => {
      lifecycle.register();
      lifecycle.setResponseContext(requestContext.responseContext);
      initializeBenchmarkRunRequestProgress(requestContext);
      lifecycle.startHeartbeat(BENCHMARK_WORKER_HEARTBEAT_MS);
      const checkpoint = startRuntimeRecoveryCheckpoint({
        operation: "benchmark",
        targetId: requestContext.targetIds.join(","),
        targetLabel: `Benchmark ${runId}`,
        safeBoundary: {
          kind: "benchmark-run-initialized",
          reference: runId,
          summary: "Benchmark run metadata and progress plan persisted before execution.",
        },
      });

      try {
        const resumed = advanceRuntimeRecoveryCheckpoint({
          checkpointId: checkpoint.id,
          state: "resumed",
          reason: "Benchmark execution began from its persisted run boundary.",
        });
        const results = await executeBenchmarkResultGroups({
          lifecycle,
          requestContext,
        });
        const payload = completeBenchmarkRunExecution({
          responseContext: requestContext.responseContext,
          results: attempts ? attempts.combine(results) : results,
          targetIds: requestContext.targetIds,
          experimentContext: requestContext.experimentContext,
        });
        advanceRuntimeRecoveryCheckpoint({
          checkpointId: resumed.id,
          state: payload.ok ? "completed" : "failed",
          reason: payload.ok ? "Benchmark result groups completed and passed completion policy."
            : payload.warning || "No benchmark samples completed successfully.",
        });
        return buildBenchmarkRunSuccessOutcome(payload);
      } catch (error) {
        advanceRuntimeRecoveryCheckpoint({
          checkpointId: checkpoint.id,
          state: "failed",
          reason: error instanceof Error ? error.message : "Benchmark execution failed.",
        });
        throw error;
      } finally {
        lifecycle.stopHeartbeat();
      }
    },
  );
}
