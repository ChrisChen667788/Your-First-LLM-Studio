import type { LocateSeed, TrialDigest } from "./locate-bridge";
import { readReceipts, seedBlock, type Plan, type Slot, type Grade, type Receipt } from "./trial-pair-plan";

export type State = "empty" | "cached" | "clipped" | "unknown" | "regrade" | "valid";
export type Result = { slot: Slot; state: State; grade?: Grade; prefix: boolean };
function evaluate(slot: Slot, r?: Receipt): Result {
  const source = r?.source;
  if (!source) return { slot, state: "empty", prefix: false };
  if (source === "cached" || source === "clipped" || source === "unknown")
    return { slot, state: source, prefix: false };
  const prefix = source === "prefix";
  return r.grade === "unknown"
    ? { slot, state: "regrade", prefix }
    : { slot, state: "valid", prefix, grade: r.grade };
}
const requiresRun = (x: Result) => x.state === "empty" || x.state === "cached" || x.state === "clipped";
export function matched(a: Result, b: Result) {
  if (!a.grade || !b.grade) return "open";
  if (a.grade === "ok" && b.grade !== "ok") return "loss";
  if (a.grade !== "ok" && b.grade === "ok") return "win";
  return a.grade === "ok" ? "bothPass" : "bothFail";
}
function summarize(list: Result[]) {
  const grades = list.flatMap((item) => (item.grade ? [item.grade] : []));
  const pass = grades.filter((g) => g === "ok").length;
  return {
    pass,
    n: grades.length,
    complete: grades.length === list.length,
    unstable: new Set(grades).size > 1,
  };
}
export type Decision =
  | "materials"
  | "unresolved"
  | "invalid"
  | "prohibited"
  | "spill"
  | "retry"
  | "unstable"
  | "reversed"
  | "missing"
  | "single"
  | "bothMiddle"
  | "bothPosition"
  | "leftMiddle"
  | "rightMiddle"
  | "position"
  | "weaker"
  | "sharedFailure"
  | "equal"
  | "better";
export function inspect(seed: LocateSeed, plan: Plan, text: string) {
  const ledger = readReceipts(plan, text);
  const rows = plan.slots.map((s) => evaluate(s, ledger.accepted.get(s.id)));
  const pairs: Array<{
    a: Result;
    b: Result;
    place: Slot["place"];
    round: number;
    order: Slot["side"];
    outcome: ReturnType<typeof matched>;
  }> = [];
  for (let i = 0; i < rows.length; i += 2) {
    const first = rows[i],
      second = rows[i + 1];
    const [a, b] = first.slot.side === "A" ? [first, second] : [second, first];
    pairs.push({
      a,
      b,
      place: a.slot.place,
      round: a.slot.round,
      order: first.slot.side,
      outcome: matched(a, b),
    });
  }
  const positions = plan.layouts.map((x) => {
    const same = pairs.filter((p) => p.place === x.place);
    return { ...x, A: summarize(same.map((q) => q.a)), B: summarize(same.map((q) => q.b)), pairs: same };
  });
  const wins = pairs.filter((p) => p.outcome === "win").length;
  const losses = pairs.filter((p) => p.outcome === "loss").length;
  const paired = pairs.filter((p) => p.outcome !== "open").length;
  const blocked = pairs.filter((p) => p.b.grade === "forbidden").length;
  const spills = pairs.filter((p) => p.b.grade === "spill").length;
  const prefix = rows.filter((r) => r.prefix).length;
  const unstable = positions.some((p) => p.A.unstable || p.B.unstable);
  const shared = pairs.some((p) => p.outcome === "bothFail");
  const original = positions.find((x) => x.original)!;
  const reversed =
    (original.pairs.some((x) => x.outcome === "win") && losses > 0) ||
    (original.pairs.some((x) => x.outcome === "loss") && wins > 0);
  const middleOnly = (key: "A" | "B") =>
    positions.every((p) => {
      const s = p[key];
      return s.complete && !s.unstable && s.n >= 2 && (p.place === "middle" ? s.pass === 0 : s.pass === s.n);
    });
  const left = middleOnly("A"),
    right = middleOnly("B");
  const contrast = positions.some((p) => p.A.pass && p.B.pass);
  const review = rows.filter((x) => x.state === "regrade" || x.state === "unknown");
  const queue = pairs
    .map((p) => (p.order === "A" ? [p.a, p.b] : [p.b, p.a]).filter(requiresRun).map((x) => x.slot))
    .filter((q) => q.length)
    .sort((a, b) => a.length - b.length);
  const needed = queue.flat().length;
  const pending = rows.filter((x) => !x.grade).length;
  const blockedBySource = seedBlock(seed);
  function decide(): [TrialDigest["verdict"], Decision] {
    if (blockedBySource) return ["insufficient", blockedBySource];
    if (ledger.errors.length) return ["insufficient", "invalid"];
    if (blocked) return ["keep", "prohibited"];
    if (spills) return ["keep", "spill"];
    if (review.length) return ["review", "retry"];
    if (unstable) return ["review", "unstable"];
    if (reversed) return ["review", "reversed"];
    if (needed) return ["insufficient", "missing"];
    if (plan.rounds < 2) return ["insufficient", "single"];
    if (left && right) return ["review", "bothMiddle"];
    if (right) return ["keep", "rightMiddle"];
    if (shared) return ["review", contrast ? "bothPosition" : "sharedFailure"];
    if (wins && losses) return ["review", "position"];
    if (losses) return ["keep", "weaker"];
    if (wins) return ["candidate", left ? "leftMiddle" : "better"];
    return ["keep", "equal"];
  }
  const [verdict, reason] = decide();
  const digest: TrialDigest = {
    sample: seed.sample,
    issue: seed.issue,
    verdict,
    paired,
    wins,
    losses,
    blocked,
    pending,
  };
  return {
    positions,
    rows,
    digest,
    reason,
    errors: ledger.errors,
    duplicates: ledger.duplicates,
    prefix,
    spills,
    reversed,
    unstable,
    review,
    queue,
    needed,
    tied: paired - wins - losses,
    bothFail: pairs.filter((p) => p.outcome === "bothFail").length,
  };
}
export type Inspection = ReturnType<typeof inspect>;
// This is an offline plan, not permission to run. Do not spend a single remaining
// request on a completely empty pair. Budget adjustments never change observations.
export function nextSteps(report: Inspection, budget: string) {
  const valid = /^(?:0|[1-9]\d?)$/.test(budget);
  const allocated: Slot[] = [];
  const stopped = report.reason !== "missing";
  if (valid && !stopped) {
    for (const group of report.queue) {
      if (allocated.length + group.length > Number(budget)) break;
      allocated.push(...group);
    }
  }
  return { valid, stopped, allocated, remaining: report.needed - allocated.length };
}
