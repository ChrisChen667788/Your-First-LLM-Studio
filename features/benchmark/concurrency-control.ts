import { elapsed, type DeviceRow } from "./device-breakdown";
import { cacheClass } from "./device-cache";
import type { Receipt, Stage } from "./device-receipt";
import { publicTasks } from "./device-tasks";

type Reason = "missing" | "serial" | "scheduled" | "incomplete" | "clock" | "underfilled" | "identity" | "unmatched";
export function comparisonLanes(report: Receipt) {
  return report.stages.flatMap((stage, index) =>
    stage.level > 1 || stage.mode === "rate" ? [{ stage, index }] : [],
  );
}
function tokens(n: number | null): n is number {
  return n != null && Number.isSafeInteger(n) && n > 0;
}

// A controller request is in flight on [dispatch, end). At a shared
// timestamp, retire completions before admitting any new requests.
export function observedLoad(rows: DeviceRow[]) {
  const events: { time: number; row: DeviceRow; start: boolean }[] = [];
  for (const row of rows) {
    if (row.dispatchedMs == null) continue;
    if (row.endedMs == null || !(row.dispatchedMs < row.endedMs)) return null;
    events.push({ row, time: row.dispatchedMs, start: true }, { row, time: row.endedMs, start: false });
  }
  events.sort((a, b) => a.time - b.time || Number(a.start) - Number(b.start));
  let peak = 0,
    peakTokens: number | null = 0;
  const active = new Set<DeviceRow>();
  const concurrent = new Set<number>();
  for (const { row, start } of events) {
    if (!start) {
      active.delete(row);
      continue;
    }
    active.add(row);
    peak = Math.max(peak, active.size);
    let total = 0;
    for (const current of active) {
      if (active.size > 1) concurrent.add(current.index);
      if (!tokens(current.promptTokens)) peakTokens = null;
      else total += current.promptTokens;
    }
    if (!Number.isSafeInteger(total)) peakTokens = null;
    if (peakTokens !== null) peakTokens = Math.max(total, peakTokens);
  }
  return { peak, peakTokens: peak ? peakTokens : null, concurrent };
}
function complete(s: Stage, rows: DeviceRow[]) {
  return (
    !s.incomplete &&
    s.planned === s.succeeded &&
    rows.length === s.planned &&
    rows.every(
      (r, i) =>
        r.index === i && r.status === "success" && r.plannedMs != null && r.dispatchedMs != null && r.endedMs != null,
    )
  );
}
type Pair = {
  index: number;
  tokens: number;
  deltaMs: number;
  serialPass: boolean;
  loadedPass: boolean;
  cache: "unknown" | "different" | "equal";
};
export function concurrencyControl(r: Receipt, logs: DeviceRow[][] | undefined, index: number, strict = false) {
  const target = r.stages[index];
  const baseIndex = target
    ? r.stages.findIndex((s) => s.mode === "closed" && s.level === 1 && s.window === target.window)
    : -1;
  const baseline = r.stages[baseIndex];
  const a = logs?.[baseIndex],
    b = logs?.[index];
  const serial = a ? observedLoad(a) : null;
  const load = b ? observedLoad(b) : null;
  const info = {
    baseline: baseline ?? null,
    target: target ?? null,
    serial,
    load,
    afterResident: r.residency?.after.status === "resident" && r.residency.after.identity === "digest",
    strict,
  };
  const excluded = { noOverlap: 0, unknownLength: 0, unequalLength: 0, unknownCache: 0, differentCache: 0 };
  const rows: Pair[] = [];
  function result(reason: Reason | null) {
    const delta = rows.map((row) => row.deltaMs).sort((x, y) => x - y);
    return {
      ...info,
      reason,
      excluded,
      rows,
      median: delta.length ? delta[Math.ceil(delta.length / 2) - 1] : null,
      lost: rows.filter((row) => row.serialPass && !row.loadedPass).length,
      gained: rows.filter((row) => !row.serialPass && row.loadedPass).length,
      serialPass: rows.filter((row) => row.serialPass).length,
      loadedPass: rows.filter((row) => row.loadedPass).length,
      unknown: rows.filter((row) => row.cache === "unknown").length,
      different: rows.filter((row) => row.cache === "different").length,
    };
  }
  if (!target || target.level < 2 || !baseline) return result("serial");
  if (target.mode !== "closed") return result("scheduled");
  if (!a || !b) return result("missing");
  if (r.artifact?.status === "changed" || r.stopped === "artifact-mismatch") return result("identity");
  if (!complete(baseline, a) || !complete(target, b) || r.warmup.status !== "success") return result("incomplete");
  if (target.maxInFlight < 2) return result("underfilled");
  if (!load || !serial || serial.peak !== 1 || baseline.maxInFlight !== 1 || load.peak !== target.maxInFlight)
    return result("clock");
  // The two windows must repeat the same public exercises in the same
  // order. Never pair the warmup, or two different prompts of equal size.
  const prompts = publicTasks(r.recipe).slice(1);
  if (a.length !== prompts.length || b.length !== prompts.length) return result("incomplete");
  const encoder = new TextEncoder();
  for (let i = 0; i < a.length; i++) {
    const left = a[i],
      right = b[i];
    if (!load.concurrent.has(i)) {
      excluded.noOverlap++;
      continue;
    }
    if (!tokens(left.promptTokens) || !tokens(right.promptTokens)) {
      excluded.unknownLength++;
      continue;
    }
    const { prompt } = prompts[i];
    if (
      left.promptTokens !== right.promptTokens ||
      [left, right].some(
        (row) =>
          (row.inputBytes != null && row.inputBytes !== encoder.encode(prompt).byteLength) ||
          (row.inputChars != null && row.inputChars !== Array.from(prompt).length),
      )
    ) {
      excluded.unequalLength++;
      continue;
    }
    const cache = [left, right].some((row) => cacheClass(row) === "unknown")
      ? "unknown"
      : left.cachedTokens === right.cachedTokens
        ? "equal"
        : "different";
    if (strict && cache !== "equal") {
      excluded[cache === "unknown" ? "unknownCache" : "differentCache"]++;
      continue;
    }
    rows.push({
      index: i,
      tokens: left.promptTokens,
      deltaMs: Math.round((elapsed(right)! - elapsed(left)!) * 1000) / 1000,
      serialPass: left.correct && left.timely,
      loadedPass: right.correct && right.timely,
      cache,
    });
  }
  return result(rows.length ? null : "unmatched");
}
export type ConcurrencyCheck = ReturnType<typeof concurrencyControl>;

// No run IDs, timings, token counts, item positions or task text.
export function shareConcurrency(check: ConcurrencyCheck) {
  return {
    schema: "local-llm-lab.concurrency-counts.v1",
    status: check.reason ?? "paired",
    equalCacheOnly: check.strict,
    compared: check.rows.length,
    excluded: { ...check.excluded },
    cacheUnknown: check.unknown,
    cacheDifferent: check.different,
    lost: check.lost,
    gained: check.gained,
    serialPass: check.serialPass,
    loadedPass: check.loadedPass,
  };
}
