import { createHash } from "node:crypto";
import { materialKey, seenGroupIds, type SeenGroup, type UpgradePack } from "./upgrade-planner";

export function materialDigest(projectId: string, prompt: string) {
  return createHash("sha256").update(materialKey(projectId, prompt)).digest("hex");
}

// Called only on normalized packs. Never trust a digest or freshness flag supplied
// by the browser when recomputing the freeze, supplemental plan or run claim.
export function projectExposure(pack: UpgradePack, seen: SeenGroup[]) {
  const scope = pack.scope;
  if (!scope || !seen.length) return [];
  const current = pack.cases.map(({ sourceGroupId, prompt }) => ({
    sourceGroupId,
    materialDigest: materialDigest(scope.projectId, prompt),
  }));
  return seenGroupIds(scope, seen, current);
}
