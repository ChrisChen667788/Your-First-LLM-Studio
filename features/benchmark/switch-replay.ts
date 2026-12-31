import { compareDual, pairDual, type DualReview } from "./dual-batch";
import { BatchError, pairBatch, checkBatchText, outputAt, reusableReference } from "./personal-json-batch";

export const replayArms = ["A", "B", "repeat", "C"] as const;
export type ReplayArm = (typeof replayArms)[number];
export const replayOrder = ["gap", "unstable", "relapse", "regression", "persistent", "recovery", "passed"] as const;
export type ReplayGroup = (typeof replayOrder)[number];
type Pair = DualReview["rows"][number];

function classify(first: Pair, next: Pair): ReplayGroup {
  // A missing historical A must not erase a valid B→B′→C trajectory.
  const b = first.B.result?.base,
    repeat = next.A.result?.base;
  if (!b || b === "pending" || next.base === "gap") return "gap";
  if (b !== repeat) return "unstable";
  if (next.base === "regression" && first.base === "recovery") return "relapse";
  return next.base;
}

function continuity(
  first: Pair,
  next: Pair,
  b: string,
  repeat: string,
): "unknown" | "flipped" | "identical" | "different" {
  const a = first.B,
    r = next.A;
  if (
    !a.result ||
    !r.result ||
    !a.observed ||
    !r.observed ||
    a.result.base === "pending" ||
    r.result.base === "pending"
  )
    return "unknown";
  if (a.result.base !== r.result.base) return "flipped";
  const value = outputAt(b, a.observed);
  return value !== undefined && value === outputAt(repeat, r.observed) ? "identical" : "different";
}

export class ReplayError extends BatchError {
  constructor(
    readonly arm: "repeat" | "C",
    cause: BatchError,
  ) {
    super(cause.code);
  }
}
function paired(expected: string, text: string, arm: "repeat" | "C") {
  try {
    return pairBatch(expected, text);
  } catch (e) {
    if (e instanceof BatchError) throw new ReplayError(arm, e);
    throw e;
  }
}

type Inputs = { expected: string; initial: string; baseline: string; repeat: string; candidate: string };

// Both comparisons use the original reference and default rules. Trial rules
// from the first panel are intentionally local to that preview.
export function switchReplay({ expected, initial, baseline, repeat, candidate }: Inputs) {
  const first = compareDual(pairDual(expected, initial, baseline));
  const next = compareDual({ A: paired(expected, repeat, "repeat"), B: paired(expected, candidate, "C") });
  const bridge = { unknown: 0, flipped: 0, different: 0, identical: 0 };
  const groups = { gap: 0, unstable: 0, relapse: 0, regression: 0, persistent: 0, recovery: 0, passed: 0 };
  if (first.rows.length !== next.rows.length) throw new Error("Reference row count changed");
  const rows = first.rows.map((item, i) => {
    const later = next.rows[i],
      line = item.expected.line;
    if (line !== later.expected.line) throw new Error("Mismatched reference");
    const stability = continuity(item, later, baseline, repeat);
    const group = classify(item, later);
    bridge[stability]++;
    groups[group]++;
    return {
      line,
      group,
      stability,
      expected: item.expected,
      sides: { A: item.A, B: item.B, repeat: later.A, C: later.B },
    };
  });
  const unpaired = {
    A: first.unpaired.A.length,
    B: first.unpaired.B.length,
    repeat: next.unpaired.A.length,
    C: next.unpaired.B.length,
  };
  const summary = {
    schema: "studio.switch-replay-counts.v1",
    expected: rows.length,
    first: first.base,
    next: next.base,
    unpaired,
    bridge,
    groups,
  };
  // Bind any follow-up to this exact reference without serializing it.
  const subset = (lines: readonly number[]) => referenceSubset(expected, lines);
  return { rows, summary, canReuse: reusableReference(expected), subset };
}

export type SwitchReplayResult = ReturnType<typeof switchReplay>;
export function riskLines(review: SwitchReplayResult) {
  return review.rows.filter((r) => r.group !== "passed" && r.group !== "recovery").map((r) => r.line);
}
export function replayView(review: SwitchReplayResult, filter: ReplayGroup | "all") {
  return review.rows
    .filter((r) => filter === "all" || r.group === filter)
    .sort((a, b) => replayOrder.indexOf(a.group) - replayOrder.indexOf(b.group) || a.line - b.line);
}

export function referenceSubset(text: string, selection: readonly number[]) {
  const wanted = new Set(selection),
    { lines } = checkBatchText(text);
  if (!selection.length || selection.length !== wanted.size || !reusableReference(text)) return null;
  const subset = lines.filter((_, i) => wanted.has(i + 1));
  if (subset.length !== selection.length) return null;
  return subset.join("\n");
}
