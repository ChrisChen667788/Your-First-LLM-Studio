// Small synthetic end-to-end measurements from the Studio client. No provider
// prompts, model names, response text or hardware identifiers belong here.
export const loadSums = [[7,4],[6,8],[9,8],[8,4]] as const;
export const localLoadSchema = "studio.local-load.v2";
export const services = ["ollama", "lm-studio", "vllm"] as const;
export type LoadService = typeof services[number];
export type Workload = "arithmetic" | "json";
export type LoadPlan = {
  widths: number[];
  warmups: number;
  rounds: number;
  deadlineMs: number;
  timeoutMs: number;
  budgetMs: number;
  workload: Workload;
};
export const defaultLoadPlan: LoadPlan = {
  widths: [1, 2], warmups: 1, rounds: 1, deadlineMs: 5000, timeoutMs: 300000, budgetMs: 900000, workload: "arithmetic",
};
export const emissions = ["correct", "value", "format", "empty", "truncated", "filtered", "unknown"] as const;
export const failures = ["timeout", "cancelled", "budget", "identity", "memory", "busy", "transport"] as const;
export type LoadOutcome = typeof emissions[number] | typeof failures[number];
export type LoadRow = {
  index: number;
  startMs: number | null;
  ms: number;
  firstMs: number | null;
  visibleMs: number | null;
  tokens: number | null;
  outcome: LoadOutcome;
};
export type LoadBatch = { width: number; wallMs: number; rows: LoadRow[] };
export type LocalLoad = {
  schema: typeof localLoadSchema | "studio.local-load.v1";
  service: LoadService;
  protocol: "ollama" | "lm-studio" | "compatible";
  measuredAt: string;
  platform: string;
  arch: string;
  memoryGiB: number | null;
  node: string;
  modelKey: string | null;
  artifact: string | null;
  quantization: string | null;
  loadedContext: number | null;
  plan: LoadPlan;
  status: "complete" | "failed" | "cancelled" | "budget";
  warmup: LoadRow[];
  batches: LoadBatch[];
};

export function validPlan(p: LoadPlan) {
  const between = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  return Array.isArray(p.widths) && p.widths.length >= 1 && p.widths.length <= 4 &&
    p.widths.every((value,i) => between(value,1,4) && (i === 0 || value > p.widths[i-1])) &&
    between(p.warmups,0,4) && between(p.rounds,1,32) &&
    p.widths.length * p.rounds * 4 <= 384 &&
    between(p.timeoutMs,100,300000) && between(p.deadlineMs,1,p.timeoutMs) &&
    between(p.budgetMs,1000,1800000) && ["arithmetic","json"].includes(p.workload);
}

export const failedLoad = (r: LoadRow) => failures.some(f => f === r.outcome);

export function latencyDistribution(rows: (number | null)[]) {
  const sorted = rows.filter((v): v is number => v !== null).sort((a,b) => a-b);
  const n = sorted.length;
  const percentile = (p: number) => sorted[Math.ceil(n * p / 100) - 1];
  return { n, p50: n ? percentile(50) : null, p95: n >= 20 ? percentile(95) : null, p99: n >= 100 ? percentile(99) : null };
}

function observedPeak(rows: LoadRow[]) {
  if (!rows.length || rows.some(r => r.startMs === null || !r.ms)) return null;
  const events = rows.flatMap(r => [[r.startMs!, 1], [r.startMs! + r.ms, -1]]);
  // Half-open intervals. Two events on the same clock tick never imply overlap.
  events.sort(([a,x],[b,y]) => a-b || x-y);
  let active = 0, peak = 0;
  for (const [,change] of events) peak = Math.max(peak, active += change);
  return peak;
}

export function batchMetrics(batch: LoadBatch, plan: LoadPlan, deadline: number | null = plan.deadlineMs) {
  const { rows, wallMs } = batch;
  const planned = plan.rounds * 4;
  const delivered = rows.filter(r => !failedLoad(r));
  const correct = delivered.filter(r => r.outcome === "correct");
  const timely = deadline === null ? null : correct.filter(r => r.ms <= deadline).length;
  const complete = delivered.length === planned;
  const rate = (n: number) => complete && wallMs ? Math.round(n * 6000000 / wallMs) / 100 : null;
  const tokenCount = delivered.length && delivered.every(r => r.tokens !== null)
    ? delivered.reduce((total,r) => total + r.tokens!, 0) : null;
  return {
    planned, sent: rows.length, completed: delivered.length, failed: rows.length - delivered.length,
    unsent: planned - rows.length, correct: correct.length, timely,
    deliveredPerMinute: rate(delivered.length),
    goodPerMinute: timely === null ? null : rate(timely),
    completionTokens: tokenCount,
    peak: observedPeak(rows),
    first: latencyDistribution(delivered.map(r => r.firstMs)),
    visible: latencyDistribution(delivered.map(r => r.visibleMs)),
    end: latencyDistribution(delivered.map(r => r.ms)),
  };
}

export function loadReportPayload(load: LocalLoad) {
  return { ...load, batches: load.batches.map(b => ({ ...b, metrics: batchMetrics(b, load.plan) })) };
}

// A copied level is still the same observation after reformatting the JSON
// or changing only its enclosing wall time or export timestamp.
export function sameObservations(a: LoadBatch, b: LoadBatch) {
  return a.width === b.width && a.rows.length === b.rows.length && a.rows.every((r, i) => {
    const other = b.rows[i];
    return r.index === other.index && r.outcome === other.outcome && r.startMs === other.startMs &&
      r.ms === other.ms && r.firstMs === other.firstMs && r.visibleMs === other.visibleMs && r.tokens === other.tokens;
  });
}

export function loadDifferences(a: LocalLoad, b: LocalLoad) {
  const reasons: ("legacy" | "partial" | "service" | "model" | "artifact" | "context" | "machine" | "plan" | "duplicate" | "overlap")[] = [];
  if (a.schema !== localLoadSchema || b.schema !== localLoadSchema) reasons.push("legacy");
  if (a.status !== "complete" || b.status !== "complete") reasons.push("partial");
  if (a.service !== b.service || a.protocol !== b.protocol) reasons.push("service");
  if (!a.modelKey || a.modelKey !== b.modelKey) reasons.push("model");
  if (!a.artifact || a.artifact !== b.artifact || !a.quantization || a.quantization !== b.quantization) reasons.push("artifact");
  if (!a.loadedContext || a.loadedContext !== b.loadedContext) reasons.push("context");
  if (a.platform !== b.platform || a.arch !== b.arch || !a.memoryGiB || a.memoryGiB !== b.memoryGiB || a.node !== b.node) reasons.push("machine");
  if (Object.keys(defaultLoadPlan).some(k => JSON.stringify(a.plan[k as keyof LoadPlan]) !== JSON.stringify(b.plan[k as keyof LoadPlan])))
    reasons.push("plan");
  if (a.batches.length === b.batches.length && a.batches.every((level,i) => sameObservations(level,b.batches[i]))) reasons.push("duplicate");
  if ([a,b].some(r => r.batches.some(batch => observedPeak(batch.rows) !== batch.width))) reasons.push("overlap");
  return reasons;
}

// Keep SLO exploration distinct from the original record.
export function replayDeadline(batch: LoadBatch, deadline: number) {
  return batch.rows.filter(r => r.outcome === "correct" && r.ms > deadline).map(r => r.index);
}
