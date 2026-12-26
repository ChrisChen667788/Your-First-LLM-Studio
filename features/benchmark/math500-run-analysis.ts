import { isClippedAnswer } from "./answer-completeness";
import { createHash } from "node:crypto";

import {
  MATH_VERIFY_SOURCE_REVISION,
  MATH500_EVALUATOR_CONFIG_ID,
  MATH_VERIFY_EVALUATOR_ID,
  MATH_VERIFY_VERSION,
} from "@/features/benchmark/math-evaluator-port";
import {
  MATH500_REPRODUCIBILITY_SCHEMA_VERSION,
  type Math500Breakdown,
  type Math500RunAnalysis,
  type WilsonInterval,
} from "@/features/benchmark/reproducibility-contracts";
import {
  readBenchmarkQualification,
  readQualifiedMath500Rows,
} from "@/features/benchmark/qualification-service";
import { readBenchmarkLogs, type StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { AgentBenchmarkSample } from "@/lib/agent/types";

type Math500Row = {
  answer: string;
  subject: string;
  level: number;
  unique_id: string;
};

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function round(value: number, digits = 2) {
  return Number(value.toFixed(digits));
}

export function buildWilsonInterval(correct: number, total: number): WilsonInterval {
  if (total <= 0) return { method: "wilson-95", low: 0, high: 0 };
  const z = 1.959963984540054;
  const p = correct / total;
  const denominator = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denominator;
  const margin =
    (z / denominator) *
    Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total));
  return {
    method: "wilson-95",
    low: round(Math.max(0, (center - margin) * 100)),
    high: round(Math.min(1, center + margin) * 100),
  };
}

function percentile(values: number[], ratio: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)] || 0);
}

function breakdown(
  samples: AgentBenchmarkSample[],
  rows: Map<string, Math500Row>,
  select: (row: Math500Row) => string,
) {
  const groups = new Map<string, { total: number; correct: number }>();
  for (const sample of samples) {
    if (sample.evaluation?.status !== "scored" || typeof sample.passed !== "boolean") continue;
    const row = sample.itemId ? rows.get(sample.itemId) : null;
    if (!row) continue;
    const key = select(row);
    const current = groups.get(key) || { total: 0, correct: 0 };
    current.total += 1;
    current.correct += sample.passed ? 1 : 0;
    groups.set(key, current);
  }
  return [...groups.entries()]
    .map(([key, value]) => ({
      key,
      total: value.total,
      correct: value.correct,
      accuracy: round((value.correct / value.total) * 100),
      confidence: buildWilsonInterval(value.correct, value.total),
    }))
    .sort((left, right) => left.key.localeCompare(right.key, undefined, { numeric: true })) satisfies Math500Breakdown[];
}

export function findMath500Run(runId?: string) {
  const logs = readBenchmarkLogs({ limit: 1000 }).filter(
    (entry) =>
      entry.datasetId === "math-500-qualified" &&
      (!runId || entry.runId === runId),
  );
  return logs.at(-1) || null;
}

/** Scorer identity is a property of each qualified item, independent of answer order. */
export function inspectMath500Bindings(
  samples: AgentBenchmarkSample[],
  qualifiedRows?: Array<{ unique_id: string }>,
) {
  const expected = qualifiedRows && new Set(qualifiedRows.map(row => row.unique_id));
  const seen = new Set<string>();
  const invalid = new Set<string>();
  for (const sample of samples) {
    const id = typeof sample.itemId === "string" ? sample.itemId : "";
    const ev = sample.evaluation;
    if (!id.trim() || seen.has(id) || (expected && !expected.has(id)) ||
        !sample.ok || sample.skipped || sample.legacyIdentityUnverified ||
        ev?.status !== "scored" || typeof sample.passed !== "boolean" ||
        ev.evaluatorId !== MATH_VERIFY_EVALUATOR_ID ||
        ev.evaluatorVersion !== MATH_VERIFY_VERSION ||
        ev.configId !== MATH500_EVALUATOR_CONFIG_ID) invalid.add(id || "<missing-id>");
    seen.add(id);
  }
  if (expected) for (const id of expected) if (!seen.has(id)) invalid.add(id);
  const complete = samples.length === 500 && invalid.size === 0 &&
    (!qualifiedRows || (qualifiedRows.length === 500 && expected?.size === 500));
  return {
    complete,
    invalidItemIds: [...invalid].sort(),
    // Listing historical runs only needs completeness; fingerprint selected runs on demand.
    get fingerprint() {
      const bindings = samples.map(({itemId, evaluation: ev}) =>
        JSON.stringify([itemId, ev?.evaluatorId, ev?.evaluatorVersion, ev?.configId, ev?.status]),
      ).sort();
      return digest({ sourceRevision: MATH_VERIFY_SOURCE_REVISION, bindings });
    },
  };
}

export function buildMath500RunAnalysis(
  log: StoredBenchmarkLog,
  rawRows: Math500Row[],
  dataset: { revision: string; sha256: string; rowCount: number },
): Math500RunAnalysis | null {
  const result = log.results[0];
  if (!result || log.datasetId !== "math-500-qualified") return null;
  const samples = result.samples || [];
  const rows = new Map(rawRows.map((row) => [row.unique_id, row]));
  const scored = samples.filter(
    (sample) => sample.evaluation?.status === "scored" && typeof sample.passed === "boolean",
  );
  const correct = scored.filter((sample) => sample.passed === true);
  const bindings = inspectMath500Bindings(samples, rawRows);
  const runDigest = digest(
    samples.map((sample) => ({
      itemId: sample.itemId || null,
      ok: sample.ok,
      score: sample.score ?? null,
      passed: sample.passed ?? null,
      outputDigest: digest(sample.outputText || sample.outputPreview || ""),
      evaluator: sample.evaluation
        ? {
            id: sample.evaluation.evaluatorId,
            version: sample.evaluation.evaluatorVersion,
            configId: sample.evaluation.configId,
            status: sample.evaluation.status,
          }
        : null,
    })),
  );
  // Keep the evaluator fingerprint and raw scores intact when a response is incomplete.
  const complete = dataset.rowCount === 500 && bindings.complete && !samples.some(sample =>
    isClippedAnswer(sample) || sample.dispatched === false ||
    (sample.runtimeEvidence?.actualModel && result.resolvedModel && sample.runtimeEvidence.actualModel !== result.resolvedModel) ||
    (sample.runtimeEvidence?.actualOutputBudget != null && sample.runtimeEvidence.actualOutputBudget !== sample.outputBudgetTokens)
  );
  const totalTokens = samples.reduce((sum, sample) => sum + sample.totalTokens, 0);
  const completionTokens = samples.reduce(
    (sum, sample) => sum + sample.completionTokens,
    0,
  );
  return {
    schemaVersion: MATH500_REPRODUCIBILITY_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    runId: log.runId || log.id,
    targetId: result.targetId,
    targetLabel: result.targetLabel,
    resolvedModel: result.resolvedModel,
    localStatus: complete ? "pass" : "hold",
    productionStatus: "hold",
    totals: {
      samples: samples.length,
      successful: samples.filter((sample) => sample.ok).length,
      scored: scored.length,
      correct: correct.length,
      incorrect: scored.length - correct.length,
      resumed: samples.filter((sample) => sample.resumedFromCheckpoint).length,
      inferred: samples.filter((sample) => !sample.resumedFromCheckpoint).length,
    },
    accuracy: scored.length ? round((correct.length / scored.length) * 100) : null,
    confidence: scored.length ? buildWilsonInterval(correct.length, scored.length) : null,
    subjects: breakdown(scored, rows, (row) => row.subject),
    levels: breakdown(scored, rows, (row) => `Level ${row.level}`),
    latencyMs: {
      p50: percentile(samples.map((sample) => sample.latencyMs), 0.5),
      p95: percentile(samples.map((sample) => sample.latencyMs), 0.95),
      p99: percentile(samples.map((sample) => sample.latencyMs), 0.99),
    },
    tokens: {
      promptAndCompletion: totalTokens,
      completion: completionTokens,
      averageCompletion: samples.length ? round(completionTokens / samples.length) : 0,
    },
    failures: {
      runtime: samples.filter((sample) => !sample.ok).length,
      unscored: samples.filter((sample) => sample.ok && !sample.evaluation).length,
      evaluatorUnavailable: samples.filter(
        (sample) => sample.evaluation?.status === "unavailable",
      ).length,
      evaluatorError: samples.filter((sample) => sample.evaluation?.status === "error").length,
      manualReview: samples.filter(
        (sample) => sample.evaluation?.status === "manual-review",
      ).length,
    },
    dataset,
    evaluator: {
      id: bindings.complete ? MATH_VERIFY_EVALUATOR_ID : null,
      version: bindings.complete ? MATH_VERIFY_VERSION : null,
      configId: bindings.complete ? MATH500_EVALUATOR_CONFIG_ID : null,
      sourceRevision: MATH_VERIFY_SOURCE_REVISION,
      fingerprint: bindings.fingerprint,
      invalidItemIds: bindings.invalidItemIds,
    },
    runDigest,
    disclosure: !complete
      ? "Partial observations only. Check item IDs, runtime status and pinned evaluator for each sample."
      : "This scorecard analyzes one complete local run. Confidence intervals quantify sampling uncertainty; they do not establish external leaderboard equivalence or independent-host reproducibility.",
  };
}

export function readLatestMath500RunAnalysis(runId?: string) {
  const log = findMath500Run(runId);
  const rows = readQualifiedMath500Rows();
  const qualification = readBenchmarkQualification();
  const dataset = qualification.qualifiedDataset;
  if (!log || !rows || !dataset) return null;
  return buildMath500RunAnalysis(log, rows, {
    revision: dataset.revision,
    sha256: dataset.sha256,
    rowCount: dataset.sampleCount,
  });
}
