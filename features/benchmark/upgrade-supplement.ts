import { UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import { countsForDecision } from "./upgrade-score-breakdown";
import { buildUpgradeReport, scenarioPolicy } from "./upgrade-report";
import { reportInput, type UpgradeDetail, type UpgradeSession } from "./upgrade-session";
import { libraryExposure, type SeenGroup, type UpgradePlanInput } from "./upgrade-planner";
import { projectExposure } from "./upgrade-exposure";
import type { RegressionEntry } from "./upgrade-regression-types";

// A supplemental run contains only unseen source groups from still deficient strata.
// The parent answer sheet, its votes, and its original run ID stay independently reviewable.
export function missingStrataInput(
  detail: UpgradeDetail,
  catalog: RegressionEntry[],
  previous: UpgradeSession[] = [],
  seen: SeenGroup[] = [],
): UpgradePlanInput | null {
  const { session, evaluation } = detail;
  if (!evaluation) return null;
  const { plan, policy } = session;
  const input = reportInput(session, evaluation);
  const summary = buildUpgradeReport(input, policy, session.votes);
  const selected = new Map(input.cases.map(row => [row.caseId, row]));
  const known = new Set([
    ...plan.selected.map((c) => c.sourceGroupId),
    ...(plan.input.reviewedSources ?? []),
    ...projectExposure(plan.input.pack, seen),
    ...libraryExposure(plan.input.pack, catalog),
    ...previous.flatMap((r) => r.plan.selected.map((c) => c.sourceGroupId)),
  ]);
  const available = plan.population.filter(row =>
    !row.choiceRule && !row.regressionId && !row.previousRun &&
    row.sourceGroupId !== UNASSIGNED_LEGACY_SOURCE_GROUP && !known.has(row.sourceGroupId));
  const rows = summary.scenarios.flatMap(scene => {
    const pool = available.filter(row => row.scenario === scene.scenario);
    const threshold = scenarioPolicy(policy, scene.scenario);
    const covered = new Set(scene.rows
      .filter(row => row.delta !== null && countsForDecision(selected.get(row.caseId)!, threshold.requireHoldout))
      .map(row => row.stratum));
    const missing = pool.filter(row => !covered.has(row.stratum));
    if (missing.length) return missing;
    return scene.sources < threshold.minSources ? pool : [];
  });
  if (!rows.length) return null;
  return {
    ...plan.input,
    judgement: undefined,
    pack: {
      scope: plan.input.pack.scope,
      label: "补测 · " + plan.input.pack.label.slice(0, 185),
      cases: rows.map((c) => {
        const { partition: _partition, regressionId: _regressionId, ...item } = c;
        return item;
      }),
    },
    regressionIds: undefined,
    reviewedSources: undefined,
    mode: "stratified",
    holdoutPercent: 100,
    subset: "holdout",
    reuseOf: undefined,
    supplementOf: session.id,
  };
}
