import { observationSchema, readObservations } from "./load-observations";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import {
  batchMetrics, defaultLoadPlan, emissions, failedLoad, failures, localLoadSchema, services, validPlan,
  type LoadBatch, type LoadOutcome, type LoadPlan, type LoadRow, type LocalLoad,
} from "./local-load";

export const maxLoadBytes = 512 * 1024;
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid load report");
}
type Bag = Record<string, unknown>;
function record(v: unknown, allowed: string): Bag {
  ensure(v && typeof v === "object" && !Array.isArray(v));
  const keys = allowed.split(" ");
  ensure(Object.keys(v).every(k => keys.includes(k)));
  return v as Bag;
}
function numeric(v: unknown, max = 3600000): number {
  ensure(typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max);
  return v;
}
function optional(v: unknown, max?: number) {
  return v === null ? null : numeric(v,max);
}
function text(v: unknown, expression: RegExp): string {
  ensure(typeof v === "string" && expression.test(v));
  return v;
}
function list(v: unknown, max: number): unknown[] {
  ensure(Array.isArray(v) && v.length <= max);
  return v;
}
function sameShape(v: unknown, expected: unknown): boolean {
  if (expected === null || typeof expected !== "object") return v === expected;
  return !!v && typeof v === "object" && !Array.isArray(v) &&
    Object.keys(v).length === Object.keys(expected).length &&
    Object.entries(expected).every(([k,x]) => Object.hasOwn(v,k) && sameShape((v as Bag)[k],x));
}
function row(v: unknown, expectedIndex: number, legacy: boolean): LoadRow {
  const r = record(v, "index ms firstMs tokens " + (legacy ? "finish ok correct" : "startMs visibleMs outcome"));
  ensure(r.index === expectedIndex);
  const ms = numeric(r.ms), firstMs = optional(r.firstMs), tokens = optional(r.tokens,1000000);
  const startMs = legacy ? null : numeric(r.startMs);
  const visibleMs = legacy ? null : optional(r.visibleMs);
  let outcome: LoadOutcome;
  if (legacy) {
    ensure(typeof r.ok === "boolean" && typeof r.correct === "boolean" && (!r.correct || r.ok));
    if (r.finish !== undefined) text(r.finish,/^[a-z_]{1,32}$/);
    outcome = !r.ok ? "transport" : r.correct ? "correct" : "unknown";
  } else {
    ensure([...emissions, ...failures].some(value => value === r.outcome) && r.outcome !== "unknown");
    outcome = r.outcome as LoadOutcome;
    ensure((firstMs === null || firstMs <= ms) && (visibleMs === null || (firstMs !== null && firstMs <= visibleMs && visibleMs <= ms)));
    if (failures.some(f => f === outcome)) ensure(firstMs === null && visibleMs === null && tokens === null);
  }
  return { index: expectedIndex, startMs, ms, firstMs, visibleMs, tokens, outcome };
}
function rowsInOrder(rows: LoadRow[], width: number, wallMs: number) {
  let previous = 0;
  let waveEnd = 0;
  let barrier = 0;
  rows.forEach((r,i) => {
    const start = r.startMs!;
    if (i % width === 0) {
      barrier = waveEnd;
      if (i > 0) ensure(!rows.slice(i-width,i).some(failedLoad));
    }
    ensure(start >= previous && start >= barrier && start+r.ms <= wallMs);
    previous = start;
    waveEnd = Math.max(waveEnd, start+r.ms);
  });
}

// No unknown fields, raw error messages or duplicate JSON keys. Do not trust
// producer-provided counts, histograms or throughput.
// Time and score semantics are identical across v2 and v3. All new fields
// must pass validation even when only the timing projection is requested.
export function parseLocalLoad(source: string): LocalLoad {
  return parseLoadFile(source).report;
}

export function parseBoundedJson(source:string, maxBytes:number) {
  ensure(new TextEncoder().encode(source).length <= maxBytes);
  const raw = source.replace(/^\uFEFF/, "");
  const value: unknown = JSON.parse(raw);
  let members = 0;
  const visit = (x: unknown, depth: number) => {
    ensure(depth <= 10);
    if (!x || typeof x !== "object") return;
    if (!Array.isArray(x)) members += Object.keys(x).length;
    for (const child of Object.values(x)) visit(child,depth+1);
  };
  visit(value,0);
  ensure(members === countJsonMembers(raw,true));
  return value;
}

export function parseLoadFile(source:string) {
  const value = parseBoundedJson(source,maxLoadBytes);
  const keys = "schema service protocol node platform arch measuredAt warmup batches quantization loadedContext ";
  const legacy = (value as Bag)?.schema === "studio.local-load.v1";
  const current = (value as Bag)?.schema === observationSchema;
  const data = record(value, keys + (legacy ? "requestedContext" : "memoryGiB modelKey artifact plan status") + (current ? " diagnostics" : ""));
  ensure(legacy ? data.requestedContext === 2048 : current || data.schema === localLoadSchema);
  const service = services.find(s => s === data.service);
  ensure(service);
  const protocol = service === "vllm" ? "compatible" : service;
  ensure(data.protocol === protocol);
  const measuredAt = text(data.measuredAt,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  ensure(new Date(measuredAt).toISOString() === measuredAt);
  const plan = legacy ? {...defaultLoadPlan} : record(data.plan, Object.keys(defaultLoadPlan).join(" ")) as LoadPlan;
  ensure(validPlan(plan));
  const warmup = (legacy ? [data.warmup] : list(data.warmup, plan.warmups)).map((r,i) => row(r,-i-1,legacy));
  ensure(!warmup.slice(0,-1).some(failedLoad));
  if (legacy) ensure(!warmup.some(failedLoad));
  else rowsInOrder(warmup,1,3600000);
  const batches: LoadBatch[] = [];
  for (const item of list(data.batches,plan.widths.length)) {
    const b = record(item, "width wallMs rows " + (legacy ? "planned completed correct" : "metrics"));
    const width = plan.widths[batches.length];
    ensure(b.width === width && warmup.length === plan.warmups && !warmup.some(failedLoad));
    const last = batches.at(-1);
    ensure(!last || (last.rows.length === plan.rounds*4 && !last.rows.some(failedLoad)));
    const rows = list(b.rows,plan.rounds*4).map((r,i) => row(r,i,legacy));
    const wallMs = numeric(b.wallMs);
    ensure(rows.length > 0 && rows.length % width === 0 || rows.length === plan.rounds*4);
    if (!legacy) rowsInOrder(rows,width,wallMs);
    const batch = { width, wallMs, rows };
    const actual = batchMetrics(batch,plan);
    if (legacy) {
      ensure(b.planned === 4 && b.completed === actual.completed && b.correct === actual.correct);
      const first = rows.findIndex(failedLoad);
      ensure(first < 0 || Math.floor(first/width) === Math.floor((rows.length-1)/width));
    } else ensure(sameShape(b.metrics,actual));
    batches.push(batch);
  }
  const all = [...warmup,...batches.flatMap(b => b.rows)];
  const complete = all.length === plan.warmups + plan.widths.length * plan.rounds * 4 && !all.some(failedLoad);
  const status = legacy ? complete ? "complete" : "failed" : data.status;
  ensure(status === "complete" || status === "failed" || status === "cancelled" || status === "budget");
  ensure(complete === (status === "complete"));
  if (status === "failed") ensure(all.some(failedLoad));
  if (all.some(r => r.outcome === "cancelled")) ensure(status === "cancelled");
  if (all.some(r => r.outcome === "budget")) ensure(status === "budget" || status === "cancelled");
  const memoryGiB = legacy ? null : numeric(data.memoryGiB,1000000);
  const loadedContext = optional(legacy ? data.loadedContext ?? null : data.loadedContext,1000000000);
  ensure(memoryGiB !== 0 && loadedContext !== 0);
  const hex = /^[a-f0-9]{64}$/;
  const report: LocalLoad = {
    schema: legacy ? "studio.local-load.v1" : localLoadSchema, service, protocol, measuredAt,
    node: text(data.node,/^v\d{1,3}\.\d{1,3}\.\d{1,4}$/),
    platform: text(data.platform,/^(?:darwin|win32|linux|aix|freebsd|openbsd|sunos|android|netbsd)$/),
    arch: text(data.arch,/^[a-z0-9_]{2,16}$/), memoryGiB,
    modelKey: legacy ? null : text(data.modelKey,hex),
    artifact: legacy || data.artifact === null ? null : text(data.artifact,hex),
    quantization: (legacy && data.quantization === undefined) || data.quantization === null
      ? null : text(data.quantization,/^[a-zA-Z0-9_.-]{1,24}$/),
    loadedContext, plan, status, warmup, batches,
  };
  return {report, diagnostics:current ? readObservations(data.diagnostics,report) : null};
}
