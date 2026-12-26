import type { Stage, stageFailures } from "./device-receipt";

export type DeviceRow = {
  index: number;
  status: keyof typeof stageFailures | "success" | "queue-full" | "cancelled" | "unsent";
  httpStatus?: number;
  correct: boolean;
  timely: boolean;
  plannedMs: number | null;
  dispatchedMs: number | null;
  firstDeltaMs: number | null;
  firstVisibleMs: number | null;
  endedMs: number | null;
  promptTokens: number | null;
  inputChars?: number;
  inputBytes?: number;
  cachedTokens?: number | null;
  answer?: string;
  answerClipped?: boolean;
  elapsedMs?: number | null;
  queueMs?: number | null;
  serviceMs?: number | null;
  source?: "observed" | "upstream" | "replay" | "non-stream";
  waiting?: boolean;
  serverCancellation?: string | null;
};

function ms(end: number | null, start: number | null) {
  return end === null || start === null ? null : Math.round((end - start) * 1000) / 1000;
}

function distribution(measures: (number | null)[]) {
  const values = measures.filter((v): v is number => v !== null).sort((a, b) => a - b);
  const count = values.length;
  const rank = (fraction: number, minimum: number) =>
    count >= minimum ? values[Math.ceil(count * fraction) - 1] : null;
  return { count, p50: rank(.5, 1), p95: rank(.95, 20), p99: rank(.99, 100) };
}

export function elapsed(row: DeviceRow) {
  return ms(row.endedMs, row.plannedMs);
}

// Keep populations separate. Queue in the receipt uses every dispatch. Here
// each component is measured on completed rows, never by subtracting medians.
export function latencyPhases(rows: DeviceRow[]) {
  const completed = rows.filter(r => r.status === "success");
  return {
    dispatch: distribution(completed.map(r => ms(r.dispatchedMs, r.plannedMs))),
    first: distribution(completed.map(r => ms(r.firstVisibleMs, r.dispatchedMs))),
    tail: distribution(completed.map(r => ms(r.endedMs, r.firstVisibleMs))),
    service: distribution(completed.map(r => ms(r.endedMs, r.dispatchedMs))),
    total: distribution(completed.map(elapsed)),
  };
}

export function checkLatency(rows: DeviceRow[], stage: Stage, timing: "auto" | "buffered") {
  const ok = rows.filter(r => r.status === "success");
  const sent = rows.filter(r => r.dispatchedMs !== null);
  const visible = distribution(ok.map(r => ms(r.firstVisibleMs, r.plannedMs)));
  const deltas = distribution(ok.map(r => ms(r.firstDeltaMs, r.plannedMs)));
  const total = distribution(ok.map(elapsed));
  const queue = distribution(sent.map(r => ms(r.dispatchedMs, r.plannedMs)));
  const tokens = ok.flatMap(r => r.promptTokens === null ? [] : [r.promptTokens]);
  for (const r of rows) {
    const dispatched = r.dispatchedMs !== null;
    if ((r.endedMs !== null && r.endedMs > stage.durationMs) ||
        (r.elapsedMs !== undefined && r.elapsedMs !== (dispatched ? elapsed(r) : null)) ||
        (r.queueMs !== undefined && r.queueMs !== ms(r.dispatchedMs, r.plannedMs)) ||
        (r.serviceMs !== undefined && r.serviceMs !== ms(r.endedMs, r.dispatchedMs)) ||
        (r.firstVisibleMs !== null && r.firstDeltaMs === null) ||
        (r.firstDeltaMs !== null && (!dispatched || timing === "buffered" ||
          r.source === "non-stream" || r.source === "replay")) ||
        (stage.sources && r.status === "success" && (!r.source ||
          (r.source === "upstream" || r.source === "observed") !== (r.firstVisibleMs !== null))) ||
        (stage.mode === "rate" && r.plannedMs !== Math.round(r.index * 1000 / stage.rate! * 1000) / 1000)) throw Error();
  }
  if (stage.sources && Object.entries(stage.sources).some(([source, n]) =>
    ok.filter(r => r.source === source).length !== n)) throw Error();
  if (visible.count !== stage.firstVisibleCount || visible.p50 !== stage.firstVisibleP50Ms ||
      total.p50 !== stage.p50Ms || total.p95 !== stage.p95Ms || total.p99 !== stage.p99Ms ||
      stage.queueP50Ms !== queue.p50 ||
      (stage.queued !== undefined && rows.filter(r => r.waiting === true).length !== stage.queued) ||
      (stage.serverCancellationUnknown !== undefined &&
        sent.filter(r => r.serverCancellation === "unknown").length !== stage.serverCancellationUnknown) ||
      (stage.firstDeltaP50Ms !== undefined && deltas.p50 !== stage.firstDeltaP50Ms) ||
      (stage.promptTokensMin !== undefined && stage.promptTokensMin !== (tokens.length ? Math.min(...tokens) : null)) ||
      (stage.promptTokensMax !== undefined && stage.promptTokensMax !== (tokens.length ? Math.max(...tokens) : null))) throw Error();
}

export function misses(s: Stage) {
  return {
    wrong: s.timely - s.correctTimely,
    late: s.correct - s.correctTimely,
    both: s.succeeded - s.timely - s.correct + s.correctTimely,
    failed: s.dispatched - s.succeeded,
    full: s.queueFull,
    unsent: s.unsent - s.queueFull,
  };
}

// Report where the end-to-end deadline had already elapsed, not a causal
// attribution to an engine, GPU, network, or decoding speed.
export function overdue(rows: DeviceRow[], deadline: number) {
  const counts = { dispatch: 0, first: 0, tail: 0, service: 0 };
  for (const r of rows) {
    if (r.status !== "success" || r.timely) continue;
    if (ms(r.dispatchedMs, r.plannedMs)! > deadline) counts.dispatch++;
    else if (r.firstVisibleMs === null) counts.service++;
    else if (ms(r.firstVisibleMs, r.plannedMs)! > deadline) counts.first++;
    else counts.tail++;
  }
  return counts;
}

export type RowFilter = "all" | "missed" | "late" | "wrong" | "unfinished";

export function matchesRow(row: DeviceRow, filter: RowFilter) {
  switch (filter) {
    case "missed": return !(row.correct && row.timely);
    case "late": return row.status === "success" && !row.timely;
    case "wrong": return row.status === "success" && !row.correct;
    case "unfinished": return row.status !== "success";
    default: return true;
  }
}

export function slowest(rows: DeviceRow[]) {
  let result: DeviceRow | undefined;
  for (const row of rows) {
    if (row.status === "success" && (!result || elapsed(row)! > elapsed(result)!)) result = row;
  }
  return result;
}
