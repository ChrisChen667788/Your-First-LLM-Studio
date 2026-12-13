import { createHash } from "node:crypto";

export const FINETUNE_PAIRED_QUALITY_SCHEMA_VERSION =
  "finetune.paired-quality.v1" as const;

export type FineTunePairedQualityObservation = {
  sampleId: string;
  sourceGroupId?: string;
  criticalRegression?: boolean;
  seed: number;
  baselineScore: number;
  adapterScore: number;
};

export type FineTunePairedQualityInput = {
  datasetId: string;
  datasetRevision: string;
  promptSetSha256: string;
  baseModelId: string;
  baseModelRevision: string;
  adapterId: string;
  checkpointSha256: string;
  evaluatorId: string;
  evaluatorVersion: string;
  seeds: number[];
  observations: FineTunePairedQualityObservation[];
  expectedSampleIds?: string[];
  /** A seed in a note is not a runtime receipt. */
  effectiveSeedsVerified?: boolean;
  minimumImprovement?: number;
  confidenceLevel?: 0.95;
};

function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sampleStandardDeviation(values: number[], average: number) {
  if (values.length < 2) return 0;
  return Math.sqrt(
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) /
      (values.length - 1),
  );
}

function sha256(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function evaluateFineTunePairedQuality(input: FineTunePairedQualityInput) {
  if (!input.seeds.every(Number.isSafeInteger)) throw new Error("Invalid seed.");
  const seeds = [...new Set(input.seeds)].sort(
    (left, right) => left - right,
  );
  if (seeds.length < 3) {
    throw new Error("Paired quality requires at least three distinct seeds.");
  }
  if (!/^[a-f0-9]{64}$/i.test(input.promptSetSha256)) {
    throw new Error("Paired quality requires a frozen prompt-set SHA-256.");
  }
  if (!/^[a-f0-9]{64}$/i.test(input.checkpointSha256)) {
    throw new Error("Paired quality requires a checkpoint SHA-256.");
  }
  const sampleIds = [...new Set(input.expectedSampleIds ?? input.observations.map(o => o.sampleId))].sort();
  if (!sampleIds.length) throw new Error("Paired quality has no scored samples.");
  const slots = new Map<string, FineTunePairedQualityObservation>();
  const sources = new Map<string, string>();
  const expected = new Set(sampleIds);
  const key = (id: string, seed: number) => JSON.stringify([id, seed]);
  for (const observation of input.observations) {
    const { sampleId, seed, baselineScore, adapterScore } = observation;
    const source = observation.sourceGroupId ?? sampleId;
    if (!sampleId.trim() || !source.trim() || !expected.has(sampleId) || !seeds.includes(seed))
      throw new Error("Unexpected paired sample or seed.");
    if (![baselineScore, adapterScore].every(Number.isFinite)) throw new Error("Invalid paired score.");
    if (sources.has(sampleId) && sources.get(sampleId) !== source) throw new Error("Inconsistent source group.");
    const slot = key(sampleId, seed);
    if (slots.has(slot)) throw new Error("Duplicate sample / seed pair.");
    sources.set(sampleId, source);
    slots.set(slot, observation);
  }
  if (!slots.size) throw new Error("Paired quality has no scored samples.");
  const observations: FineTunePairedQualityObservation[] = [];
  const missing: { sampleId: string; seed: number }[] = [];
  const grouped = new Map<string, number[]>();
  for (const sampleId of sampleIds) {
    const values: number[] = [];
    for (const seed of seeds) {
      const row = slots.get(key(sampleId, seed));
      if (!row) { missing.push({ sampleId, seed }); continue; }
      observations.push(row);
      values.push(row.adapterScore - row.baselineScore);
    }
    if (values.length) {
      const source = sources.get(sampleId)!;
      const group = grouped.get(source) ?? [];
      group.push(mean(values));
      grouped.set(source, group);
    }
  }
  // Average repeats before grouping by source. Repeated seeds do not add independent observations.
  const differences = [...grouped.values()].map(mean);
  const averageDifference = mean(differences);
  const standardDeviation = sampleStandardDeviation(
    differences,
    averageDifference,
  );
  const standardError = standardDeviation / Math.sqrt(differences.length);
  const margin = 1.96 * standardError;
  const confidenceInterval95 = {
    lower: averageDifference - margin,
    upper: averageDifference + margin,
  };
  const minimumImprovement = input.minimumImprovement ?? 0;
  if (!Number.isFinite(minimumImprovement) || minimumImprovement < 0)
    throw new Error("Invalid minimum improvement.");
  const criticalRegression = observations.some(o => o.criticalRegression);
  const decision =
    criticalRegression ? ("reject" as const)
    : missing.length || grouped.size < 2 || input.effectiveSeedsVerified !== true ? ("hold" as const)
    : confidenceInterval95.lower > 0 && confidenceInterval95.lower >= minimumImprovement
      ? ("promote" as const)
      : confidenceInterval95.upper < minimumImprovement
        ? ("reject" as const)
        : ("hold" as const);
  const contract = {
    schemaVersion: FINETUNE_PAIRED_QUALITY_SCHEMA_VERSION,
    frozenInputs: {
      datasetId: input.datasetId,
      datasetRevision: input.datasetRevision,
      promptSetSha256: input.promptSetSha256,
      baseModelId: input.baseModelId,
      baseModelRevision: input.baseModelRevision,
      adapterId: input.adapterId,
      checkpointSha256: input.checkpointSha256,
      evaluatorId: input.evaluatorId,
      evaluatorVersion: input.evaluatorVersion,
      seeds,
      effectiveSeedsVerified: input.effectiveSeedsVerified === true,
      sampleIds,
      observationDigest: sha256(observations),
    },
    coverage: {
      observations: observations.length,
      samples: sampleIds.length,
      seeds: seeds.length,
      expected: sampleIds.length * seeds.length,
      independentSources: grouped.size,
      criticalRegression,
      missing,
    },
    statistics: {
      baselineMean: mean(observations.map((entry) => entry.baselineScore)),
      adapterMean: mean(observations.map((entry) => entry.adapterScore)),
      pairedMeanDifference: averageDifference,
      standardDeviation,
      standardError,
      confidenceLevel: input.confidenceLevel || 0.95,
      confidenceInterval95,
      minimumImprovement,
    },
    decision,
  };
  return { ...contract, evidenceDigest: sha256(contract) };
}
