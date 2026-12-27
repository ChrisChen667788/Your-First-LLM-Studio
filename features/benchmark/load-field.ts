import { failedLoad, localLoadSchema, type LocalLoad } from "./local-load";
import { loadRecovery } from "./load-recovery";
import type { RetryMode } from "./load-handoff";
import { reuseDecision } from "./follow-up";
import type { BatchAudit } from "./return-audit";

// A diagnostic is a usability exercise, never a person's second model choice.
// There is deliberately no conversion from a short run to a follow-up record.
export function loadTrial(reports: LocalLoad[], previews: Partial<Record<number,RetryMode>>) {
  const first = reports.findIndex(r => r.schema === localLoadSchema && r.status === "complete" &&
    r.plan.widths.length === 1 && r.plan.widths[0] === 1 && r.plan.rounds === 1 &&
    r.batches[0]?.rows.length === 4 && !r.batches[0].rows.some(failedLoad));
  const stop = reports.findIndex(r => !!loadRecovery(r));
  const interrupted = stop < 0 ? null : loadRecovery(reports[stop]);
  const stage = interrupted?.phase ?? null;
  const selected = stop < 0 ? null : previews[stop] ?? null;
  const correct = first < 0 ? null : reports[first].batches[0].rows.filter(r => r.outcome === "correct").length;
  return { first, correct, stop, stage, selected };
}

// Reuse the same eligibility, deduplication, conflicts and threshold as the
// upgrade report. Do not raise a rate from a selectively checked subset.
export function reviewedReturns(batch: BatchAudit, checked: readonly number[], distinct: boolean) {
  if (!batch.summary) return null;
  const eligible = batch.opportunities;
  const verified = eligible.filter(row => checked.includes(row.index)).length;
  const all = verified > 0 && verified === eligible.length && verified === batch.summary.opportunities;
  const decision = reuseDecision(batch.summary, all && distinct);
  return { eligible, verified, all, rate: decision.rate, voluntary: batch.summary.totals.self };
}
