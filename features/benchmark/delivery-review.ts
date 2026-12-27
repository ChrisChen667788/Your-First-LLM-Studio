import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import { generationClipped } from "./answer-completeness";
import { bins, inQuestionOrder, type ArchiveItem } from "./archive-review";
import { callState, sides } from "./upgrade-accounting";

// This describes the saved final answer, independent of retries and the grade.
// In particular, no output field cannot establish an empty response.
export const reasons = {
  body: "available",
  empty: "failed",
  input: "failed",
  length: "failed",
  filtered: "failed",
  tool: "failed",
  timeout: "failed",
  oom: "failed",
  cancelled: "failed",
  failed: "failed",
  archived: "unknown",
  unsaved: "unknown",
  missing: "unknown",
  skipped: "unknown",
  unknown: "unknown",
  ending: "unknown",
} as const;
export type DeliveryReason = keyof typeof reasons;

export function deliveryReason(sample?: AgentBenchmarkSample): DeliveryReason {
  if (!sample) return "missing";
  const state = callState(sample);
  if (state !== "completed" && state !== "reused") return state;
  const finish = sample.finishReason?.trim().toLowerCase();
  if (sample.runtimeEvidence?.inputTruncated) return "input";
  if (generationClipped(sample)) return "length";
  if (finish === "content_filter" || finish === "safety") return "filtered";
  if (finish === "tool_calls" || finish === "function_call") return "tool";
  if (finish === "error") return "failed";
  if (
    sample.outputTruncated ||
    (sample.outputTruncated !== false && (sample.outputText?.length ?? 0) >= BENCHMARK_OUTPUT_LIMIT)
  )
    return "archived";
  if (typeof sample.outputText !== "string") return "unsaved";
  if (finish && !["stop", "eos", "end_turn"].includes(finish)) return "ending";
  return /[^\s\u200B-\u200F\u2060]/u.test(sample.outputText) ? "body" : "empty";
}

function inspect(sample?: AgentBenchmarkSample) {
  const reason = deliveryReason(sample);
  return {
    reason,
    status: reasons[reason],
    unconfirmedStop: reason === "body" && !sample?.finishReason?.trim(),
    reused: !!sample?.resumedFromCheckpoint && sample.ok,
  };
}
type Side = ReturnType<typeof inspect>;
function compare(left: Side, right: Side): "unknown" | "neither" | "recovered" | "lost" | "both" {
  if (left.status === "unknown" || right.status === "unknown") return "unknown";
  if (left.status === "failed") return right.status === "failed" ? "neither" : "recovered";
  return right.status === "failed" ? "lost" : "both";
}

export function deliveryRows(items: readonly ArchiveItem[]) {
  return inQuestionOrder(items).map(({ pair, number }) => {
    const baseline = inspect(pair.baseline),
      candidate = inspect(pair.candidate);
    return { id: pair.id, number, round: pair.round, baseline, candidate, change: compare(baseline, candidate) };
  });
}
export type DeliveryRow = ReturnType<typeof deliveryRows>[number];
export type DeliveryView = "all" | "failures" | DeliveryRow["change"];

export function filterDelivery(rows: DeliveryRow[], view: DeliveryView, reason?: DeliveryReason) {
  return rows.filter(
    (row) =>
      (view === "all" ||
        view === row.change ||
        (view === "failures" && sides.some((side) => row[side].status === "failed"))) &&
      (!reason || sides.some((side) => row[side].reason === reason)),
  );
}

export const reasonKeys = Object.keys(reasons) as DeliveryReason[];
export function deliveryCounts(rows: DeliveryRow[]) {
  const sideCounts = () => ({
    available: 0,
    failed: 0,
    unknown: 0,
    known: 0,
    unconfirmedStop: 0,
    reused: 0,
    causes: bins(reasonKeys),
  });
  const counts = {
    total: rows.length,
    comparable: 0,
    both: 0,
    neither: 0,
    recovered: 0,
    lost: 0,
    unknown: 0,
    baseline: sideCounts(),
    candidate: sideCounts(),
  };
  for (const row of rows) {
    counts[row.change]++;
    if (row.change !== "unknown") counts.comparable++;
    for (const side of sides) {
      const reading = row[side],
        tally = counts[side];
      tally[reading.status]++;
      tally.causes[reading.reason]++;
      if (reading.status !== "unknown") tally.known++;
      if (reading.unconfirmedStop) tally.unconfirmedStop++;
      if (reading.reused) tally.reused++;
    }
  }
  return counts;
}
