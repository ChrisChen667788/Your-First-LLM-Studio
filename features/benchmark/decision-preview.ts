import { type UpgradePolicy, type UpgradeScenarioReport, scenarioPolicy } from "./upgrade-report";

type Criteria = ReturnType<typeof scenarioPolicy>;
export const axes = [
  "maxLatencyMs",
  "qualityWeight",
  "minGain",
  "minimumQuality",
  "maxMemoryGiB",
  "minSources",
  "maxQualityLoss",
  "latencyStepMs",
] as const;
export type Axis = (typeof axes)[number];
export type Variant = {
  axis: Axis;
  value: number;
  verdict: UpgradeScenarioReport["verdict"];
  score: number | null;
  changed: string[];
  deciding: string[];
  addedGaps: number;
  resolvedGaps: number;
  reason: string;
  hard: number;
  pairCount: number;
};

export function originalValue(c: Criteria, axis: Axis) {
  switch (axis) {
    case "minGain":
    case "minimumQuality":
    case "maxQualityLoss":
      return Math.round((c[axis] ?? 0) * 1e6) / 1e4;
    case "qualityWeight":
      return Math.round((c.qualityWeight * 1e6) / (c.qualityWeight + c.latencyWeight)) / 1e4;
    default:
      return c[axis];
  }
}

export function trialCriteria(c: Criteria, axis: Axis, text: string) {
  if (!/^\d{1,8}(?:\.\d{1,4})?$/.test(text.trim())) return null;
  const value = Number(text);
  const next = { ...c };
  if (axis === "qualityWeight") {
    if (c.decisionScope === "confirmation" || value > 100) return null;
    next.qualityWeight = value;
    next.latencyWeight = 100 - value;
  } else if (axis === "maxQualityLoss" || axis === "minGain" || axis === "minimumQuality") {
    if (value > 100) return null;
    next[axis] = value / 100;
  } else {
    if (axis === "maxMemoryGiB") {
      if (value < 0.001 || value > 1048576) return null;
    } else if (
      !Number.isInteger(value) ||
      !value ||
      value > (axis === "maxLatencyMs" ? 86400000 : axis === "latencyStepMs" ? 3600000 : 10000)
    )
      return null;
    next[axis] = value;
  }
  return { value, settings: next };
}

export function previewVariant(
  base: UpgradeScenarioReport,
  projected: UpgradeScenarioReport,
  axis: Axis,
  value: number,
): Variant {
  const prior = new Map(base.rows.map((r) => [r.pairId, r]));
  if (base.scenario !== projected.scenario || base.rows.length !== projected.rows.length)
    throw Error("wrong snapshot");
  const changed: string[] = [];
  for (const row of projected.rows) {
    const before = prior.get(row.pairId);
    if (!before) throw Error("unknown pair");
    prior.delete(row.pairId);
    if (
      row.outcome !== before.outcome ||
      before.candidateHard !== row.candidateHard ||
      before.baselineHard !== row.baselineHard ||
      row.delta !== before.delta ||
      JSON.stringify(row.problems) !== JSON.stringify(before.problems)
    )
      changed.push(row.pairId);
  }
  const gaps = new Set(base.gaps);
  const now = new Set(projected.gaps);
  return {
    axis,
    value,
    verdict: projected.verdict,
    score: projected.score,
    changed,
    deciding: projected.decidingIds,
    addedGaps: projected.gaps.filter((g) => !gaps.has(g)).length,
    resolvedGaps: base.gaps.filter((g) => !now.has(g)).length,
    reason: projected.reason,
    hard: projected.rows.filter((r) => r.candidateHard).length,
    pairCount: projected.rows.length,
  };
}

export function appendVariant(rows: Variant[], next: Variant) {
  return [next, ...rows.filter((r) => r.axis !== next.axis || r.value !== next.value)].slice(0, 6);
}

export function sampledBoundary(rows: Variant[], axis: Axis, current: Criteria, verdict: Variant["verdict"]) {
  const ref = originalValue(current, axis);
  if (ref === null) return null;
  const changes = rows.filter((r) => r.axis === axis && r.verdict !== verdict);
  return changes.sort((a, b) => Math.abs(a.value - ref) - Math.abs(b.value - ref) || a.value - b.value)[0] ?? null;
}

export function exportVariants(rows: Variant[], policy: UpgradePolicy, scene: UpgradeScenarioReport) {
  const current = scenarioPolicy(policy, scene.scenario);
  // Explicit allow-list. The original inputs, row IDs, reasons and scenario
  // names can contain private details and must stay off the clipboard.
  return {
    schema: "studio.decision-preview.v1",
    exploratory: true,
    base: scene.verdict,
    units: "percentage-points/ms/GiB/sources",
    trials: rows.map((r) => ({
      field: r.axis,
      from: originalValue(current, r.axis),
      to: r.value,
      result: r.verdict,
      score: r.score,
      changedPairs: r.changed.length,
      pairs: r.pairCount,
      candidateHardFailures: r.hard,
      addedGaps: r.addedGaps,
      resolvedGaps: r.resolvedGaps,
    })),
  };
}
