import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { normalizeContextWindow } from "@/lib/agent/metrics";
import { judgementCases } from "./private-judgement";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradeSession, UpgradeSettings } from "./upgrade-session";

// 1-based positions in the frozen selection. Pilot rows follow the main sample.
// Do not persist model URLs, token IDs or copies of private prompts here.
export type LengthObservation = {
  position: number;
  side: 0 | 1;
  rendered: number;
  maximum: number | null;
};

export function lengthTasks(plan: UpgradePlan) {
  return [...plan.selected, ...judgementCases(plan)];
}

export function positiveCount(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= 10_000_000;
}

export function isObservation(value: unknown): value is LengthObservation {
  const row = value as Partial<LengthObservation> | null;
  return !!row && Object.keys(row).length === 4 &&
    (row.side === 0 || row.side === 1) && positiveCount(row.position) &&
    positiveCount(row.rendered) && (row.maximum === null || positiveCount(row.maximum));
}

export function availableInput(row: LengthObservation, settings: UpgradeSettings) {
  return Math.min(settings.contextWindow, normalizeContextWindow(settings.contextWindow), row.maximum ?? Infinity) - settings.maxTokens;
}

export function lengthMismatch(sample?: AgentBenchmarkSample, rendered?: number) {
  const actual = sample?.runtimeEvidence?.inputTokens;
  const submitted = sample?.runtimeEvidence?.submittedInputTokens;
  return positiveCount(actual) && ((positiveCount(rendered) && actual !== rendered) ||
    (positiveCount(submitted) && actual !== submitted));
}

export type LengthReviewRow = {
  task: number;
  side: 0 | 1;
  round: number;
  rendered?: number;
  submitted?: number;
  actual: number | null;
  reported?: boolean;
  different: boolean;
};

export function reviewLengths(session: UpgradeSession, log: StoredBenchmarkLog | null, pilot = false): LengthReviewRow[] {
  const { plan, settings, identities, jobs } = session;
  const job = pilot ? jobs.pilot : jobs.evaluation;
  const rows = pilot ? judgementCases(plan) : plan.selected;
  const runs = pilot ? 1 : plan.rounds;
  const snapshot = log?.personalCaseSnapshot;
  if (!job || !log || (log.runId ?? log.id) !== job.runId || !snapshot || !rows.length ||
      snapshot.length !== rows.length || log.runs !== runs || log.results.length !== 2 ||
      new Set(snapshot.map(s => s.itemId)).size !== rows.length ||
      new Set(snapshot.map(s => s.caseId)).size !== rows.length) return [];
  const observations = new Map(settings.lengthChecks?.map(row => [row.position * 2 + row.side, row.rendered]));
  const review: LengthReviewRow[] = [];
  for (const side of [0, 1] as const) {
    const target = side ? plan.candidateId : plan.baselineId;
    const groups = log.results.filter(group => group.targetId === target);
    const group = groups[0];
    if (groups.length !== 1 || !group.modelIdentity ||
        group.modelIdentity.variantKey !== identities[side].variantKey) return [];
    const samples = new Map<number, AgentBenchmarkSample | undefined>();
    for (const sample of group.samples)
      samples.set(sample.run, samples.has(sample.run) ? undefined : sample);
    for (const [index, row] of rows.entries()) {
      const item = snapshot[index];
      if (!item?.itemId || item.caseId !== row.caseId || item.prompt !== row.prompt ||
          item.sourceGroupId !== row.sourceGroupId || item.scenario !== row.scenario) return [];
      const position = index + 1 + (pilot ? plan.selected.length : 0);
      const rendered = observations.get(position * 2 + side);
      for (let round = 1; round <= runs; round++) {
        const sample = samples.get(index * runs + round);
        const evidence = sample?.ok && sample.itemId === item.itemId &&
          !sample.skipped && !sample.resumedFromCheckpoint && !sample.dispatchUnknown &&
          sample.dispatched !== false && !sample.legacyIdentityUnverified &&
          sample.runtimeEvidence?.actualModel === identities[side].requestedModel
            ? sample.runtimeEvidence : null;
        review.push({
          task: index + 1, side, round, rendered,
          submitted: positiveCount(evidence?.submittedInputTokens) ? evidence.submittedInputTokens : undefined,
          actual: positiveCount(evidence?.inputTokens) ? evidence.inputTokens : null,
          reported: typeof evidence?.inputTruncated === "boolean" ? evidence.inputTruncated : undefined,
          different: !!evidence && lengthMismatch(sample, rendered),
        });
      }
    }
  }
  return review.sort((a, b) => a.task - b.task || a.round - b.round || a.side - b.side);
}
