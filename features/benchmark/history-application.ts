import { isSkippedBenchmarkSample } from "@/lib/agent/metrics";
import type { BenchmarkAnswerPage, BenchmarkHistoryListPage, BenchmarkHistoryResponse, BenchmarkHistoryRun } from "@/features/benchmark/contracts";
import { countBenchmarkRuleVerdicts, benchmarkHistoryAverages } from "@/features/benchmark/history-metrics";
import { buildBenchmarkReleaseEvidenceSummary } from "@/features/benchmark/release-evidence-summary";
import { readBenchmarkReleaseEvidence } from "@/lib/agent/benchmark-release-evidence-store";
import type { LogIndex } from "@/lib/agent/benchmark-log-index";
import { readBenchmarkAnswerLog, withBenchmarkLogIndex, type StoredBenchmarkLog } from "@/lib/agent/log-store";
import { normalizeChoiceRule, replayChoice, scoreChoice } from "@/lib/agent/benchmark-choice";
import type { AgentBenchmarkSample, BenchmarkPersonalCase } from "@/lib/agent/types";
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

function listRunsBefore({rows,read}: LogIndex, endIndex: number): BenchmarkHistoryListPage {
  const benchmarkHistory: BenchmarkHistoryRun[] = [];
  for (let i = endIndex - 1; i >= 0; i--) {
    if (!rows[i].hasResults) continue;
    if (benchmarkHistory.length === 20) {
      return { benchmarkHistory, nextCursor: benchmarkHistory[benchmarkHistory.length - 1].id };
    }
    benchmarkHistory.push(summarizeRun(read(rows[i])));
  }
  return { benchmarkHistory };
}

export function readEarlierBenchmarkRuns(beforeId: string): BenchmarkHistoryListPage | undefined {
  return withBenchmarkLogIndex(index => {
    const end = index.rows.findIndex(row => row.id === beforeId);
    return end === -1 ? undefined : listRunsBefore(index, end);
  });
}

export function readBenchmarkStudioHistory(): BenchmarkHistoryResponse {
  const evidence = readBenchmarkReleaseEvidence();
  const pinned = new Set(evidence.map(item => item.runId));
  return withBenchmarkLogIndex(index => {
    // Keep the release summary's original 1,000-entry horizon, loading only
    // the last matching attempt per pin. A resumed run may have several IDs.
    const matches = new Map<string, LogIndex["rows"][number]>();
    for (const row of index.rows.slice(-1000)) {
      if (row.runId && pinned.has(row.runId)) matches.set(row.runId, row);
    }
    const logs = Array.from(matches.values(), index.read);
    const benchmarkReleaseEvidenceSummary = buildBenchmarkReleaseEvidenceSummary({ evidence, logs });
    return {
      generatedAt: benchmarkReleaseEvidenceSummary.generatedAt,
      ...listRunsBefore(index, index.rows.length),
      benchmarkReleaseEvidenceSummary,
    };
  });
}

type ArchivedTask = BenchmarkAnswerPage["questions"][number];

function rescoreArchivedAnswer(
  sample: AgentBenchmarkSample,
  task: ArchivedTask,
  revision?: BenchmarkPersonalCase,
  ruleSetId?: string,
) {
  if (ruleSetId && revision?.prompt !== task.prompt) return undefined;
  const config = ruleSetId ? ruleSetId + ":" + (task.caseId ?? task.itemId) : task.itemId;
  if (!task.choiceRule) return revision?.jsonRule && rescorePersonalAnswer(sample, revision.jsonRule, config);
  if (task.jsonRule || revision?.jsonRule) return undefined;
  // Never replay another locale, shard or material just because case IDs match.
  // A user-selected revision may change the gold letter for the same task.
  if (ruleSetId && (!revision?.choiceRule || revision.sourceGroupId !== task.sourceGroupId ||
      revision.source !== task.source || revision.scenario !== task.scenario)) return undefined;
  let frozen, next;
  try {
    frozen = normalizeChoiceRule(task.choiceRule);
    next = revision ? normalizeChoiceRule(revision.choiceRule) : frozen;
  } catch { return undefined; }
  if (next.itemKey !== frozen.itemKey || next.shardId !== frozen.shardId || next.locale !== frozen.locale)
    return undefined;
  const original = sample.evaluation;
  if (sample.skipped || sample.dispatched === false || original?.status !== "scored" ||
      original.evaluatorId !== "choice-v1" || original.evaluatorVersion !== "1" ||
      original.configId !== task.itemId || original.extractedGold?.length !== 1 ||
      original.extractedGold[0] !== frozen.answer || typeof sample.passed !== "boolean")
    return scoreChoice(null, next, config);
  const replay = replayChoice(sample, frozen, task.itemId);
  if (replay.passed !== sample.passed ||
      JSON.stringify(replay.evaluation?.extractedPrediction) !== JSON.stringify(original.extractedPrediction))
    return scoreChoice(null, next, config);
  return revision ? replayChoice(sample, next, config) : replay;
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
      if (sample.itemId && sample.dispatched !== false && !sample.skipped && !isSkippedBenchmarkSample(sample) && (!sample.ok || (sample.passed === false && (!sample.evaluation || sample.evaluation.status === "scored")))) {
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
  const questionsByItem = new Map(questions.map(q => [q.itemId, q]));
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
          const question = itemId && questionsByItem.get(itemId);
          // Five-question logs used itemId as their stable case ID.
          const rescore = question && rescoreArchivedAnswer(sample, question, revisions.get(question.caseId ?? question.itemId), ruleSetId);
          return {
            itemId, run, ok, runtimeEvidence, outputText, outputPreview: outputText ? undefined : outputPreview, warning,
            score, passed, evaluation, finishReason: finishReason || "unknown", outputTruncated, outputBudgetTokens,
            skipped: sample.dispatched === false || !!sample.skipped || isSkippedBenchmarkSample(sample),
            firstTokenLatencyMs: sample.firstTokenLatencyMs,
            firstVisibleTokenLatencyMs: sample.firstVisibleTokenLatencyMs,
            ...(rescore && { rescore }),
          };
        }),
    })),
  };
}
