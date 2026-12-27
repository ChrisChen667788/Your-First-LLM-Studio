import { loadCommand, retryPlan } from "./load-handoff";
import { failedLoad, localLoadSchema, type LocalLoad } from "./local-load";

// A retry is a fresh measurement. Preserve the entire interrupted level,
// including warm-up. Never use data from the receipt as shell text beyond
// the validated service/workload enums and the normalized integer plan.
export function loadRecovery(report: LocalLoad) {
  if (report.schema !== localLoadSchema || report.status === "complete") return null;
  const { plan, warmup, batches } = report;
  const perLevel = plan.rounds * 4;
  const all = batches.flatMap(b => b.rows);
  const warmErrors = warmup.filter(failedLoad);
  const last = batches.at(-1);
  const timedErrors = last?.rows.filter(failedLoad) ?? [];
  const warming = warmup.length < plan.warmups || warmErrors.length > 0;
  const interrupted = !!last && (last.rows.length < perLevel || timedErrors.length > 0);
  const phase = warming ? (warmup.length ? "warm" : "before")
    : interrupted ? "during" : batches.length ? "between" : "beforeLevel";
  const width = interrupted ? last.width : plan.widths[batches.length];
  const planned = plan.widths.length * perLevel;
  const errors = warming ? warmErrors : timedErrors;
  const level = retryPlan(plan,width,"level");
  const diagnostic = retryPlan(plan,width,"diagnostic");
  const unissued = perLevel - (interrupted ? last.rows.length : 0);
  const preview = loadCommand(level.plan,report.service,"MODEL_ID","",true);
  return {
    phase, width, errors, level, diagnostic, unissued, planned, sent: all.length, failed: all.filter(failedLoad).length,
    unsent: planned - all.length, warmFailed: warmErrors.length, preview,
    maxCalls: perLevel + plan.warmups,
  };
}
