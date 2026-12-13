import { isSkippedBenchmarkSample } from "@/lib/agent/metrics";
import { computeComparisonsToLast } from "@/features/benchmark/run-results";
import type { BenchmarkPlan } from "@/features/benchmark/run-plan";
import type {
  AgentBenchmarkResponse,
  AgentBenchmarkResult,
  AgentBenchmarkProfileBatchScope,
  AgentProviderProfile,
  AgentThinkingMode,
} from "@/lib/agent/types";

export type BenchmarkRunPayloadContext = {
  runId: string;
  plan: BenchmarkPlan;
  contextWindow: number;
  runs: number;
  runNote?: string;
  profileBatchScope?: AgentBenchmarkProfileBatchScope;
  profileModes: Array<{
    providerProfile: AgentProviderProfile;
    thinkingMode: AgentThinkingMode;
  }>;
  results: AgentBenchmarkResult[];
};

export function createBenchmarkRunPayloadContext({
  runId,
  plan,
  contextWindow,
  runs,
  runNote,
  profileBatchScope,
  profileModes,
}: Omit<BenchmarkRunPayloadContext, "results" | "profileBatchScope"> & {
  profileBatchScope: AgentBenchmarkProfileBatchScope;
}): BenchmarkRunPayloadContext {
  return {
    runId,
    plan,
    contextWindow,
    runs,
    runNote,
    profileBatchScope: profileModes.length > 1 ? profileBatchScope : undefined,
    profileModes,
    results: [],
  };
}

export function buildBenchmarkRunPayload(
  context: BenchmarkRunPayloadContext,
  inputResults: AgentBenchmarkResult[] = context.results,
): AgentBenchmarkResponse {
  const anySuccessfulSample = inputResults.some((result) => result.okRuns > 0);
  const deadline = context.plan.executionBudget?.deadlineMs;
  const budgetExpiredBeforeFirstSample = deadline !== undefined && Date.now() >= deadline &&
    !inputResults.some(result => result.samples.length > 0);
  const allSamplesSkipped =
    inputResults.length > 0 &&
    inputResults.every(
      (result) => result.runs > 0 && result.skippedRuns === result.runs,
    );
  return {
    ok: anySuccessfulSample || allSamplesSkipped || budgetExpiredBeforeFirstSample,
    warning: budgetExpiredBeforeFirstSample
      ? "已到机时上限，尚未派发样本。未运行的题目保留为未测。"
      : allSamplesSkipped
      ? "Benchmark completed with skips because none of the selected targets support every required task modality."
      : !anySuccessfulSample
        ? inputResults.flatMap((result) => result.samples).find((sample) => sample.warning && !isSkippedBenchmarkSample(sample))?.warning
        : undefined,
    generatedAt: new Date().toISOString(),
    benchmarkMode: context.plan.benchmarkMode,
    prompt: context.plan.prompt,
    runNote: context.runNote,
    promptSetId: context.plan.promptSetId,
    promptSetLabel: context.plan.promptSetLabel,
    promptSetPromptCount: context.plan.promptSetPromptCount,
    fiveQuestionSnapshot: context.plan.fiveQuestionSnapshot,
    personalCaseSnapshot: context.plan.personalCaseSnapshot,
    datasetId: context.plan.datasetId,
    datasetLabel: context.plan.datasetLabel,
    datasetSourceLabel: context.plan.datasetSourceLabel,
    datasetSourceUrl: context.plan.datasetSourceUrl,
    datasetSampleCount: context.plan.datasetSampleCount,
    suiteId: context.plan.suiteId,
    suiteLabel: context.plan.suiteLabel,
    suiteWorkloadCount: context.plan.suiteWorkloadCount,
    workloads: context.plan.workloads,
    contextWindow: context.contextWindow,
    runs: context.runs,
    providerProfile:
      context.profileModes.length === 1
        ? context.profileModes[0].providerProfile
        : undefined,
    thinkingMode:
      context.profileModes.length === 1
        ? context.profileModes[0].thinkingMode
        : undefined,
    runId: context.runId,
    profileBatchScope: context.profileBatchScope,
    profileModes: context.profileModes.length > 1 ? context.profileModes : undefined,
    comparisonsToLast: computeComparisonsToLast(
      inputResults,
      context.contextWindow,
      {
        ...context.plan,
        profileBatchScope: context.profileBatchScope,
      },
    ),
    results: inputResults,
  };
}
