import type { AuditRow } from "./return-audit";
import type { Feedback, Observation } from "./follow-up";

type FieldEntry = { index: number; record: Observation };
type Track = "unaided" | "helped" | "blocked" | "unfinished";
function track({ first }: Observation): Track {
  if (first.seconds.length < 4) return "unfinished";
  return first.helped ? "helped" : first.blockedAt === null ? "unaided" : "blocked";
}

// Only called after batch validation. Neither participant IDs nor opaque run
// handles leave the grouping step. A follow-up can be split across files.
function classify(entries: FieldEntry[]) {
  const first = entries[0].record;
  const response = entries.find(e => e.record.result !== null);
  const result = response?.record.result ?? null;
  const evidence = entries.find(e => "pair" in e.record)?.record;
  const proof = evidence && "pair" in evidence ? evidence : null;
  const stage = track(first);
  const feedback = entries.find(e => e.record.feedback)?.record.feedback;
  const eligible = stage !== "unfinished" && !!result && result !== "lost" && result !== "none";
  const unresolved = stage !== "unfinished" && (!result || result === "lost");
  const files = entries.map(e => e.index);
  const fields = {
    stage, files, result, eligible, unresolved, feedback,
    replyFile: eligible ? response?.index : undefined,
    explained: first.first.outcome !== "还没判断",
    answered: first.first.seconds.length === 5,
  };
  function status() {
    if (stage === "unfinished") return "unfinished";
    if (!result) return proof ? "origin" : "pending";
    if (result !== "self") return result;
    if (!proof) return "noProof";
    if (proof.schema !== "studio.follow-up.v4" || !proof.pair.coverage) return "legacy";
    const { required, covered } = proof.pair.coverage;
    if (required > covered) return "missing";
    return proof.decision ? "complete" : "decision";
  }
  const coverage = proof?.pair.coverage;
  return {
    ...fields, status: status(),
    missing: coverage ? coverage.required - coverage.covered : undefined,
    // A user's recollection is not the same as having actually run a saved
    // failure. Keep the recollection and flag the missing corroboration.
    checkImpact: eligible && (feedback === "changed" || feedback === "confirmed") && !coverage?.covered,
  };
}
export type FieldPerson = ReturnType<typeof classify>;

export function fieldPeople(validRows: readonly AuditRow[]) {
  const groups = new Map<string, FieldEntry[]>();
  for (const {index, record} of validRows) {
    if (!record || record.first.attempt !== "first" || record.first.kind !== "participant") continue;
    const id = record.first.participant;
    const group = groups.get(id) ?? [];
    group.push({index, record});
    groups.set(id, group);
  }
  return [...groups.values()].map(classify);
}

export function fieldBreakdown(people: readonly FieldPerson[]) {
  const buckets = (["unaided","helped","blocked","unfinished"] as const).map(stage => {
    const rows = people.filter(r => r.stage === stage);
    const eligible = rows.filter(r => r.eligible);
    return {
      stage, total:rows.length, eligible: eligible.length,
      self:eligible.filter(r => r.result === "self").length,
      strict:eligible.filter(r => r.status === "complete").length,
      explained:rows.filter(r => r.explained).length,
      found:rows.filter(r => r.answered).length,
      unresolved:rows.filter(r => r.unresolved).length,
    };
  }).filter(r => r.total > 0);
  const eligible = people.filter(r => r.eligible);
  const self = eligible.filter(r => r.result === "self").length;
  const unknown = people.filter(r => r.unresolved).length;
  const total = eligible.length + unknown;
  const sensitivity = !unknown || !eligible.length ? null : {
    unknown, total, low:self / total, high:(self + unknown) / total,
    flips: self * 2 < total && (self + unknown) * 2 >= total,
  };
  const reasons = (["self", "reminded", "assisted", "declined"] as const).map(result => {
    const rows = eligible.filter(r => r.result === result);
    const counts = new Map<Feedback, number>();
    for (const {feedback} of rows) if (feedback) counts.set(feedback,(counts.get(feedback) ?? 0) + 1);
    const missing = rows.filter(r => !r.feedback).length;
    return {
      result, total:rows.length, missing,
      counts:[...counts.entries()].sort(([a,x],[b,y]) => y-x || a.localeCompare(b,"en")),
      unverified:rows.filter(r => r.checkImpact).length,
    };
  }).filter(r => r.total > 0);
  return {buckets, sensitivity, reasons};
}
