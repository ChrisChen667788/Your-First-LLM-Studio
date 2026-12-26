import { readPersonalImport } from "./upgrade-import";
import { isPrivateReturnTask, returnTaskKey } from "./return-material";
import { rebuildUpgradePlan, type UpgradePack, type UpgradePlan, type UpgradePoolCase } from "./upgrade-planner";
import type { RegressionEntry } from "./upgrade-regression-types";
import type { ReturnDraft } from "./reuse-upgrade";

export function reviseWorksheet(pack: UpgradePack, row: UpgradePoolCase, fresh: boolean, english: boolean) {
  const previous = pack.cases.find(item => item.caseId === row.caseId);
  if (previous?.choiceRule || previous?.contextProbe || previous?.previousRun?.regressionId || row.choiceRule || row.contextProbe)
    throw new Error(english ? "Keep the original test protocol." : "请保留原题的评测协议。");
  const seen = previous ? previous.previousRun ?? { holdout: false } : fresh ? undefined : { holdout: false };
  const item = { ...row, previousRun: seen };
  const cases = previous ? pack.cases.map(c => c === previous ? item : c) : [...pack.cases, item];
  // Apply the same size, sensitive data and duplicate checks as the initial import.
  return readPersonalImport(JSON.stringify({ scope: pack.scope, label: pack.label, cases }), "json", english);
}

export function revisionSummary(original: UpgradePlan, pack: UpgradePack, selected: UpgradePlan["selected"]) {
  const before = new Map(original.input.pack.cases.map(r => [r.caseId, r]));
  const answered = new Set(original.selected.filter(isPrivateReturnTask).map(returnTaskKey));
  const kept = new Set(pack.cases.map(r => r.caseId));
  const added: string[] = [], changed: string[] = [];
  for (const row of pack.cases) {
    const old = before.get(row.caseId);
    if (!old) added.push(row.caseId);
    else if (returnTaskKey(old) !== returnTaskKey(row) || old.critical !== row.critical || old.stratum !== row.stratum)
      changed.push(row.caseId);
  }
  const removed = [...before.keys()].filter(id => !kept.has(id));
  const chosen = new Set(selected.map(row => row.caseId));
  const skipped = [...added, ...changed].filter(id => !chosen.has(id));
  const common = new Set(selected.filter(r => isPrivateReturnTask(r) && answered.has(returnTaskKey(r))).map(returnTaskKey));
  return { added, changed, removed, skipped, common: common.size };
}

// The full cost includes injected old failures, but a task already present in
// the worksheet is billed only once. Use the dispatch planner for both counts.
export function fullRevision(draft: ReturnDraft, pack: UpgradePack, catalog: RegressionEntry[], rounds: number) {
  const plan = rebuildUpgradePlan({ input: {
    ...draft.prior.plan.input, pack, rounds, reuseOf: draft.reuseOf, supplementOf: undefined,
    subset: "all", mode: "stratified", budget: { kind: "calls", calls: 5120 },
  } }, catalog);
  const failures = plan.population.filter(r => r.regressionId).length;
  return { count: plan.population.length, failures, calls: plan.population.length * 2 * rounds };
}
