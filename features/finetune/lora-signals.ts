import type { LoraRetest } from "./lora-retest";

export const signals = ["gain", "loss", "rescued", "damaged", "unknown", "mixed", "drift", "unverified", "overlap"] as const;
export type LoraSignal = typeof signals[number];

// Keep the trace in the UI. The sharing format has counts only, not even original source identifiers.
export function loraSignals(report: LoraRetest, language?: string) {
  const rows = report.planned.flatMap((pair, index) => {
    if (language !== undefined && language !== (pair.task.language ?? "")) return [];
    const source = (pair.task.originalSourceGroupId ?? pair.task.source).normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
    const roll = report.rollback[index];
    const flags = new Set<LoraSignal>();
    const usable = pair.independent && pair.complete && pair.verified;
    const before = pair.baseline, after = pair.candidate;
    const comparable = usable && before?.value != null && after?.value != null;
    if (!pair.independent) flags.add("overlap");
    if (!pair.complete || !pair.verified) flags.add("unverified");
    if (report.roundTrip && (!roll.measured || !roll.sameValue || !roll.stable)) flags.add("drift");
    if (usable) {
      if (!comparable) flags.add("unknown");
      if (before?.value === false && after?.value === true) flags.add("gain");
      if (before?.value === true && after?.value === false) flags.add("loss");
      if (!before?.strict && after?.strict && !flags.has("gain")) flags.add("rescued");
      if (before?.strict && !after?.strict && !flags.has("loss")) flags.add("damaged");
    }
    return [{ index, source, usable, comparable, flags }];
  });
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const g = groups.get(row.source) ?? [];
    g.push(row);
    groups.set(row.source, g);
  }
  let comparableSources=0, improved=0, regressed=0, mixed=0;
  for (const group of groups.values()) {
    const positive = group.some(r => r.flags.has("gain"));
    const negative = group.some(r => r.flags.has("loss"));
    if (positive && negative) {
      mixed++;
      for (const row of group) if (row.usable) row.flags.add("mixed");
    }
    // Don't call a source an improvement when some of its repetitions are unknowable.
    if (!group.every(r => r.comparable)) continue;
    comparableSources++;
    if (positive && !negative) improved++;
    if (negative && !positive) regressed++;
  }
  const count = (flag: LoraSignal) => rows.filter(r=>r.flags.has(flag)).length;
  return {
    summary: {
      schema:"studio.lora-counts.v1", scope:language===undefined ? "all" : "filtered",
      planned:rows.length, eligible:rows.filter(r=>r.usable).length, comparable:rows.filter(r=>r.comparable).length,
      gain:count("gain"), loss:count("loss"), rescued:count("rescued"), damaged:count("damaged"),
      unknown:count("unknown"), unverified:count("unverified"), overlap:count("overlap"),
      drift:report.roundTrip ? count("drift") : null, restored:report.roundTrip ? report.restored : null,
      sources:groups.size, comparableSources, improved, regressed, mixed,
      custom:report.data.audit.custom, fullReportHasGaps:report.gaps.length>0,
    },
    matches: (flag: LoraSignal) => rows.filter(r=>r.flags.has(flag)).map(r=>r.index),
  };
}
