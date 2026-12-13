import { createHash } from "node:crypto";

import {
  BENCHMARK_DECISION_INTELLIGENCE_SCHEMA_VERSION,
  type BenchmarkAuditItem,
  type BenchmarkCohortRisk,
  type BenchmarkDecisionIntelligence,
  type BenchmarkErrorClass,
  type BenchmarkRunComparison,
} from "@/features/benchmark/decision-intelligence-contracts";
import {
  buildMath500RunAnalysis,
  inspectMath500Bindings,
  buildWilsonInterval,
} from "@/features/benchmark/math500-run-analysis";
import {
  readBenchmarkQualification,
  readQualifiedMath500Rows,
} from "@/features/benchmark/qualification-service";
import { readBenchmarkLogs, type StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { buildMath500ItemReview, type Math500ItemReview, type ReviewRow as Math500Row } from "./math500-item-review";

type DatasetBinding = { revision: string; sha256: string; rowCount: number };

function round(value: number, digits = 2) {
  return Number(value.toFixed(digits));
}

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function percentile(values: number[], ratio: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)] || 0;
}

export function classifyMath500Sample(sample: AgentBenchmarkSample): BenchmarkErrorClass {
  if (!sample.ok) return "runtime-failure";
  if (sample.evaluation?.status === "unavailable") return "evaluator-unavailable";
  if (sample.evaluation?.status === "error") return "evaluator-error";
  if (sample.evaluation?.status === "manual-review") return "manual-review";
  if (sample.passed === true) return "correct";
  if (!sample.evaluation?.extractedPrediction?.length) return "answer-not-extracted";
  return "semantic-mismatch";
}

function binomialProbability(n: number, k: number) {
  if (n === 0) return 1;
  let coefficient = 1;
  for (let index = 1; index <= k; index += 1) {
    coefficient *= (n - index + 1) / index;
  }
  return coefficient * 0.5 ** n;
}

export function exactMcnemarPValue(candidateWins: number, baselineWins: number) {
  const discordant = candidateWins + baselineWins;
  if (!discordant) return 1;
  const tail = Math.min(candidateWins, baselineWins);
  let cumulative = 0;
  for (let index = 0; index <= tail; index += 1) {
    cumulative += binomialProbability(discordant, index);
  }
  return round(Math.min(1, cumulative * 2), 6);
}

function pairedDeltaConfidence(differences: number[]) {
  if (differences.length < 2) return null;
  const mean = differences.reduce((sum, value) => sum + value, 0) / differences.length;
  const variance =
    differences.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    (differences.length - 1);
  const margin = 1.959963984540054 * Math.sqrt(variance / differences.length);
  return {
    low: round((mean - margin) * 100),
    high: round((mean + margin) * 100),
  };
}

function buildCohortRisks(
  breakdowns: Array<{
    key: string;
    total: number;
    correct: number;
    accuracy: number;
    confidence: ReturnType<typeof buildWilsonInterval>;
  }>,
  kind: "subject" | "difficulty",
  overallAccuracy: number,
) {
  return breakdowns.map((entry) => {
    const deltaFromOverallPct = round(entry.accuracy - overallAccuracy);
    const risk =
      entry.confidence.high < overallAccuracy
        ? ("critical" as const)
        : entry.accuracy < overallAccuracy
          ? ("watch" as const)
          : ("stable" as const);
    return { ...entry, kind, risk, deltaFromOverallPct } satisfies BenchmarkCohortRisk;
  });
}

function buildPowerPlan(accuracyPct: number, samples: number) {
  const p = Math.min(0.99, Math.max(0.01, accuracyPct / 100));
  const zSum = 1.959963984540054 + 0.8416212335729143;
  const requiredForEffect = (effectPct: number) =>
    Math.ceil((2 * zSum ** 2 * p * (1 - p)) / (effectPct / 100) ** 2);
  const detectable = Math.sqrt((2 * zSum ** 2 * p * (1 - p)) / samples) * 100;
  return {
    method: "two-independent-proportions-95-80" as const,
    detectableEffectAtAvailableSamplesPct: round(detectable),
    targets: [3, 5, 10].map((effectPct) => {
      const requiredSamplesPerRun = requiredForEffect(effectPct);
      return {
        effectPct,
        requiredSamplesPerRun,
        availableSamples: samples,
        sufficientlyPowered: samples >= requiredSamplesPerRun,
      };
    }),
    disclosure:
      "This is a conservative two-independent-proportions planning approximation at two-sided 95% confidence and 80% power. The paired item-level gate reports its observed paired interval separately.",
  };
}

function buildReviewQueue(samples: AgentBenchmarkSample[], rows: Map<string, Math500Row>) {
  return samples
    .map((sample) => {
      const row = sample.itemId ? rows.get(sample.itemId) : null;
      const errorClass = classifyMath500Sample(sample);
      const priorityScore =
        (errorClass === "answer-not-extracted" ? 100 : 0) +
        (errorClass !== "correct" ? 40 : 0) +
        (row?.level || 0) * 6 +
        Math.min(20, sample.latencyMs / 200);
      return {
        itemId: sample.itemId || "unknown",
        subject: row?.subject || "Unknown",
        level: row?.level || 0,
        errorClass,
        passed: typeof sample.passed === "boolean" ? sample.passed : null,
        latencyMs: sample.latencyMs,
        completionTokens: sample.completionTokens,
        resumedFromCheckpoint: !!sample.resumedFromCheckpoint,
        predictionPreview:
          sample.evaluation?.extractedPrediction?.join(" | ") ||
          sample.outputPreview ||
          sample.outputText?.slice(0, 160) ||
          "--",
        expectedPreview:
          sample.evaluation?.extractedGold?.join(" | ") ||
          sample.expectedAnswerPreview ||
          row?.answer ||
          "--",
        priorityScore: round(priorityScore),
      } satisfies BenchmarkAuditItem;
    })
    .filter((entry) => entry.errorClass !== "correct")
    .sort(
      (left, right) =>
        right.priorityScore - left.priorityScore || left.itemId.localeCompare(right.itemId),
    )
    .slice(0, 24);
}

function reviewableMathRuns(logs: StoredBenchmarkLog[]) {
  const byRun = new Map<string, StoredBenchmarkLog>();
  for (const log of logs) {
    if (log.datasetId !== "math-500-qualified" || log.results.length !== 1 || !log.results[0].samples?.length)
      continue;
    const id = log.runId || log.id;
    const previous = byRun.get(id);
    if (!previous || previous.generatedAt <= log.generatedAt) byRun.set(id, log);
  }
  return [...byRun.values()].sort((left, right) =>
    left.generatedAt.localeCompare(right.generatedAt) || (left.runId || left.id).localeCompare(right.runId || right.id),
  );
}

function buildComparison(
  baselineLog: StoredBenchmarkLog,
  candidateLog: StoredBenchmarkLog | null,
  rows: Math500Row[],
  dataset: DatasetBinding,
  review: Math500ItemReview,
): BenchmarkRunComparison {
  const baseline = buildMath500RunAnalysis(baselineLog, rows, dataset);
  if (!baseline) throw new Error("Baseline MATH-500 analysis is unavailable.");
  if (!candidateLog) {
    return {
      status: "evidence-needed",
      baselineRunId: baseline.runId,
      candidateRunId: null,
      sharedSamples: 0,
      baselineAccuracy: baseline.accuracy || 0,
      candidateAccuracy: null,
      deltaPct: null,
      deltaConfidence95: null,
      discordant: { candidateWins: 0, baselineWins: 0 },
      mcnemarExactPValue: null,
      latencyP95RegressionPct: null,
      nonInferiorityMarginPct: 2,
      evaluatorCompatible: false,
      promotionDecision: "evidence-needed",
      blockers: [
        "A second complete 500-item run with a distinct run id is required for paired candidate comparison.",
      ],
    };
  }
  const candidate = buildMath500RunAnalysis(candidateLog, rows, dataset);
  if (!candidate) throw new Error("Candidate MATH-500 analysis is unavailable.");
  const incompatible = new Set(review.items.filter(item => item.issues.length).map(item => item.id));
  const differences: number[] = [];
  let candidateWins = 0;
  let baselineWins = 0;
  for (const item of review.items) {
    if (item.issues.length || item.left.passed === null || !item.right || item.right.passed === null) continue;
    const delta = Number(item.right.passed) - Number(item.left.passed);
    differences.push(delta);
    if (delta > 0) candidateWins += 1;
    if (delta < 0) baselineWins += 1;
  }
  const deltaPct = differences.length
    ? round((differences.reduce((sum, value) => sum + value, 0) / differences.length) * 100)
    : null;
  const deltaConfidence95 = pairedDeltaConfidence(differences);
  const latencyP95RegressionPct = baseline.latencyMs.p95
    ? round(((candidate.latencyMs.p95 - baseline.latencyMs.p95) / baseline.latencyMs.p95) * 100)
    : null;
  const evaluatorCompatible = !incompatible.size && baseline.localStatus === "pass" && candidate.localStatus === "pass" &&
    baseline.evaluator.fingerprint === candidate.evaluator.fingerprint;
  const blockers = [
    differences.length === 500 ? null : `Only ${differences.length}/500 qualified pairs are comparable.`,
    evaluatorCompatible ? null : `Pinned scorer or item binding failed (${incompatible.size} affected item IDs).`,
    deltaConfidence95 && deltaConfidence95.low >= -2
      ? null
      : "The paired 95% delta interval crosses the -2 percentage-point non-inferiority margin.",
    latencyP95RegressionPct !== null && latencyP95RegressionPct <= 20
      ? null
      : "Candidate p95 latency regresses by more than 20% or is unavailable.",
    candidate.failures.runtime === 0 ? null : "Candidate contains runtime failures.",
  ].filter((value): value is string => !!value);
  const passed = blockers.length === 0;
  return {
    status: passed ? "pass" : "hold",
    baselineRunId: baseline.runId,
    candidateRunId: candidate.runId,
    sharedSamples: differences.length,
    baselineAccuracy: baseline.accuracy || 0,
    candidateAccuracy: candidate.accuracy,
    deltaPct,
    deltaConfidence95,
    discordant: { candidateWins, baselineWins },
    mcnemarExactPValue: differences.length ? exactMcnemarPValue(candidateWins, baselineWins) : null,
    latencyP95RegressionPct,
    nonInferiorityMarginPct: 2,
    evaluatorCompatible,
    incompatibleItemIds: [...incompatible].sort(),
    promotionDecision: passed ? "pass" : "hold",
    blockers,
  };
}

export function buildBenchmarkDecisionIntelligence(input: {
  logs: StoredBenchmarkLog[];
  rows: Math500Row[];
  dataset: DatasetBinding;
  baselineRunId?: string;
  candidateRunId?: string;
  review?: boolean;
  itemId?: string;
}): BenchmarkDecisionIntelligence {
  const runs = reviewableMathRuns(input.logs);
  const completeRuns = runs.filter(log => log.results[0].samples.length === 500);
  const reviewRuns = runs.map(log => {
    const result = log.results[0];
    return {
      runId: log.runId || log.id,
      generatedAt: log.generatedAt,
      targetId: result.targetId,
      resolvedModel: result.resolvedModel,
      samples: result.samples.length,
      scored: result.samples.filter(s => s.evaluation?.status === "scored" && typeof s.passed === "boolean").length,
    };
  });
  const find = (id: string) => {
    const found = runs.find(log => (log.runId || log.id) === id);
    if (!found) throw new Error("The selected MATH-500 run is unavailable.");
    return found;
  };
  if (input.baselineRunId && input.candidateRunId === input.baselineRunId)
    throw new Error("Two distinct run IDs are required.");
  const candidate = input.candidateRunId ? find(input.candidateRunId) :
    !input.baselineRunId && completeRuns.length >= 2 ? completeRuns.at(-1) : undefined;
  const selectedBaseline = input.baselineRunId ? find(input.baselineRunId) :
    completeRuns.findLast(log => log !== candidate) ?? runs.findLast(log => log !== candidate);
  if (candidate && !selectedBaseline) throw new Error("Select a different baseline run.");
  const selectedCandidate = candidate ?? null;
  const review = selectedBaseline && buildMath500ItemReview(selectedBaseline, selectedCandidate, input.rows, input.itemId);
  const extras = input.review ? { reviewRuns, itemReview: review } : {};
  const analysis = selectedBaseline && buildMath500RunAnalysis(selectedBaseline, input.rows, input.dataset);
  if (!selectedBaseline || !review || !analysis || analysis.accuracy === null || !analysis.confidence) {
    return {
      ok: true,
      schemaVersion: BENCHMARK_DECISION_INTELLIGENCE_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      localStatus: selectedBaseline ? "hold" : "evidence-needed",
      productionStatus: "hold",
      baseline: null,
      audit: null,
      power: null,
      comparison: null,
      eligibleRuns: [],
      ...extras,
      decisionDigest: null,
      blockers: ["No complete 500-item scored MATH-500 run is available."],
      disclosure:
        "Decision intelligence requires a complete pinned run and never substitutes fixtures for model evidence.",
    };
  }
  const samples = selectedBaseline.results[0]?.samples || [];
  const rowMap = new Map(input.rows.map((row) => [row.unique_id, row]));
  const classes = samples.map(classifyMath500Sample);
  const taxonomyKeys: BenchmarkErrorClass[] = [
    "correct",
    "semantic-mismatch",
    "answer-not-extracted",
    "runtime-failure",
    "evaluator-unavailable",
    "evaluator-error",
    "manual-review",
  ];
  const latencyThreshold = percentile(samples.map((sample) => sample.latencyMs), 0.95);
  const tokenThreshold = percentile(samples.map((sample) => sample.completionTokens), 0.95);
  const extractionCount = samples.filter(
    (sample) => (sample.evaluation?.extractedPrediction?.length || 0) > 0,
  ).length;
  const comparison = buildComparison(
    selectedBaseline,
    selectedCandidate,
    input.rows,
    input.dataset,
    review,
  );
  const audit = {
    accountedSamples: classes.length,
    extractionCoveragePct: round((extractionCount / samples.length) * 100),
    errorTaxonomy: taxonomyKeys.map((key) => {
      const count = classes.filter((value) => value === key).length;
      return { key, count, pct: round((count / samples.length) * 100) };
    }),
    cohortRisks: [
      ...buildCohortRisks(analysis.subjects, "subject", analysis.accuracy),
      ...buildCohortRisks(analysis.levels, "difficulty", analysis.accuracy),
    ],
    latencyOutliers: {
      thresholdMs: latencyThreshold,
      count: samples.filter((sample) => sample.latencyMs > latencyThreshold).length,
    },
    tokenOutliers: {
      thresholdTokens: tokenThreshold,
      count: samples.filter((sample) => sample.completionTokens > tokenThreshold).length,
    },
    reviewQueue: buildReviewQueue(samples, rowMap),
  };
  // Unscored attempts remain visible in the audit, not in the accuracy denominator.
  const power = analysis.totals.scored > 0 ? buildPowerPlan(analysis.accuracy, analysis.totals.scored) : null;
  const baseline = {
    runId: analysis.runId,
    targetId: analysis.targetId,
    targetLabel: analysis.targetLabel,
    resolvedModel: analysis.resolvedModel,
    accuracy: analysis.accuracy,
    confidence: analysis.confidence,
    samples: analysis.totals.samples,
    runDigest: analysis.runDigest,
  };
  const decisionDigest = digest({ baseline, audit, power, comparison, items: review.digest });
  return {
    ok: true,
    schemaVersion: BENCHMARK_DECISION_INTELLIGENCE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    localStatus:
      analysis.localStatus === "pass" &&
      (!comparison.candidateRunId || comparison.evaluatorCompatible) &&
      audit.accountedSamples === 500 &&
      audit.errorTaxonomy.reduce((sum, entry) => sum + entry.count, 0) === 500
        ? "pass"
        : "hold",
    productionStatus: "hold",
    baseline,
    audit,
    power,
    comparison,
    ...extras,
    eligibleRuns: reviewRuns.filter((_, i) => input.dataset.rowCount === 500 &&
      inspectMath500Bindings(runs[i].results[0].samples, input.rows).complete),
    decisionDigest,
    blockers: [
      ...(analysis.localStatus === "hold" ? ["Baseline contains unverified item or scorer bindings."] : []),
      ...comparison.blockers,
      "Independent-host repetition, official multimodal runs, external leaderboard receipts, and organization promotion remain separate gates.",
    ],
    disclosure:
      "The audit and power analysis describe one real local MATH-500 run. A candidate promotion requires a second distinct complete run; local statistical evidence is not an external leaderboard or production sign-off.",
  };
}

export function readBenchmarkDecisionIntelligence(options?: {
  baselineRunId?: string;
  candidateRunId?: string;
  review?: boolean;
  itemId?: string;
}) {
  const rows = readQualifiedMath500Rows();
  const qualification = readBenchmarkQualification();
  const dataset = qualification.qualifiedDataset;
  if (!rows || !dataset) {
    return buildBenchmarkDecisionIntelligence({
      logs: [],
      rows: [],
      dataset: { revision: "unavailable", sha256: "", rowCount: 0 },
      ...options,
    });
  }
  return buildBenchmarkDecisionIntelligence({
    logs: readBenchmarkLogs({ limit: 1000 }),
    rows,
    dataset: {
      revision: dataset.revision,
      sha256: dataset.sha256,
      rowCount: dataset.sampleCount,
    },
    ...options,
  });
}
