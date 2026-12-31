import { checkSize, readObject, ServiceFault, serviceRows, type ServiceObject } from "./portable-service-parser";
import { failureBreakdown } from "./vllm-outcomes";

export type VllmFormat = "vllm" | "vllm-ms";
export type ServiceRound = "unknown" | "regular" | "profile";
export const serviceMetrics = ["clientQueue", "serverQueue", "clientFirst", "serverFirst", "latency"] as const;
export type ServiceMetric = (typeof serviceMetrics)[number];
const fields: Record<ServiceMetric, [string, string]> = {
  clientQueue: ["queue_times", "mean_client_queue_time_ms"],
  serverQueue: ["server_queue_times", "mean_server_queue_time_ms"],
  clientFirst: ["ttfts", "mean_ttft_ms"],
  serverFirst: ["server_ttfts", "mean_server_ttft_ms"],
  latency: ["latencies", "mean_e2el_ms"],
};
type Reading = number | null;
export type ServiceSample = {
  index: number;
  startOffset: Reading;
  failed: boolean | null;
} & Record<ServiceMetric, Reading>;
export type VllmView = {
  round: ServiceRound;
  format: VllmFormat;
  samples: ServiceSample[];
  detailed: ServiceMetric[];
  excluded: string[];
  metrics: {
    key: ServiceMetric;
    reported: Reading;
    observed: Reading;
    n: number;
  }[];
};

function duration(value: unknown, scale = 1): Reading {
  if (typeof value !== "number" || value < 0 || !Number.isFinite(value) || value * scale > Number.MAX_SAFE_INTEGER)
    return null;
  return value * scale;
}
function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function countConflict(
  { completed, failed: declared, errors, failed_by_status, num_prompts }: ServiceObject,
  total: number,
) {
  if ((completed !== undefined && !integer(completed)) || (declared !== undefined && !integer(declared)))
    throw new ServiceFault("format");
  if (num_prompts !== undefined && (!integer(num_prompts) || !num_prompts || total > num_prompts))
    return "num_prompts";
  const breakdown = failureBreakdown(failed_by_status);
  if (
    failed_by_status !== undefined &&
    (!breakdown ||
      (declared !== undefined && declared !== breakdown.total) ||
      (!breakdown.total && declared !== 0 && (completed === undefined || completed !== num_prompts)))
  )
    return "failed_by_status";
  const failed = declared ?? breakdown?.total;
  if (integer(num_prompts) && (completed ?? 0) + (failed ?? 0) > num_prompts) return "num_prompts";
  if (!total || (completed === undefined && failed === undefined)) return;
  const successes = completed ?? total - (failed ?? 0);
  const failures = failed ?? total - successes;
  if (successes < 0 || failures < 0 || successes + failures !== total) return "completed + failed";
  if (!Array.isArray(errors) || errors.length !== total) return;
  // Unknown slots can account for missing outcomes, but cannot undo a
  // contradiction. Never guess which indexed timings belong to failures.
  let ok = 0,
    bad = 0;
  for (const error of errors) {
    if (typeof error !== "string") continue;
    if (error.length) bad++;
    else ok++;
  }
  if (bad > failures || ok > successes) return "errors / completed + failed";
}

function roundOf(data: ServiceObject, requested: ServiceRound): ServiceRound {
  let round = requested;
  for (const key of ["profile", "profiling", "profile_enabled"]) {
    if (!Object.hasOwn(data, key)) continue;
    const flag = data[key];
    const seen =
      flag === true || flag === "true" ? "profile" : flag === false || flag === "false" ? "regular" : null;
    if (!seen || (round !== "unknown" && round !== seen)) throw new ServiceFault("profile");
    round = seen;
  }
  return round;
}

// vllm/benchmarks/serve.py saves --save-detailed arrays in output order.
// endpoint_request_func.py converts the server usage metrics from ms to s.
// Summaries retain their _ms units. A label is never inferred from magnitude.
export function readVllm(raw: string, format: VllmFormat, requested: ServiceRound = "unknown"): VllmView {
  checkSize(raw);
  const data = readObject(raw.replace(/^\uFEFF/, ""));
  if (
    format === "vllm-ms"
      ? data.format !== "fls.vllm.v1" || data.unit !== "ms"
      : data.format !== undefined || (data.unit !== undefined && data.unit !== "s")
  )
    throw new ServiceFault("unit");
  const scale = format === "vllm" ? 1000 : 1;
  const round = roundOf(data, requested);
  const details = [
    "ttfts",
    "latencies",
    "queue_times",
    "errors",
    "input_lens",
    "start_times",
    "server_queue_times",
    "server_ttfts",
  ];
  for (const key of details) {
    const values = data[key];
    if (values === undefined) continue;
    if (!Array.isArray(values)) throw new ServiceFault("format");
    if (values.length > serviceRows) throw new ServiceFault("length");
  }
  const main = details.map((key) => data[key]).find((a): a is unknown[] => Array.isArray(a) && a.length > 0);
  const total = main?.length ?? 0;
  const mismatchedCount = countConflict(data, total);
  const excluded = details.filter((key) => Array.isArray(data[key]) && data[key].length !== total);
  if (mismatchedCount) excluded.push(mismatchedCount);
  // A shortened column may be compacted in the middle. Even the first
  // non-null item is not safe to associate with an index in another column.
  function column(key: string): unknown[] {
    const values = data[key];
    return !mismatchedCount && Array.isArray(values) && values.length === total ? values : [];
  }
  const errors = column("errors");
  const detailed = serviceMetrics.filter((key) => column(fields[key][0]).length > 0);
  const starts = column("start_times").map((v) => duration(v, scale));
  const origin = starts.reduce<Reading>(
    (min, value) => (value === null ? min : Math.min(min ?? value, value)),
    null,
  );
  const samples: ServiceSample[] = [];
  for (let index = 0; index < total && detailed.length > 0; index++) {
    const start = starts[index];
    const error = errors[index];
    const row: ServiceSample = {
      index,
      startOffset: start != null && origin !== null ? start - origin : null,
      failed:
        typeof error === "string"
          ? error.length > 0
          : data.errors === undefined && (data.completed === total || data.failed === 0)
            ? false
            : null,
      clientQueue: null,
      serverQueue: null,
      clientFirst: null,
      serverFirst: null,
      latency: null,
    };
    for (const key of detailed) {
      const value = duration(column(fields[key][0])[index], scale);
      // With no semaphore vLLM leaves client_queue_time at its default 0.
      // A zero TTFT can likewise be a non-streaming endpoint's placeholder.
      if (key === "clientQueue" && data.max_concurrency === null) continue;
      if (value === 0 && (key === "clientFirst" || key === "serverFirst")) continue;
      row[key] = value;
    }
    samples.push(row);
  }
  const metrics: VllmView["metrics"] = [];
  const needsOutcome =
    data.errors !== undefined ||
    (integer(data.failed) && data.failed > 0) ||
    (failureBreakdown(data.failed_by_status)?.total ?? 0) > 0 ||
    (integer(data.completed) && data.completed < total);
  for (const key of serviceMetrics) {
    const [array, summary] = fields[key];
    const reported = duration(data[summary]);
    if (data[array] === undefined && reported === null) continue;
    let n = 0,
      mean = 0;
    for (const sample of samples) {
      const value = sample[key];
      if (value === null || sample.failed || (sample.failed === null && needsOutcome)) continue;
      mean += (value - mean) / ++n;
    }
    metrics.push({ key, reported, observed: n ? mean : null, n });
  }
  if (!metrics.some((m) => m.reported !== null || (Array.isArray(data[fields[m.key][0]]) && total > 0)))
    throw new ServiceFault("format");
  return { round, format, samples, detailed, excluded, metrics };
}
