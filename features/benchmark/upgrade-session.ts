import type { AgentBenchmarkProgress, BenchmarkModelIdentity } from "@/lib/agent/types";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradePolicy, UpgradeReport, UpgradeReportInput, UpgradeVote } from "./upgrade-report";

export type UpgradeStage = "pilot" | "evaluation";
export type UpgradeSettings = {
  changeKind: "model" | "quantization" | "lora";
  contextWindow: number;
  maxTokens: number;
  thinkingMode: "standard" | "thinking";
};
export type UpgradeJob = {
  previousRuns?: string[];
  retryable?: boolean;
  runId: string;
  pid: number;
  startedAt: string;
  status: "running" | "completed" | "stopped" | "failed";
  message?: string;
};
export type UpgradeRevision = {
  id: string;
  createdAt: string;
  policy: UpgradePolicy;
  votes: UpgradeVote[];
  report: UpgradeReport;
};
export type UpgradeSession = {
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
  session: UpgradeSession;
  pilot: StoredBenchmarkLog | null;
  evaluation: StoredBenchmarkLog | null;
  progress: UpgradeProgressView["progress"];
};
export function reportInput(session: UpgradeSession, log: StoredBenchmarkLog): UpgradeReportInput {
  const { plan, identities, settings } = session;
  return {
    log,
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
    requiredStrata: plan.population.filter(row=>!row.regressionId).map(({ scenario, stratum }) => ({ scenario, stratum })),
    cases: plan.selected.map((row) => ({ ...row, holdout: row.partition === "holdout" })),
  };
}
