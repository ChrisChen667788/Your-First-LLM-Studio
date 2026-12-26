import { normalizeChoiceRule, replayChoice } from "@/lib/agent/benchmark-choice";
import { BENCHMARK_OUTPUT_LIMIT, normalizePersonalJsonRule, rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { isClippedAnswer } from "./answer-completeness";
import { publicShards, publicSource } from "./public-catalog";
import { callState, isFailedRequest, priorRequests, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";
import type { UpgradeDetail } from "./upgrade-session";

// A round counts comparisons. An attempt counts dispatches for just one model on that round.
// Missing records and legacy prewarm failures cannot establish an attempt number.
export function requestOrdinal(sample?: AgentBenchmarkSample) {
  if (!sample) return null;
  const state = callState(sample);
  if (state === "skipped" || state === "unknown") return null;
  const attempts = priorRequests(sample);
  if (attempts.some(a => a.state === "unknown")) return null;
  if (state === "reused" && attempts.at(-1)?.state !== "completed") return null;
  return attempts.length || null;
}

export function savedTask(input: UpgradeReportInput, pair: UpgradePair) {
  if (!pair.sameCase) return;
  const snapshot = input.log.personalCaseSnapshot?.find(task => task.caseId === pair.caseId);
  if (!snapshot || snapshot.prompt !== pair.prompt || snapshot.sourceGroupId !== pair.sourceGroupId) return;
  const shard = snapshot.choiceRule && publicShards.find(s => s.id === snapshot.choiceRule?.shardId &&
    s.locale === snapshot.choiceRule.locale && snapshot.source === publicSource(s));
  return { snapshot, shard };
}

function replayable(sample: AgentBenchmarkSample | undefined) {
  return sample?.ok && !sample.skipped && sample.dispatched !== false && typeof sample.outputText === "string" &&
    !isClippedAnswer(sample) && (sample.outputTruncated === false || sample.outputText.length < BENCHMARK_OUTPUT_LIMIT);
}

// Reuse the exact offline graders. Never merge this diagnostic replay into the saved evaluation.
export function replayAnswer(input: UpgradeReportInput, pair: UpgradePair, side: UpgradeSide) {
  const task = savedTask(input, pair);
  const sample = pair[side];
  if (pair.preference || !task || !sample || !replayable(sample)) return;
  const { jsonRule, choiceRule, itemId } = task.snapshot;
  if (!itemId || itemId !== sample.itemId || !!jsonRule === !!choiceRule) return;
  try {
    const score = choiceRule ? replayChoice(sample, normalizeChoiceRule(choiceRule), itemId) :
      jsonRule ? rescorePersonalAnswer(sample, normalizePersonalJsonRule(jsonRule), itemId) : undefined;
    if (!score?.evaluation) return;
    const original = sample.evaluation;
    return {
      passed: score.passed, version: score.evaluation.evaluatorVersion, grader: score.evaluation.evaluatorId,
      sameGrade: original?.status === "scored" && score.evaluation.status === "scored" &&
        typeof sample.passed === "boolean" ? sample.passed === score.passed : null,
      sameVersion: original?.evaluatorId === score.evaluation.evaluatorId &&
        original.evaluatorVersion === score.evaluation.evaluatorVersion && original.configId === itemId,
      checks: score.evaluation.checks?.filter(c => c.status === "fail"),
    };
  } catch {
    // An invalid historical rule must not crash the report or fall back to a different rule.
    return;
  }
}

export function repairStep(pair: UpgradePair, side: UpgradeSide, hardFailure: boolean) {
  const sample = pair[side];
  const state = callState(sample);
  if (!pair.sameCase) return "evidence";
  if (state === "missing" || state === "unknown") return "inspect";
  if (state === "skipped") return "resume";
  if (state === "failed") return "reconnect";
  if (state === "oom") return "memory";
  if (state === "timeout" || state === "cancelled") return "retry";
  if (!replayable(sample)) return "incomplete";
  if (pair.preference && pair.canVote) return "review";
  if (!(side === "baseline" ? pair.baselineVerified : pair.candidateVerified)) return "evidence";
  if (pair.preference) return hardFailure ? "criteria" : null;
  if (sample?.evaluation?.status === "manual-review") return "manual";
  const other = side === "baseline" ? pair.candidate?.evaluation : pair.baseline?.evaluation;
  if (sample?.evaluation?.status !== "scored" || sample.passed !== true ||
      (other && (sample.evaluation.evaluatorId !== other.evaluatorId ||
        sample.evaluation.evaluatorVersion !== other.evaluatorVersion ||
        sample.evaluation.configId !== other.configId))) return "replay";
  return hardFailure ? "criteria" : null;
}

// Reuse and retry buttons must describe exactly the same set of requests as the recovery panel.
export function retryScope({ session, evaluation }: UpgradeDetail) {
  const job = session.jobs.evaluation;
  const targets = session.recovery?.targets;
  if (!evaluation || !job?.runId || (evaluation.runId && evaluation.runId !== job.runId) ||
    job.status === "running" || !targets ||
    (!job.retryable && job.status === "completed")) return;
  const count = evaluation.results.reduce((n, g) => n + g.samples.filter(isFailedRequest).length, 0);
  const blocked = evaluation.results.some(group => group.samples.some(sample => sample.ok) &&
    !targets.some(t => t.targetId === group.targetId && t.canReuse));
  return { count, blocked, runId: job.runId };
}
