import { languageRequirements } from "./task-language";
import type { AgentBenchmarkProgress, BenchmarkModelIdentity } from "@/lib/agent/types";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradePolicy, UpgradeReport, UpgradeReportInput, UpgradeVote } from "./upgrade-report";

export type UpgradeStage = "pilot" | "evaluation";
export type UpgradeSettings = {
  lengthChecks?: import("./private-length").LengthObservation[];
  changeKind: "model" | "quantization" | "lora";
  contextWindow: number;
  maxTokens: number;
  thinkingMode: "standard" | "thinking";
};
export type UpgradeJob = {
  pilotTotal?: number;
  pilotManifest?: string;
  checkpoints?: true;
  previousRuns?: string[];
  retryable?: boolean;
  runId: string;
  pid: number;
  startedAt: string;
  status: "running" | "completed" | "stopped" | "failed";
  message?: string;
};
export type UpgradeRevision = {
  /** A saved verdict must never be re-exported against a later retry's answers. */
  runId?: string;
  beforeRetry?: boolean;
  id: string;
  createdAt: string;
  policy: UpgradePolicy;
  votes: UpgradeVote[];
  report: UpgradeReport;
};
export type UpgradeSession = {
  localBinding?: string;
  buildDigest?:string|null;
  endpointKinds?: ("loopback"|"network"|null)[];
  origins?: string[];
  baselineChanged?: boolean;
  worksheetChanges?: { added: number; changed: number; removed: number; common: number; priorCalls: number };
  recovery?: import("./upgrade-recovery").UpgradeRecoveryManifest;
  id: string;
  createdAt: string;
  plan: UpgradePlan;
  settings: UpgradeSettings;
  identities: [BenchmarkModelIdentity, BenchmarkModelIdentity];
  policy: UpgradePolicy;
  votes: UpgradeVote[];
  revisions: UpgradeRevision[];
  jobs: Partial<Record<UpgradeStage, UpgradeJob>>;
};
export type UpgradeProgressView = {
  jobs: UpgradeSession["jobs"];
  progress: Pick<AgentBenchmarkProgress, "runId" | "status" | "completedSamples" | "totalSamples"> | null;
};
export type UpgradeDetail = {
  recoveryReview?: Partial<Record<UpgradeStage, import("./upgrade-checkpoints").RecoveryReview>>;
  session: UpgradeSession;
  pilot: StoredBenchmarkLog | null;
  evaluation: StoredBenchmarkLog | null;
  progress: UpgradeProgressView["progress"];
};
export function reportInput(session: UpgradeSession, log: StoredBenchmarkLog): UpgradeReportInput {
  const { plan, identities, settings } = session;
  const seen = new Set(plan.input.reviewedSources);
  const selected = new Set(plan.selected.map(row => row.caseId));
  const renders = new Map(settings.lengthChecks?.map(row => [row.position * 2 + row.side, row.rendered]));
  const excludedRequired = plan.population
    .filter(row => row.critical && (!row.choiceRule || row.regressionId) && !selected.has(row.caseId))
    .map(({ scenario, caseId }) => ({ scenario, caseId }));
  return {
    log,
    ...(plan.manifestDigest && { frozen: { identities, maxTokens: settings.maxTokens } }),
    baselineId: plan.baselineId,
    candidateId: plan.candidateId,
    baselineVariantKey: identities[0].variantKey,
    candidateVariantKey: identities[1].variantKey,
    changeKind: settings.changeKind,
    ...(settings.changeKind === "lora" && session.recovery ? {
      loraTemplates: {
        baseline: session.recovery.targets.find(t => t.targetId === plan.baselineId)?.template ?? null,
        candidate: session.recovery.targets.find(t => t.targetId === plan.candidateId)?.template ?? null,
      },
    } : {}),
    runs: plan.rounds,
    mode: plan.mode,
    ...(plan.population.some(row => row.language) && {requiredLanguages: languageRequirements(plan.population)}),
    requiredStrata: plan.population.filter(row=>!row.regressionId && !row.choiceRule).map(({ scenario, stratum }) => ({ scenario, stratum })),
    ...(excludedRequired.length && { excludedRequired }),
    cases: plan.selected.map((row, index) => ({
      ...row, holdout: row.partition === "holdout",
      ...((renders.has(index * 2 + 2) || renders.has(index * 2 + 3)) && {
        renderedInput: [renders.get(index * 2 + 2) ?? null, renders.get(index * 2 + 3) ?? null] as [number | null, number | null],
      }),
      // Use the exposure at freeze time, never today's history or library.
      ...(seen.has(row.sourceGroupId) || row.previousRun ? { seen: true }
        : plan.manifestDigest && !row.regressionId && !row.choiceRule ? { seen: false } : {}),
    })),
  };
}
