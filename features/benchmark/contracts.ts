import type { BenchmarkEvaluationResult } from "@/lib/agent/benchmark-evaluation";
import type { AgentBenchmarkResponse, AgentBenchmarkResult, AgentBenchmarkSample, BenchmarkPersonalCase, BenchmarkQuestionSnapshot } from "@/lib/agent/types";

export const BENCHMARK_DEFAULT_SYSTEM_PROMPT = "Reply directly and keep the answer concise.";
export const PERSONAL_LOCAL_OUTPUT_LIMIT = 16384;
export const STANDARD_OUTPUT_LIMIT = 1024;

export const BENCHMARK_CONTRACT_VERSION = "benchmark.contract.v1" as const;
export const BENCHMARK_RELEASE_EVIDENCE_SUMMARY_VERSION = "benchmark.release-evidence-summary.v1" as const;
export const BENCHMARK_ENDPOINTS_API_PATH = "/api/benchmarks/endpoints" as const;
export const BENCHMARK_RUN_API_PATH = "/api/benchmarks" as const;
export const BENCHMARK_DEVICE_PATH = "/benchmarks/device-check" as const;
export const BENCHMARK_DEVICE_API_PATH = "/api/benchmarks/device-check" as const;
export const DEVICE_PRESSURE_API_PATH = "/api/benchmarks/device-check/pressure" as const;
export const BENCHMARK_TICKET_API_PATH = "/api/benchmarks/ticket-lab" as const;
export const BENCHMARK_RESCUE_PATH = "/benchmarks/rescue" as const;
export const BENCHMARK_HISTORY_API_PATH = "/api/benchmarks/history" as const;
export const BENCHMARK_BASELINE_API_PATH = "/api/benchmarks/baseline" as const;
export const BENCHMARK_PROGRESS_API_PATH = "/api/benchmarks/progress" as const;
export const BENCHMARK_PROMPT_SETS_API_PATH = "/api/benchmarks/prompt-sets" as const;
export const BENCHMARK_REPORT_API_PATH = "/api/benchmarks/report" as const;
export const BENCHMARK_EVIDENCE_API_PATH = "/api/benchmarks/evidence" as const;
export const BENCHMARK_EXPORT_API_PATH = "/api/benchmarks/export" as const;
export const BENCHMARK_STANDARDS_API_PATH = "/api/benchmarks/standards" as const;
export const BENCHMARK_QUALIFICATION_API_PATH =
  "/api/benchmarks/qualification" as const;
export const BENCHMARK_OFFICIAL_RUNS_API_PATH =
  "/api/benchmarks/official-runs" as const;

export type BenchmarkContractVersion = typeof BENCHMARK_CONTRACT_VERSION;
export type BenchmarkReleaseEvidenceSummaryVersion =
  typeof BENCHMARK_RELEASE_EVIDENCE_SUMMARY_VERSION;

export type BenchmarkRouteOwner = {
  route: string;
  owner: "features/benchmark";
};

export const BENCHMARK_ROUTE_OWNERS: BenchmarkRouteOwner[] = [
  {
    route: "/benchmarks",
    owner: "features/benchmark",
  },
  { route: BENCHMARK_DEVICE_PATH, owner: "features/benchmark" },
  { route: BENCHMARK_DEVICE_API_PATH, owner: "features/benchmark" },
  { route: DEVICE_PRESSURE_API_PATH, owner: "features/benchmark" },
  { route: BENCHMARK_TICKET_API_PATH, owner: "features/benchmark" },
  { route: BENCHMARK_RESCUE_PATH, owner: "features/benchmark" },
];

export type BenchmarkWorkflowStep =
  | "target-selection"
  | "workload-selection"
  | "run-control"
  | "baseline-review"
  | "release-evidence";

export type BenchmarkWorkflowContract = {
  contractVersion: BenchmarkContractVersion;
  route: "/benchmarks";
  owner: "features/benchmark";
  steps: BenchmarkWorkflowStep[];
  adminGovernanceSurface: "/admin";
  adminGovernanceScope: Array<
    "run-health" | "regression-history" | "release-evidence" | "coverage-governance"
  >;
};

export const BENCHMARK_WORKFLOW_CONTRACT: BenchmarkWorkflowContract = {
  contractVersion: BENCHMARK_CONTRACT_VERSION,
  route: "/benchmarks",
  owner: "features/benchmark",
  steps: [
    "target-selection",
    "workload-selection",
    "run-control",
    "baseline-review",
    "release-evidence",
  ],
  adminGovernanceSurface: "/admin",
  adminGovernanceScope: [
    "run-health",
    "regression-history",
    "release-evidence",
    "coverage-governance",
  ],
};

export type BenchmarkReleaseEvidenceSummaryTotals = {
  evidenceCount: number;
  matchedRunCount: number;
  missingRunCount: number;
  groupCount: number;
  targetCount: number;
  resultCount: number;
  totalRuns: number;
  okRuns: number;
  failedRuns: number;
  skippedRuns: number;
  successRatePct: number;
  scoredResultCount: number;
  averagePassRatePct: number | null;
  averageScore: number | null;
};

export type BenchmarkReleaseEvidenceGroup = {
  key: string;
  label: string;
  mode: string;
  evidenceCount: number;
  runCount: number;
  resultCount: number;
  totalRuns: number;
  okRuns: number;
  failedRuns: number;
  skippedRuns: number;
  successRatePct: number;
  averagePassRatePct: number | null;
  averageScore: number | null;
  avgFirstTokenLatencyMs: number;
  avgLatencyMs: number;
  avgTokenThroughputTps: number;
  latestRunId?: string;
  latestGeneratedAt?: string;
  targetLabels: string[];
  notes: string[];
};

export type BenchmarkReleaseEvidenceSummaryEntry = {
  id: string;
  runId: string;
  label: string;
  pinnedAt: string;
  generatedAt?: string;
  status: "matched" | "missing-run";
  groupKey?: string;
  note?: string;
  matchSource?: "exact-run-id" | "missing-run";
  resultCount: number;
  totalRuns: number;
  okRuns: number;
  failedRuns: number;
  skippedRuns: number;
  successRatePct: number;
};

export type BenchmarkReleaseEvidenceSummary = {
  schemaVersion: BenchmarkReleaseEvidenceSummaryVersion;
  generatedAt: string;
  totals: BenchmarkReleaseEvidenceSummaryTotals;
  groups: BenchmarkReleaseEvidenceGroup[];
  entries: BenchmarkReleaseEvidenceSummaryEntry[];
  releaseNoteDraft: string[];
};

export type BenchmarkHistoryRun = Pick<
  AgentBenchmarkResponse,
  "runId" | "generatedAt" | "prompt" | "benchmarkMode" | "promptSetId" | "promptSetLabel" |
  "datasetLabel" | "suiteLabel" | "contextWindow" | "runs" | "providerProfile" | "thinkingMode"
> & {
  id: string;
  hasFiveQuestionReview?: boolean;
  personalQuestionCount?: number;
  results: Array<Pick<AgentBenchmarkResult,
    "targetId" | "targetLabel" | "execution" | "providerProfile" | "thinkingMode" | "modelIdentity" |
    "passRate" | "runs" | "okRuns"
  > & {
    avgFirstTokenLatencyMs: number | null;
    avgLatencyMs: number | null;
    avgTokenThroughputTps: number | null;
    ruleVerdicts?: { passed: number; judged: number };
  }>;
};

export type BenchmarkHistoryListPage = {
  benchmarkHistory: BenchmarkHistoryRun[];
  nextCursor?: string;
};

export type BenchmarkHistoryResponse = BenchmarkHistoryListPage & {
  generatedAt: string;
  benchmarkReleaseEvidenceSummary: BenchmarkReleaseEvidenceSummary | null;
};

export type BenchmarkAnswerPage = {
  ruleSetId?: string;
  originalFailureCount?: number;
  questionNumbers?: number[];
  offset: number;
  total: number;
  runs: number;
  questions: Array<BenchmarkQuestionSnapshot & Partial<BenchmarkPersonalCase> & {
    sourceGroup?: { number: number; label: string };
  }>;
  results: Array<Pick<AgentBenchmarkResult,
    "targetId" | "targetLabel" | "resolvedModel" | "providerProfile" | "thinkingMode" | "modelIdentity"
  > & { samples: Array<Pick<AgentBenchmarkSample,
    "itemId" | "run" | "ok" | "runtimeEvidence" | "outputText" | "outputPreview" | "warning" | "evaluation" | "finishReason" | "outputBudgetTokens" | "outputTruncated" | "score" | "passed" | "firstVisibleTokenLatencyMs" | "skipped"
  > & { firstTokenLatencyMs?: number | null; rescore?: BenchmarkEvaluationResult }> }>;
};
