import type { UpgradeDecisionRow, UpgradeDecisionSettings, UpgradeVerdict } from "./upgrade-report";

// A plan contains at most 256 cases × 10 repetitions. These integer sums
// fit exactly in a JS Number. Use the same grid for thresholds and exclusions.
const scale = 1_000_000_000;
const units = (x: number) => Math.round(x * scale);
const average = (sum: number, n: number) => Math.round(sum / n) / scale;
const byId = (a: UpgradeDecisionRow, b: UpgradeDecisionRow) =>
  a.pairId < b.pairId ? -1 : a.pairId > b.pairId ? 1 : 0;

type Source = {
  items: UpgradeDecisionRow[];
  score: number;
  strict: boolean;
  baseline: number;
  candidate: number;
  strata: Set<string>;
};
type Totals = { count: number; sum: number; strict: number; baseline: number; candidate: number };
function remove(totals: Totals, source: Source): Totals {
  return {
    count: totals.count - 1,
    sum: totals.sum - source.score,
    strict: totals.strict - Number(source.strict),
    baseline: totals.baseline - source.baseline,
    candidate: totals.candidate - source.candidate,
  };
}
function stats(t: Totals) {
  return {
    score: t.count ? average(t.sum, t.count) : null,
    quality: t.strict
      ? {
          baseline: average(t.baseline, t.strict),
          candidate: average(t.candidate, t.strict),
          delta: average(t.candidate - t.baseline, t.strict),
        }
      : null,
  };
}

export function summarizeSources(rows: UpgradeDecisionRow[]) {
  const bySource = new Map<string, UpgradeDecisionRow[]>();
  for (const row of rows) {
    if (row.delta === null) continue;
    const group = bySource.get(row.sourceGroupId) ?? [];
    group.push(row);
    bySource.set(row.sourceGroupId, group);
  }
  const totals: Totals = { count: bySource.size, sum: 0, strict: 0, baseline: 0, candidate: 0 };
  const coverage = new Map<string, number>();
  const sources: Source[] = [];
  for (const items of bySource.values()) {
    const strict = items.filter((r) => !r.human && r.outcome !== "unknown");
    const point = (predicate: (r: UpgradeDecisionRow) => boolean) =>
      strict.length ? units(strict.filter(predicate).length / strict.length) : 0;
    const source: Source = {
      items,
      score: Math.round(items.reduce((n, item) => n + units(item.delta!), 0) / items.length),
      strict: !!strict.length,
      baseline: point((r) => r.outcome === "tied" || r.outcome === "regressed"),
      candidate: point((r) => r.outcome === "tied" || r.outcome === "improved"),
      strata: new Set(items.map((r) => r.stratum)),
    };
    for (const stratum of source.strata) coverage.set(stratum, (coverage.get(stratum) ?? 0) + 1);
    totals.sum += source.score;
    totals.strict += Number(source.strict);
    totals.baseline += source.baseline;
    totals.candidate += source.candidate;
    sources.push(source);
  }
  return { sources, totals, coverage, ...stats(totals) };
}

// For a predeclared, one-look quality-only comparison, each independent
// source's paired difference lies in [-1,1]. Use the two-sided 95% Hoeffding
// bound, with no switch to a point decision on small or all-tied samples.
function confirmationBounds(score: number, n: number): [number, number] {
  const radius = Math.sqrt((2 * Math.log(40)) / n);
  return [Math.max(-1, score - radius), Math.min(1, score + radius)];
}
export function qualityGates(quality: ReturnType<typeof stats>["quality"], policy: UpgradeDecisionSettings) {
  const floor = units(policy.minimumQuality ?? 0);
  return {
    belowBaseline: !!quality && units(quality.baseline) < floor,
    belowCandidate: !!quality && units(quality.candidate) < floor,
    excessiveLoss: !!quality && units(quality.delta) < -units(policy.maxQualityLoss ?? 0),
  };
}
function choose(t: Totals, policy: UpgradeDecisionSettings): UpgradeVerdict {
  const { score, quality } = stats(t);
  if (score === null) return "insufficient";
  const threshold = units(policy.minGain);
  const { belowBaseline, belowCandidate, excessiveLoss } = qualityGates(quality, policy);
  if (belowCandidate) return belowBaseline ? "both-fail" : "retain";
  if (policy.decisionScope === "confirmation") {
    const [lower, upper] = confirmationBounds(score, t.count);
    if (!excessiveLoss && lower > 0 && lower >= threshold / scale) return "replace";
    if (!belowBaseline && (upper <= 0 || upper < threshold / scale)) return "retain";
    return "insufficient";
  }
  if (excessiveLoss) return "retain";
  if (belowBaseline) return "replace";
  return units(score) > 0 && units(score) >= threshold ? "replace" : "retain";
}

export function compareSources(
  summary: ReturnType<typeof summarizeSources>,
  policy: UpgradeDecisionSettings,
) {
  const { totals, sources, score, coverage } = summary;
  const verdict = choose(totals, policy);
  const confirmation = policy.decisionScope === "confirmation";
  let interval: [number, number] | null = null;
  if (score !== null && confirmation) interval = confirmationBounds(score, totals.count);
  else if (score !== null && totals.count >= 20) {
    // Compatibility diagnostic only. Never used by choose() for the fixed pack.
    const variance = sources.reduce((n, s) => n + (s.score / scale - score) ** 2, 0) / (totals.count - 1);
    const radius = 1.96 * Math.sqrt(variance / totals.count);
    interval = [Math.max(-1, score - radius), Math.min(1, score + radius)];
  }
  let coverageDependencies = 0;
  const flips = sources.filter((s) => {
    if (
      totals.count - 1 < policy.minSources ||
      [...s.strata].some((stratum) => coverage.get(stratum) === 1) ||
      (s.strict && totals.strict === 1)
    ) {
      coverageDependencies++;
      return false;
    }
    const reduced = choose(remove(totals, s), policy);
    return (verdict === "replace" && reduced === "retain") || (verdict === "retain" && reduced === "replace");
  });
  const direction = verdict === "replace" ? -1 : 1;
  const candidates = (flips.length ? flips : sources.filter((s) => s.score !== 0))
    .map((source) => ({
      source,
      row: [...source.items].sort(
        (a, b) =>
          Math.abs(units(a.delta!) - source.score) - Math.abs(units(b.delta!) - source.score) || byId(a, b),
      )[0],
    }))
    .sort((a, b) => direction * (a.source.score - b.source.score));
  const selected = flips.length ? candidates : candidates.slice(0, 3);
  return {
    verdict,
    interval,
    coverageDependencies,
    pivotal: !!flips.length,
    representatives: selected.map((x) => x.row),
  };
}
