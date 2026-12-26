import { callState, sides } from "./upgrade-accounting";
import type { UpgradeDecisionRow, UpgradePair, UpgradeReportCase, UpgradeScenarioReport } from "./upgrade-report";

export const materialKinds = ["regression", "seen", "fresh", "public", "unknown"] as const;
export type MaterialKind = (typeof materialKinds)[number];

export function materialKind(pair: UpgradeReportCase): MaterialKind {
  if (pair.regressionId) return "regression";
  if (pair.choiceRule) return "public";
  if (!pair.sourceGroupId || pair.sourceGroupId === "legacy:unassigned") return "unknown";
  if (pair.seen) return "seen";
  // Old archives only establish freshness for the holdout partition.
  return pair.holdout || pair.seen === false ? "fresh" : "unknown";
}

export function countsForDecision(pair: UpgradeReportCase, requireHoldout: boolean) {
  return materialKind(pair) === "fresh" && (!requireHoldout || pair.holdout);
}

function counters() {
  return { planned: 0, sources: 0, rules: 0, comparable: 0, baseline: 0, candidate: 0, reviewed: 0 };
}

export type ScoreBreakdown = Record<MaterialKind, ReturnType<typeof counters>>;

// One row per planned task and round. A pass here requires a comparable
// pair. Per-side accounting separately retains a lone verified success.
export function scoreBreakdown(pairs: UpgradePair[], rows: UpgradeDecisionRow[]): ScoreBreakdown {
  const groups = Object.fromEntries(materialKinds.map(kind => [kind, counters()])) as ScoreBreakdown;
  const sources = new Map(materialKinds.map(kind => [kind, new Set<string>()]));
  const byId = new Map(rows.map(row => [row.pairId, row]));
  for (const pair of pairs) {
    const kind = materialKind(pair);
    const group = groups[kind];
    const row = byId.get(pair.id);
    group.planned++;
    if (pair.sourceGroupId && pair.sourceGroupId !== "legacy:unassigned") {
      group.sources = sources.get(kind)!.add(pair.sourceGroupId).size;
    }
    if (pair.preference) {
      if (row?.human) group.reviewed++;
      continue;
    }
    group.rules++;
    if (!row || row.outcome === "unknown") continue;
    group.comparable++;
    if (row.outcome === "tied" || row.outcome === "regressed") group.baseline++;
    if (row.outcome === "tied" || row.outcome === "improved") group.candidate++;
  }
  return groups;
}

// Costs describe alternative scopes, never a request to retry automatically.
// Runtime evidence, unavailable grades and missing votes can require review
// without requiring generation. Unknown dispatch is never a safe retry.
export function missingEvidence(
  scene: UpgradeScenarioReport, pairs: Map<string, UpgradePair>, minSources: number, rounds: number,
) {
  const required = scene.rows.filter(row => {
    const pair = pairs.get(row.pairId);
    return row.critical && row.delta === null && (!pair || materialKind(pair) !== "public");
  });
  let missingSides = 0;
  for (const row of required) {
    const pair = pairs.get(row.pairId);
    if (!pair) continue;
    for (const side of sides) {
      const state = callState(pair[side]);
      if (state !== "completed" && state !== "reused" && state !== "unknown") missingSides++;
    }
  }
  const shortfall = Math.max(0, minSources - scene.sources);
  return {
    required,
    missingSides,
    excludedCalls: (scene.excludedRequired?.length ?? 0) * rounds * 2,
    shortfall,
    newSourceCalls: shortfall * rounds * 2,
  };
}
