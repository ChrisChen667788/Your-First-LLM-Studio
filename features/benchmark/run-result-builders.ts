import { captureMath500Binding } from "./math500-item-binding";
import { isSkippedBenchmarkSample } from "@/lib/agent/metrics";
import { benchmarkModelIdentity } from "./model-identity";
import {
  average,
  averageNullable,
  buildPercentiles,
} from "@/features/benchmark/run-results";
import type { PlannedSampleTask } from "@/features/benchmark/run-plan";
import type {
  AgentBenchmarkResult,
  AgentBenchmarkSample,
  AgentProviderProfile,
  AgentTarget,
  AgentThinkingMode,
  ResolvedTarget,
} from "@/lib/agent/types";

function unexecutedBenchmarkSample(
  task: PlannedSampleTask,
  warning: string,
  skipped: boolean,
): AgentBenchmarkSample {
  return {
    run: task.sampleRun,
    workloadId: task.workloadId,
    workloadLabel: task.workloadLabel,
    itemId: task.itemId,
    ...captureMath500Binding(task),
    expectedAnswerPreview: task.expectedAnswerPreview,
    requiredModalities: task.requiredModalities,
    firstTokenLatencyMs: null,
    latencyMs: 0,
    completionTokens: 0,
    totalTokens: 0,
    tokenThroughputTps: null,
    outputPreview: "",
    ok: false,
    skipped,
    dispatched: false,
    warning,
  };
}

export function createSkippedBenchmarkSample(task: PlannedSampleTask, warning: string) {
  return unexecutedBenchmarkSample(task, warning, true);
}

export function buildBenchmarkResultFromSamples(input: {
  target: AgentTarget;
  resolvedTarget: ResolvedTarget;
  requestedContextWindow: number;
  contextWindow: number;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  samples: AgentBenchmarkSample[];
}): AgentBenchmarkResult {
  const okSamples = input.samples.filter((sample) => sample.ok);
  const scoredSamples = input.samples.filter((sample) => typeof sample.score === "number");
  const passSamples = input.samples.filter((sample) => typeof sample.passed === "boolean");
  const skippedSamples = input.samples.filter(isSkippedBenchmarkSample);
  const firstSkipWarning = skippedSamples.find((sample) => sample.warning)?.warning || null;

  return {
    modelIdentity: benchmarkModelIdentity(input.resolvedTarget, input.requestedContextWindow, input.thinkingMode, input.samples),
    targetId: input.target.id,
    targetLabel: input.target.label,
    providerLabel: input.target.providerLabel,
    execution: input.target.execution,
    resolvedModel: input.resolvedTarget.resolvedModel,
    contextWindow: input.contextWindow,
    providerProfile: input.providerProfile,
    thinkingMode: input.thinkingMode,
    runs: input.samples.length,
    okRuns: okSamples.length,
    skippedRuns: skippedSamples.length,
    skipSummary: firstSkipWarning,
    avgFirstTokenLatencyMs: average(okSamples.map((sample) => sample.firstTokenLatencyMs)),
    avgLatencyMs: average(okSamples.map((sample) => sample.latencyMs)),
    avgTokenThroughputTps: average(okSamples.map((sample) => sample.tokenThroughputTps)),
    avgScore: averageNullable(scoredSamples.map((sample) => sample.score)),
    passRate: passSamples.length
      ? Number(((passSamples.filter((sample) => sample.passed).length / passSamples.length) * 100).toFixed(2))
      : null,
    scoredSamples: scoredSamples.length,
    firstTokenLatencyPercentiles: buildPercentiles(okSamples.map((sample) => sample.firstTokenLatencyMs)),
    totalLatencyPercentiles: buildPercentiles(okSamples.map((sample) => sample.latencyMs)),
    tokenThroughputPercentiles: buildPercentiles(okSamples.map((sample) => sample.tokenThroughputTps)),
    samples: input.samples,
  };
}

export function buildFailedBenchmarkResult(input: {
  target: AgentTarget;
  resolvedTarget: ResolvedTarget;
  requestedContextWindow?: number;
  contextWindow: number;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  tasks: PlannedSampleTask[];
  warning: string;
}): AgentBenchmarkResult {
  return {
    targetId: input.target.id,
    targetLabel: input.target.label,
    providerLabel: input.target.providerLabel,
    execution: input.target.execution,
    modelIdentity: benchmarkModelIdentity(input.resolvedTarget, input.requestedContextWindow ?? input.contextWindow, input.thinkingMode),
    resolvedModel: input.resolvedTarget.resolvedModel,
    contextWindow: input.contextWindow,
    providerProfile: input.providerProfile,
    thinkingMode: input.thinkingMode,
    runs: input.tasks.length,
    okRuns: 0,
    skippedRuns: 0,
    avgFirstTokenLatencyMs: 0,
    avgLatencyMs: 0,
    avgTokenThroughputTps: 0,
    firstTokenLatencyPercentiles: buildPercentiles([]),
    totalLatencyPercentiles: buildPercentiles([]),
    tokenThroughputPercentiles: buildPercentiles([]),
    samples: input.tasks.map((task) => unexecutedBenchmarkSample(task, input.warning, false)),
  };
}
