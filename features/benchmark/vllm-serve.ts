import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { failureBreakdown } from "./vllm-outcomes";

// vllm/benchmarks/serve.py writes latency arrays in seconds and summary distributions in ms.
// Only numeric evidence crosses into React. Private labels are never displayed or exported.
export const serveLimit = 8 * 1024 * 1024;
export const clocks = ["e2el", "client_queue_time", "e2el_including_client_queue", "ttft", "tpot", "itl"] as const;
export type Clock = (typeof clocks)[number];
export type Distribution = { mean: number | null; p50: number | null; p95: number | null; p99: number | null };
export type ServeTiming = {
  request: number;
  ok: boolean;
  service: number | null;
  queue: number | null;
  first: number | null;
  decode: number | null;
  input: number | null;
  output: number | null;
};
type Datum = Record<string, unknown>;
const signatures = new WeakMap<ServeRun, { backend: string; tokenizer: string | null; model: string | null }>();
export type ServeRun = {
  requested: number;
  completed: number;
  failed: number | null;
  failuresByStatus: { code: number | null; count: number }[] | null;
  failuresDerived: boolean;
  seconds: number;
  input: number;
  output: number;
  rate: "inf" | number | null;
  burst: number | null;
  cap: number | null;
  knownCap: boolean;
  ramp: boolean;
  peak: number | null;
  peakTokens: number | null;
  successOverlap: number | null;
  goodRps: number | null;
  requestRps: number;
  outTps: number;
  totalTps: number;
  rows: ServeTiming[] | null;
  summary: Record<Clock, Distribution>;
};

export function serveIdentity(a: ServeRun, b: ServeRun) {
  const left = signatures.get(a);
  const right = signatures.get(b);
  return {
    backend: !!left && left.backend === right?.backend,
    tokenizer: !!left?.tokenizer && left.tokenizer === right?.tokenizer,
    model: !left?.model || !right?.model ? null : left.model === right.model,
  };
}

type Reason = "status" | "format" | "size" | "counts" | "rate" | "latency" | "rows" | "lines";
export class ServeError extends Error {
  constructor(readonly reason: Reason) {
    super(reason);
  }
}
function insist(valid: unknown, reason: Reason): asserts valid {
  if (!valid) throw new ServeError(reason);
}
function value(n: unknown, max = 1e12) {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max;
}
function count(n: unknown, max = 1e12): n is number {
  return value(n, max) && Number.isSafeInteger(n);
}
function positive(n: unknown, max = 1e9): n is number {
  return typeof n === "number" && value(n, max) && n > 0;
}
function numberOrNull(n: unknown, reason: Reason): number | null {
  insist(n == null || (typeof n === "number" && value(n)), reason);
  return n ?? null;
}
function label(s: unknown) {
  return typeof s === "string" && s.trim() && s.length <= 1024 ? s : null;
}
function close(x: number, y: number) {
  return Math.abs(x - y) <= 1e-6 * Math.max(1, x, y);
}

function readDistribution(d: Datum, key: Clock, completed: number): Distribution {
  const read = (p: string) => numberOrNull(d[p + "_" + key + "_ms"], "latency");
  const median = read("median");
  const p50 = read("p50") ?? median;
  const p95 = read("p95");
  const p99 = read("p99");
  const mean = read("mean");
  insist(median == null || p50 === null || close(median, p50), "latency");
  const ordered = [p50, p95, p99].filter((n): n is number => n !== null);
  insist(
    ordered.every((n, i) => !i || n >= ordered[i - 1]),
    "latency",
  );
  // A missing distribution may be written as zeros. A zero queue is a valid measurement.
  const visible = (n: number | null) => (completed && (key === "client_queue_time" || n !== 0) ? n : null);
  return { mean: visible(mean), p50: visible(p50), p95: visible(p95), p99: visible(p99) };
}

function readTimings(d: Datum, completed: number, failed: number | null, sumIn: number, sumOut: number) {
  const latency = d.latencies;
  if (latency == null) return null; // Older results only include TTFT and ITL. Do not synthesize E2EL.
  insist(Array.isArray(latency) && latency.length <= 50000 && latency.length >= completed, "rows");
  const n = latency.length;
  insist(failed === null || n === completed + failed, "rows");
  function array(key: string) {
    const values = d[key];
    if (values == null) return null;
    insist(Array.isArray(values) && values.length === n, "rows");
    return values as unknown[];
  }
  const waits = array("queue_times");
  const firsts = array("ttfts");
  const ins = array("input_lens");
  const outs = array("output_lens");
  const errors = array("errors");
  // Some summary versions retain timings but omit the status vector. Do not guess failed rows.
  if (!errors && n !== completed) return null;
  let passed = 0,
    input = 0,
    output = 0;
  const rows = latency.map((time, i): ServeTiming => {
    insist(!errors || typeof errors[i] === "string", "rows");
    const ok = !errors?.[i];
    const prompt = ins?.[i] ?? null;
    const generated = outs?.[i] ?? null;
    insist(!ins || count(prompt, 1e8), "rows");
    insist(!outs || count(generated, 1e8), "rows");
    const queue = waits?.[i];
    const ttft = firsts?.[i];
    insist(queue == null || value(queue, 1e7), "rows");
    insist(ttft == null || value(ttft, 1e7), "rows");
    insist(time == null || value(time, 1e7), "rows");
    if (ok) {
      insist(
        positive(time, 1e7) && time <= Number(d.duration) + 1e-6 && (ttft == null || Number(ttft) <= time),
        "rows",
      );
      input += Number(prompt);
      output += Number(generated);
      passed++;
    }
    const service = ok ? Number(time) * 1000 : null;
    const first = ok && positive(ttft) ? ttft * 1000 : null;
    return {
      request: i + 1,
      ok,
      service,
      first,
      queue: queue == null ? null : Number(queue) * 1000,
      input: ins ? Number(prompt) : null,
      output: outs && ok ? Number(generated) : null,
      decode:
        first !== null && service !== null && Number(generated) > 1
          ? (service - first) / (Number(generated) - 1)
          : null,
    };
  });
  // For full all-positive TTFT vectors check the reported mean as well. A zero is
  // ambiguous with non-streaming backends, so never fill it from an average.
  const measured = rows.filter((row) => row.ok && row.first !== null);
  if (completed && measured.length === completed && d.mean_ttft_ms != null) {
    insist(close(measured.reduce((sum, row) => sum + row.first!, 0) / completed, Number(d.mean_ttft_ms)), "rows");
  }
  if (completed && d.mean_e2el_ms != null) {
    insist(
      close(rows.reduce((sum, row) => sum + (row.service ?? 0), 0) / completed, Number(d.mean_e2el_ms)),
      "rows",
    );
  }
  insist(passed === completed && (!ins || input === sumIn) && (!outs || output === sumOut), "rows");
  return rows;
}

// The upstream map covers measured failures only. Codes describe aggregate
// observations, never particular request rows or an inferred root cause.
function statusCounts(d: Datum, raw: string, limit: number, completed: number) {
  if (!Object.hasOwn(d, "failed_by_status")) return null;
  const map = d.failed_by_status;
  insist(map && typeof map === "object" && !Array.isArray(map), "status");
  // JSON.parse discards duplicate keys, including escaped digits. Reject the
  // whole observation if the on-disk member count differs from the parsed one.
  let members = 0;
  const pending: unknown[] = [d];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== "object") continue;
    if (!Array.isArray(value)) members += Object.keys(value).length;
    for (const child of Object.values(value)) if (child && typeof child === "object") pending.push(child);
  }
  insist(members === countJsonMembers(raw,true), "status");
  const breakdown = failureBreakdown(map);
  insist(breakdown, "status");
  const { counts, total } = breakdown;
  insist(total <= limit && (d.failed == null || total === d.failed), "status");
  // The upstream producer omits the map on success. Empty maps may be
  // emitted by wrappers but cannot establish the outcome of missing requests.
  insist(total > 0 || d.failed === 0 || limit === 0, "status");
  if (d.errors != null) {
    insist(Array.isArray(d.errors) && d.errors.length === completed + total, "status");
    insist(d.errors.every(v => typeof v === "string") && d.errors.filter(Boolean).length === total,"status");
  }
  return { counts, total };
}

// Count half-open successful request intervals, not requests touching the same
// one-second bucket. No absolute clock values are kept in the view model.
function successOverlap(d: Datum, rows: ServeTiming[] | null) {
  if (!rows || d.start_times == null) return null;
  const starts = d.start_times;
  insist(Array.isArray(starts) && starts.length === rows.length, "rows");
  const events: [number,number][] = [];
  let unavailable = false;
  for (const row of rows) {
    if (!row.ok) continue;
    const start = starts[row.request - 1];
    if (start == null || start === 0) { unavailable = true; continue; }
    insist(positive(start,1e12), "rows");
    const end = start + row.service! / 1000;
    if (end <= start) unavailable = true;
    events.push([start,1],[end,-1]);
  }
  if (!events.length || unavailable) return null;
  events.sort(([a,x],[b,y]) => a-b || x-y);
  let peak = 0, current = 0;
  for (const [,change] of events) peak = Math.max(peak, current += change);
  return peak;
}

function readRun(raw: string, decoded: unknown): ServeRun {
  insist(decoded && typeof decoded === "object" && !Array.isArray(decoded), "format");
  const d = decoded as Datum;
  insist(!Object.hasOwn(d, "schema") && Object.keys(d).length === countJsonMembers(raw), "format");
  const backend = label(d.backend ?? d.endpoint_type);
  insist(
    backend && (d.endpoint_type == null || backend === d.endpoint_type) && d.total_input_sequences == null,
    "format",
  );
  const {
    num_prompts: requested,
    completed,
    duration: seconds,
    total_input_tokens: input,
    total_output_tokens: output,
  } = d;
  const reportedFailed = d.failed ?? null;
  insist(
    count(requested, 1e8) && requested > 0 && count(completed, requested) && count(input) && count(output),
    "counts",
  );
  insist(
    (completed > 0 || (input === 0 && output === 0)) && (reportedFailed === null || count(reportedFailed, requested - completed)),
    "counts",
  );
  const breakdown = statusCounts(d,raw,requested-completed,completed);
  const failed = reportedFailed ?? breakdown?.total ?? null;
  // Some older reports have no end-to-end timings but still include a
  // complete error vector. Validate it before readTimings can return early.
  if (d.errors != null) {
    const errors = d.errors;
    insist(Array.isArray(errors) && errors.length <= requested && errors.length <= 50000, "rows");
    insist(errors.every((entry) => typeof entry === "string"), "rows");
    insist(errors.filter((entry) => entry === "").length === completed, "rows");
    insist(failed === null || errors.length === completed + failed, "rows");
  }
  if (Array.isArray(d.latencies)) insist(d.latencies.length <= requested, "rows");
  insist(positive(seconds) && seconds >= 1e-6, "rate");
  const rate = d.request_rate ?? null,
    burst = d.burstiness ?? null,
    cap = d.max_concurrency ?? null;
  const peak = d.max_concurrent_requests ?? null;
  const peakTokens = numberOrNull(d.max_output_tokens_per_s, "rate");
  insist(rate === null || rate === "inf" || positive(rate), "rate");
  insist(burst === null || positive(burst), "rate");
  insist(cap === null || (count(cap, 1e8) && cap > 0), "rate");
  insist(peak === null || count(peak, completed), "rate");
  insist(completed > 0 || !peakTokens, "rate");
  const check = (field: string, total: number) => {
    const computed = total / seconds;
    const reported = numberOrNull(d[field], "rate");
    insist(reported == null || close(reported, computed), "rate");
    return computed;
  };
  const requestRps = check("request_throughput", completed);
  const goodRps = numberOrNull(d.request_goodput, "rate");
  if (goodRps !== null) {
    const met = goodRps * seconds;
    insist(met <= completed + 1e-5 && Math.abs(Math.round(met) - met) <= 1e-5, "rate");
  }
  const rows = readTimings(d, completed, failed, input, output);
  insist(!rows || rows.length <= requested, "rows");
  const run = {
    requested,
    completed,
    failed,
    failuresByStatus: breakdown?.counts ?? null,
    failuresDerived: reportedFailed === null && !!breakdown,
    input,
    output,
    seconds,
    rate,
    burst,
    cap,
    peak: peak || null,
    peakTokens: peakTokens || null,
    successOverlap: successOverlap(d,rows),
    requestRps,
    goodRps,
    outTps: check("output_throughput", output),
    totalTps: check("total_token_throughput", output + input),
    knownCap: Object.hasOwn(d, "max_concurrency"),
    ramp: d.ramp_up_strategy != null || d.rps_change_events != null,
    rows,
    summary: Object.fromEntries(clocks.map((key) => [key, readDistribution(d, key, completed)])) as Record<
      Clock,
      Distribution
    >,
  } satisfies ServeRun;
  signatures.set(run, { backend, model: label(d.model_id), tokenizer: label(d.tokenizer_id) });
  return run;
}

export function parseServe(text: string) {
  insist(text.length <= serveLimit && new TextEncoder().encode(text).length <= serveLimit, "size");
  const raw = text.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const lines = raw.split(/\r?\n/);
    insist(lines.length > 1 && lines.length <= 12, lines.length > 12 ? "lines" : "format");
    return lines.map((line) => {
      let row: unknown;
      try {
        row = JSON.parse(line);
      } catch {
        throw new ServeError("format");
      }
      return readRun(line, row);
    });
  }
  return [readRun(raw, parsed)];
}
export async function readServeFile(file: Pick<File, "size" | "text">) {
  insist(file.size > 0 && file.size <= serveLimit, "size");
  return parseServe(await file.text());
}
