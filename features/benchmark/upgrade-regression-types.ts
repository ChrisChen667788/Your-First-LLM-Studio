import type { UpgradePoolCase } from "./upgrade-planner";

export type UpgradeScope = { projectId: string; lineageId: string };
export function parseUpgradeScope(input: unknown): UpgradeScope {
  const value = input as Partial<UpgradeScope> | null;
  function key(raw: unknown, field: string) {
    if (typeof raw !== "string" || !raw.trim() || raw.trim().length > 256 || /[\u0000-\u001f]/u.test(raw))
      throw new Error(`请填写有效的${field}（最多 256 字符）。`);
    return raw.trim();
  }
  return { projectId: key(value?.projectId, "项目"), lineageId: key(value?.lineageId, "题包系列") };
}

// Deliberately never associate two legacy records by their shared lack of ownership.
export function sameUpgradeScope(left?: UpgradeScope, right?: UpgradeScope) {
  return !!left && !!right && left.projectId === right.projectId && left.lineageId === right.lineageId;
}

export type RegressionEntry = {
  id: string;
  active: boolean;
  scope?: UpgradeScope;
  item: UpgradePoolCase;
};
export type RegressionObservation = {
  origin: "compare" | "benchmark";
  runId: string;
  targetId: string;
  round: number;
  output: string;
  reason: string;
  at: string;
};
export type StoredRegression = RegressionEntry & { observations: RegressionObservation[] };

export function sameRegressionMaterial(a: UpgradePoolCase, b: UpgradePoolCase) {
  return (
    a.prompt === b.prompt &&
    a.contextProbe === b.contextProbe &&
    JSON.stringify(a.language) === JSON.stringify(b.language) &&
    a.scenario === b.scenario &&
    a.sourceGroupId === b.sourceGroupId &&
    JSON.stringify(a.jsonRule ?? a.choiceRule ?? null) === JSON.stringify(b.jsonRule ?? b.choiceRule ?? null)
  );
}
