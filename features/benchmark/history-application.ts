import { isSkippedBenchmarkSample } from "@/lib/agent/metrics";
import type { BenchmarkAnswerPage, BenchmarkHistoryListPage, BenchmarkHistoryResponse, BenchmarkHistoryRun } from "@/features/benchmark/contracts";
import { countBenchmarkRuleVerdicts, benchmarkHistoryAverages } from "@/features/benchmark/history-metrics";
import { buildBenchmarkReleaseEvidenceSummary } from "@/features/benchmark/release-evidence-summary";
import { readBenchmarkAnswerLog, readBenchmarkLogs, type StoredBenchmarkLog } from "@/lib/agent/log-store";
import { rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import { getManagedBenchmarkPromptSet } from "@/lib/agent/benchmark-prompt-set-store";
import { UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";

function summarizeRun(log: StoredBenchmarkLog): BenchmarkHistoryRun {
  return {
    id: log.id,
    hasFiveQuestionReview: log.fiveQuestionSnapshot?.length === 5,
    personalQuestionCount: log.personalCaseSnapshot?.length,
    runId: log.runId,
    generatedAt: log.generatedAt,
    prompt: log.prompt,
    benchmarkMode: log.benchmarkMode,
    promptSetId: log.promptSetId,
    promptSetLabel: log.promptSetLabel,
    datasetLabel: log.datasetLabel,
    suiteLabel: log.suiteLabel,
    contextWindow: log.contextWindow,
    runs: log.runs,
    providerProfile: log.providerProfile,
    thinkingMode: log.thinkingMode,
    results: log.results.map((result) => {
      return {
        modelIdentity: result.modelIdentity,
        targetId: result.targetId,
        targetLabel: result.targetLabel,
        execution: result.execution,
        providerProfile: result.providerProfile,
        thinkingMode: result.thinkingMode,
        runs: result.runs,
        okRuns: result.okRuns,
        passRate: result.passRate,
        ruleVerdicts: countBenchmarkRuleVerdicts(result.samples),
        ...benchmarkHistoryAverages(result.samples),
      };
    }),
  };
}

function listRunsBefore(logs: StoredBenchmarkLog[], endIndex: number): BenchmarkHistoryListPage {
  const benchmarkHistory: BenchmarkHistoryRun[] = [];
  for (let i = endIndex - 1; i >= 0; i--) {
    if (!logs[i].results.length) continue;
    if (benchmarkHistory.length === 20) {
      return { benchmarkHistory, nextCursor: benchmarkHistory[benchmarkHistory.length - 1].id };
    }
    benchmarkHistory.push(summarizeRun(logs[i]));
  }
  return { benchmarkHistory };
}

export function readEarlierBenchmarkRuns(beforeId: string): BenchmarkHistoryListPage | undefined {
  const logs = readBenchmarkLogs();
  const index = logs.findIndex((log) => log.id === beforeId);
  return index === -1 ? undefined : listRunsBefore(logs, index);
}

export function readBenchmarkStudioHistory(): BenchmarkHistoryResponse {
  const logs = readBenchmarkLogs();
  const benchmarkReleaseEvidenceSummary = buildBenchmarkReleaseEvidenceSummary({ logs: logs.slice(-1000) });
  return {
    generatedAt: benchmarkReleaseEvidenceSummary.generatedAt,
    ...listRunsBefore(logs, logs.length),
    benchmarkReleaseEvidenceSummary,
  };
}

export function readBenchmarkAnswerPage(runId: string, offset: number, ruleSetId?: string, originalFailuresOnly = false): BenchmarkAnswerPage | undefined {
  const log = readBenchmarkAnswerLog(runId);
  const snapshot: BenchmarkAnswerPage["questions"] | undefined =
    log?.personalCaseSnapshot ?? log?.fiveQuestionSnapshot;
  if (!log || !snapshot?.length) return undefined;
  // The filter uses recorded outcomes so changing the rescore version can
  // reveal a fixed regression without making that question disappear.
  const failureIds = new Set<string>();
  for (const group of log.results) {
    for (const sample of group.samples) {
      if (sample.itemId && !isSkippedBenchmarkSample(sample) && (!sample.ok || (sample.passed === false && (!sample.evaluation || sample.evaluation.status === "scored")))) {
        failureIds.add(sample.itemId);
      }
    }
  }
  const sourceIndexes = snapshot.map((_, index) => index);
  const failedIndexes = sourceIndexes.filter((i) => failureIds.has(snapshot[i].itemId));
  const indexes = originalFailuresOnly ? failedIndexes : sourceIndexes;
  if (offset !== 0 && offset >= indexes.length) return undefined;
  const sourceGroups = new Map<string, { number: number; label: string }>();
  for (const { sourceGroupId, source } of snapshot) {
    if (source && sourceGroupId && sourceGroupId !== UNASSIGNED_LEGACY_SOURCE_GROUP && !sourceGroups.has(sourceGroupId)) {
      sourceGroups.set(sourceGroupId, { number: sourceGroups.size + 1, label: source });
    }
  }
  const pageIndexes = indexes.slice(offset, offset + 5);
  const questions = pageIndexes.map((i) => {
    const q = snapshot[i];
    const sourceGroup = q.sourceGroupId && sourceGroups.get(q.sourceGroupId);
    return sourceGroup ? { ...q, sourceGroup } : q;
  });
  const ids = new Set(questions.map((question) => question.itemId));
  const ruleSet = ruleSetId ? getManagedBenchmarkPromptSet(ruleSetId) : undefined;
  if (ruleSetId && !ruleSet) return undefined;
  const revisions = new Map(ruleSet?.personalCases?.map((row) => [row.caseId, row]));
  const rulesByItem = new Map(questions.map((q) => {
    // Five-question logs used the original item ID as the stable case ID.
    const revision = revisions.get(q.caseId ?? q.itemId);
    return [q.itemId, revision?.prompt === q.prompt ? revision.jsonRule : undefined];
  }));
  return {
    ...(ruleSetId && { ruleSetId }),
    offset,
    total: indexes.length,
    originalFailureCount: failedIndexes.length,
    questionNumbers: pageIndexes.map((i) => i + 1),
    runs: log.runs,
    questions,
    results: log.results.map(({ targetId, targetLabel, resolvedModel, modelIdentity, providerProfile, thinkingMode, samples }) => ({
      targetId, targetLabel, resolvedModel, modelIdentity, providerProfile, thinkingMode,
      samples: samples.filter((sample) => sample.itemId && ids.has(sample.itemId))
        .map((sample) => {
          const { itemId, run, ok, runtimeEvidence, outputText, outputPreview, warning, score, passed, evaluation, finishReason, outputTruncated, outputBudgetTokens } = sample;
          const rule = itemId && rulesByItem.get(itemId);
          const question = questions.find((q) => q.itemId === itemId);
          return {
            itemId, run, ok, runtimeEvidence, outputText, outputPreview: outputText ? undefined : outputPreview, warning,
            score, passed, evaluation, finishReason: finishReason || "unknown", outputTruncated, outputBudgetTokens,
            skipped: isSkippedBenchmarkSample(sample),
            firstTokenLatencyMs: sample.firstTokenLatencyMs,
            firstVisibleTokenLatencyMs: sample.firstVisibleTokenLatencyMs,
            ...(rule && question && { rescore: rescorePersonalAnswer(sample, rule, ruleSetId + ":" + (question.caseId ?? question.itemId)) }),
          };
        }),
    })),
  };
}
