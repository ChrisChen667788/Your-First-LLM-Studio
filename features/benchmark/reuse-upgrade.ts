import type { UpgradeDetail, UpgradeSession } from "./upgrade-session";
import { previousChoice } from "./personal-decision";

import type { UpgradePlan } from "./upgrade-planner";

// Start with the original worksheet, never the expanded population. The planner
// resolves active regressions again so retired or newly added cases stay current.
export function reuseUpgrade(plan: UpgradePlan) {
  const { pack, budget, seed, mode, subset, rounds, holdoutPercent } = plan.input;
  if (!pack.scope || !plan.manifestDigest) return null;
  const exposed = new Map(plan.selected.map((item) => [item.caseId, item.partition]));
  return {
    pack: {
      ...pack,
      scope: pack.scope,
      cases: pack.cases.map((item) =>
        item.previousRun || !exposed.has(item.caseId)
          ? item
          : {
              ...item,
              previousRun: { holdout: exposed.get(item.caseId) === "holdout" },
            },
      ),
    },
    baselineId: plan.baselineId,
    seed,
    mode,
    rounds,
    budget,
    holdoutPercent,
    // Prior holdouts have been seen. Reserve any untouched holdout by default.
    subset: subset === "holdout" || subset === "regression" ? ("development" as const) : subset,
  };
}

// Each scenario is stored against the original answer log, not against the
// translated recommendation. A mixed or incomplete choice needs a new baseline.
export function returnDraft(prior: UpgradeSession, log: UpgradeDetail["evaluation"], store?: Pick<Storage, "getItem">) {
  const base = reuseUpgrade(prior.plan);
  const job = prior.jobs.evaluation;
  if (!base || !log || !job || job.status !== "completed" || (log.runId ?? log.id) !== job.runId) return null;
  const scenes = new Set(prior.plan.population.map(row => row.scenario)).size;
  const choice = store ? previousChoice(store, log.id, scenes) : null;
  const baselineId = choice === 1 ? prior.plan.candidateId : choice === 2 ? prior.plan.baselineId : "";
  return {
    ...base, baselineId, choice, prior,
    reuseOf: { id: prior.id, runId: job.runId },
  };
}
export type ReturnDraft = NonNullable<ReturnType<typeof returnDraft>>;

export function changedBaseline(prior: UpgradeSession, next: Pick<UpgradeSession, "recovery" | "plan" | "identities">) {
  const id = next.plan.baselineId;
  const side = [prior.plan.baselineId, prior.plan.candidateId].indexOf(id);
  if (side < 0) return false;
  const before = prior.recovery?.targets.find(t => t.targetId === id);
  const after = next.recovery?.targets.find(t => t.targetId === id);
  return prior.identities[side].variantKey !== next.identities[0].variantKey ||
    (!!before && ["files", "template", "adapter", "runtime"].some(k =>
      before[k as keyof typeof before] !== after?.[k as keyof typeof before]));
}
