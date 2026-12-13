import { buildUpgradeReport, scenarioPolicy } from "./upgrade-report";
import { reportInput, type UpgradeDetail, type UpgradeSession } from "./upgrade-session";
import { seenGroupIds, type SeenGroup, type UpgradePlanInput } from "./upgrade-planner";
import { sameUpgradeScope, type RegressionEntry } from "./upgrade-regression-types";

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
  const summary = buildUpgradeReport(reportInput(session, evaluation), policy, session.votes);
  const known = new Set([
    ...plan.selected.map((c) => c.sourceGroupId),
    ...(plan.input.reviewedSources ?? []),
    ...seenGroupIds(plan.input.pack.scope, seen),
    ...catalog.filter(r=>sameUpgradeScope(plan.input.pack.scope, r.scope)).map((r) => r.item.sourceGroupId),
    ...previous.flatMap((r) => r.plan.selected.map((c) => c.sourceGroupId)),
  ]);
  const available = plan.population.filter(row => !known.has(row.sourceGroupId));
  const rows = summary.scenarios.flatMap(scene => {
    const pool = available.filter(row => row.scenario === scene.scenario);
    const threshold = scenarioPolicy(policy, scene.scenario);
    const covered = new Set(scene.rows
      .filter(row => (!threshold.requireHoldout || row.holdout) && row.delta !== null)
      .map(row => row.stratum));
    const missing = pool.filter(row => !covered.has(row.stratum));
    if (missing.length) return missing;
    return scene.sources < threshold.minSources ? pool : [];
  });
  if (!rows.length) return null;
  return {
    ...plan.input,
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
    supplementOf: session.id,
  };
}
