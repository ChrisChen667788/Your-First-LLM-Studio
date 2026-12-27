import { sameRegressionMaterial, sameUpgradeScope, type RegressionEntry } from "./upgrade-regression-types";
import type { UpgradeSession } from "./upgrade-session";
import type { StabilityTask } from "./stability-review";

// Only match the exact material inside the current project and pack lineage.
// An unrelated prior task with the same case ID must never be toggled.
export function retestMatches(session: UpgradeSession, scene: string, records: RegressionEntry[]) {
  const scope = session.plan.input.pack.scope;
  const relevant = records.filter((row) => sameUpgradeScope(scope, row.scope) && row.item.scenario === scene);
  const cases = session.plan.selected.filter((row) => row.scenario === scene);
  const map = new Map<string, RegressionEntry>();
  const missing = new Set(relevant.filter((row) => row.active).map((row) => row.id));
  const ambiguous = new Set<string>();
  for (const item of cases) {
    const matches = relevant.filter((row) => sameRegressionMaterial(item, row.item));
    for (const row of matches) missing.delete(row.id);
    if (matches.length === 1) map.set(item.caseId, matches[0]);
    if (matches.length > 1) ambiguous.add(item.caseId);
  }
  return { map, missing: missing.size, ambiguous };
}
export function retestCommand(
  session: UpgradeSession,
  task: StabilityTask,
  records: RegressionEntry[],
  reason: string,
) {
  const item = session.plan.selected.find((row) => row.caseId === task.caseId);
  if (
    !item ||
    !session.plan.input.pack.scope ||
    !session.plan.manifestDigest ||
    session.jobs.evaluation?.status !== "completed"
  )
    return null;
  const matches = retestMatches(session, item.scenario, records);
  if (matches.ambiguous.has(item.caseId)) return null;
  const record = matches.map.get(item.caseId);
  if (record) return { action: "active" as const, id: record.id, active: !record.active };
  const side = task.candidate.flip ? ("candidate" as const) : ("baseline" as const);
  const pairId = task[side].firstWrong;
  if (!task[side].flip || !pairId) return null;
  return { action: "benchmark" as const, sessionId: session.id, pairId, side, reason };
}
