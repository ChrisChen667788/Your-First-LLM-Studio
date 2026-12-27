import { conditionAt, publicTasks, validDeviceTask, workloadOf } from "./device-tasks";
export { conditionAt } from "./device-tasks";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { isDeviceGoals, type DeviceGoals } from "./device-goals";

export const stageFailures = {
  "connection-error": "连接中断",
  "http-error": "推理接口报错",
  "identity-mismatch": "模型或请求标识发生变化",
  "identity-missing": "缺少模型标识",
  "service-error": "服务异常",
  "response-too-large": "响应超限",
  "invalid-payload": "响应格式错误",
  timeout: "请求超时",
  incomplete: "缺少流式结束标记",
  truncated: "回答截断",
  empty: "没有收到回答",
};

export type PressureReading = { atMs: number; level: "normal" | "warning" | "critical" };
export type PressureWindow = {
  first: PressureReading | null;
  last: PressureReading | null;
  peak: PressureReading | null;
  readings: number;
  missingIntervals: number;
};
export type ResidencySample = {
  status: "resident" | "not-resident" | "unavailable" | "unsupported" | "not-requested" | "not-run";
  identity: "digest" | "name" | "none";
  others: number | null;
};

export type Stage = {
  pressureWindow?: PressureWindow;
  inFlightAtStop?: number | null;
  mode: "closed" | "rate";
  level: number;
  window: number;
  rate: number | null;
  maxInFlight: number;
  incomplete: boolean;
  failure?: { index: number; status: keyof typeof stageFailures; httpStatus?: number };
  planned: number;
  dispatched: number;
  succeeded: number;
  correct: number;
  timely: number;
  correctTimely: number;
  timeouts: number;
  cancelled: number;
  failed: number;
  unsent: number;
  queueFull: number;
  durationMs: number;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  firstVisibleP50Ms: number | null;
  firstVisibleCount: number;
  queueP50Ms: number | null;
  serviceGoodputRps: number | null;
  businessGoodputPerMin: number | null;
  firstDeltaP50Ms?: number | null;
  queued?: number;
  scheduleMs?: number | null;
  drainMs?: number | null;
  serverCancellationUnknown?: number;
  promptTokensMin?: number | null;
  promptTokensMax?: number | null;
  outcomes?: string;
  conditions?: Array<{ correct: number; onTime: number }>;
  correctTimelyByLength?: { short: number; long: number };
  sources?: { observed: number; upstream: number; replay: number; "non-stream": number };
};

export type Receipt = {
  schema: string;
  runId: string;
  startedAt: string;
  elapsedMs: number;
  residency?: { before: ResidencySample; after: ResidencySample };
  residencyBeforeWarmup?: "resident" | "not-resident" | "unknown";
  repeat?: { originRunId: string; restart: boolean };
  pressure?: { sensor: "darwin-vm" | "available-ratio" | null; peak: "normal" | "warning" | "critical" | null; missing: boolean; limit: string };
  controller: { release: string; chip: string | null; platform: string; arch: string; memoryGiB: number; node: string };
  execution: { source: string };
  artifact?: { status: "unknown" | "changed" } |
    { status: "catalog-match"; version: string; digest: string; quantization: string };
  modelHash: string;
  recipeSha256: string;
  warmup: {
    elapsedMs: number | null; status: string; loadMs?: number | null; firstDeltaMs: number | null;
    firstVisibleMs: number | null; source?: string; transport?: string; serverCancellation?: string | null;
    promptTokens: number | null; cachedTokens?: number | null; thinkingRequested?: boolean | null;
    reasoningObserved?: boolean | null; correct: boolean; timely: boolean;
    inputChars?: number; inputBytes?: number;
  };
  recipe: {
    api: "openai" | "ollama"; id: string; inputLanguage?: "en" | "ja"; levels: number[]; windows: number; requests: number;
    rate: number | null; queue: number; deadlineMs: number; timeoutMs: number;
    timing: "auto" | "buffered"; maxSeconds: number;
    goals?: DeviceGoals; pressureLimit?: "warning";
    temperature: number; maxTokens: number; warmups: number; strictRule: string; tasksSha256: string;
  };
  stages: Stage[];
  stopped: string | null;
};


const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const count = (n: unknown): n is number => num(n) && Number.isSafeInteger(n);
const uuid = (s: unknown) => typeof s === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s);
const short = (s: unknown): s is string => typeof s === "string" && /^[\w .()+@-]{1,100}$/.test(s);
const hash = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

async function jsonSha(value: unknown) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, "0")).join("");
}

// Only export validated recipe fields and independently reconstructed public prompts.
export function portableRecipe({ recipe, recipeSha256, runId, stopped, artifact }: Receipt) {
  return {
    schema: "local-llm-lab.device-recipe.v1", recipe, recipeSha256,
    tasks: publicTasks(recipe), originRunId: runId, restart: Boolean(stopped),
    ...(artifact?.status === "catalog-match" ? { expectedArtifact: {
      digest: artifact.digest, quantization: artifact.quantization, version: artifact.version,
    } } : {}),
  };
}

function only(value: object, fields: string) {
  const allowed = fields.split(" ");
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(k => !allowed.includes(k)))
    throw Error("Unexpected receipt field");
}

const v2Schema = "local-llm-lab.device-check.v2";
const pressureOrder = ["normal", "warning", "critical"];

function validateResidency(data: Receipt) {
  const pair = data.residency;
  if (!pair || !data.pressure) throw Error();
  only(pair, "before after");
  const applicable = data.recipe.api !== "ollama" ? "unsupported" :
    data.execution.source !== "user-declared-local" || !data.artifact ? "not-requested" : null;
  for (const [i, sample] of [pair.before, pair.after].entries()) {
    only(sample, "status identity others");
    const { status, identity, others } = sample;
    if (applicable ? status !== applicable : status === "unsupported" || status === "not-requested") throw Error();
    if (!applicable && i === 1 && data.warmup.status !== "success" && status !== "not-run") throw Error();
    if (!applicable && status === "not-run" && !data.stopped) throw Error();
    if (others !== null && (!count(others) || others > 10000)) throw Error();
    if (status === "resident") {
      if (identity !== "name" && identity !== "digest") throw Error();
    } else if (status === "not-resident") {
      if (identity !== "none" || others === null) throw Error();
    } else if (!["unsupported", "unavailable", "not-requested", "not-run"].includes(status) ||
        identity !== "none" || others !== null) throw Error();
  }
  const before = pair.before.identity === "digest" ? "resident" :
    pair.before.status === "not-resident" ? "not-resident" : "unknown";
  if (data.residencyBeforeWarmup !== before) throw Error();
}

function validatePressureWindow(s: Stage, pressure: NonNullable<Receipt["pressure"]>) {
  const w = s.pressureWindow;
  if (!w) throw Error();
  only(w, "readings missingIntervals first last peak");
  if (s.incomplete ? !count(s.inFlightAtStop) || s.inFlightAtStop > s.maxInFlight || s.inFlightAtStop < s.cancelled : s.inFlightAtStop !== null)
    throw Error();
  if (!count(w.readings) || !count(w.missingIntervals) || w.missingIntervals > w.readings + 1 ||
      (w.missingIntervals && !pressure.missing) ||
      w.readings + w.missingIntervals > Math.ceil(s.durationMs / 700) + 3) throw Error();
  const { first, last, peak } = w;
  if (w.readings === 0) {
    if (first !== null || last !== null || peak !== null || w.missingIntervals !== 1) throw Error();
    return;
  }
  if (!first || !last || !peak || !pressure.peak) throw Error();
  for (const reading of [first, last, peak]) {
    only(reading, "level atMs");
    if (!num(reading.atMs) || reading.atMs > s.durationMs ||
        !pressureOrder.includes(reading.level) || pressureOrder.indexOf(reading.level) > pressureOrder.indexOf(peak.level))
      throw Error();
  }
  if (peak.atMs < first.atMs || peak.atMs > last.atMs ||
      pressureOrder.indexOf(peak.level) > pressureOrder.indexOf(pressure.peak) ||
      (!w.missingIntervals && first.atMs !== 0) ||
      (!s.incomplete && !w.missingIntervals && (w.readings < 2 || last.atMs !== s.durationMs)) ||
      (first.level === peak.level && first.atMs !== peak.atMs) ||
      (w.readings === 1 && (first.level !== last.level || first.atMs !== last.atMs || peak.level !== first.level)) ||
      (w.readings === 2 && first.level !== peak.level && (last.level !== peak.level || peak.atMs !== last.atMs)))
    throw Error();
}

function validateMetadata(data: Receipt) {
  const { recipe: r, artifact, warmup: w, pressure: p, repeat } = data;
  only(data, "schema runId startedAt controller execution recipe recipeSha256 modelHash artifact warmup stages stopped elapsedMs pressure residencyBeforeWarmup repeat" +
    (data.schema === v2Schema ? " residency" : ""));
  only(data.controller, "release chip platform arch memoryGiB node");
  only(data.execution, "source");
  only(r, "id inputLanguage api levels requests windows rate timing queue deadlineMs timeoutMs maxSeconds goals pressureLimit temperature maxTokens warmups strictRule tasksSha256");
  if (!validDeviceTask(r.id, r.inputLanguage)) throw Error();
  if (r.goals) only(r.goals, "minGoodput maxMissPct firstP50Ms");
  if (artifact !== undefined) only(artifact, artifact.status === "catalog-match" ? "status digest quantization version" : "status");
  if (repeat !== undefined) {
    only(repeat, "originRunId restart");
    if (!uuid(repeat.originRunId) || repeat.originRunId === data.runId || typeof repeat.restart !== "boolean") throw Error();
  }
  if (p !== undefined) {
    only(p, "sensor peak missing limit");
    if (![null, "darwin-vm", "available-ratio"].includes(p.sensor) ||
        ![null, "normal", "warning", "critical"].includes(p.peak) || typeof p.missing !== "boolean" ||
        (p.sensor === null) !== (p.peak === null) || (p.sensor === null && !p.missing) ||
        p.limit !== (r.pressureLimit ?? "critical") ||
        (p.peak === "critical" || (p.peak === "warning" && p.limit === "warning")) !== (data.stopped === "memory-pressure")) throw Error();
  }
  if ((r.pressureLimit !== undefined && r.pressureLimit !== "warning") ||
      (data.residencyBeforeWarmup !== undefined && !["unknown", "resident", "not-resident"].includes(data.residencyBeforeWarmup)) ||
      ((r.pressureLimit || r.inputLanguage || workloadOf(r.id) !== "short" || data.stopped === "memory-pressure") && !p)) throw Error();
  only(w, "index status plannedMs enqueuedMs dispatchedMs firstDeltaMs firstVisibleMs endedMs queueMs serviceMs elapsedMs promptTokens outputTokens cachedTokens reasoningObserved loadMs serverCancellation inputChars inputBytes thinkingRequested correct timely source transport httpStatus");
  if (!["success","unsent","timeout","cancelled","connection-error","incomplete","http-error","invalid-payload","truncated","empty","identity-mismatch","identity-missing","service-error","response-too-large"].includes(w.status) ||
      typeof w.correct !== "boolean" || typeof w.timely !== "boolean" ||
      ![w.firstVisibleMs, w.firstDeltaMs, w.loadMs ?? null].every(n => n === null || num(n)) ||
      ![w.cachedTokens ?? null, w.promptTokens].every(n => n === null || count(n)) ||
      ![undefined, "observed", "upstream", "non-stream", "replay"].includes(w.source) ||
      ![undefined, "sse", "ndjson", "buffered"].includes(w.transport) ||
      ![undefined, null, "unknown"].includes(w.serverCancellation) ||
      ![undefined, null, false].includes(w.thinkingRequested) || ![undefined, null, true].includes(w.reasoningObserved) ||
      ((r.timing === "buffered" || w.source === "replay" || w.source === "non-stream") &&
        (w.firstVisibleMs !== null || w.firstDeltaMs !== null))) throw Error();
  for (const key of ["index","plannedMs","enqueuedMs","dispatchedMs","endedMs","queueMs","serviceMs","outputTokens","inputChars","inputBytes","httpStatus"]) {
    const value = (w as Record<string, unknown>)[key];
    if (key === "index" ? value !== -1 : value != null && !num(value)) throw Error();
  }
}

function validateWindow(s: Stage, r: Receipt["recipe"], extended: boolean, v2: boolean) {
  only(s, "mode level window rate maxInFlight incomplete failure planned dispatched succeeded correct timely correctTimely timeouts cancelled failed unsent queueFull durationMs p50Ms p95Ms p99Ms firstVisibleP50Ms firstVisibleCount queueP50Ms serviceGoodputRps businessGoodputPerMin queued firstDeltaP50Ms scheduleMs drainMs serverCancellationUnknown sources promptTokensMin promptTokensMax correctTimelyByLength conditions outcomes" +
    (v2 ? " pressureWindow inFlightAtStop" : ""));
  // Compact per-task results contain no prompts, answers or device paths.
  if (s.outcomes !== undefined) {
    const bits = s.outcomes;
    if (workloadOf(r.id) === "short" || typeof bits !== "string" || bits.length !== r.requests ||
        /[^PWLX-]/.test(bits)) throw Error();
    const marks = Array.from(bits);
    const tally = (chars: string) => marks.filter(x => chars.includes(x)).length;
    if (tally("PWLX") !== s.succeeded || tally("PL") !== s.correct || tally("PW") !== s.timely ||
        tally("P") !== s.correctTimely) throw Error();
    if (workloadOf(r.id) === "mixed" &&
        marks.filter((x,i) => x === "P" && i%2 === 1).length !== s.correctTimelyByLength?.long) throw Error();
    if (workloadOf(r.id) === "control" && Array.isArray(s.conditions)) {
      s.conditions.forEach((g,i) => {
        const group = marks.filter((_,j)=>conditionAt(j) === i);
        if (group.filter(x=>x === "P").length !== g.onTime ||
            group.filter(x=>x === "P" || x === "L").length !== g.correct) throw Error();
      });
    }
  }
  if (s.failure !== undefined) {
    only(s.failure, "index status httpStatus");
    const { index, status, httpStatus } = s.failure;
    if (!s.incomplete || !count(index) || index >= s.planned || !s.dispatched ||
        typeof status !== "string" || !Object.hasOwn(stageFailures, status) ||
        !(status === "timeout" ? s.timeouts : s.failed) ||
        (status === "http-error" ? (!count(httpStatus) || httpStatus < 100 || httpStatus > 599 || httpStatus === 200)
          : httpStatus !== undefined)) throw Error();
  }
  if (workloadOf(r.id) === "control") {
    const groups = s.conditions;
    if (!Array.isArray(groups) || groups.length !== 4) throw Error();
    for (const item of groups) {
      only(item, "correct onTime");
      if (!count(item.correct) || !count(item.onTime) || item.correct > s.planned / 4 || item.onTime > item.correct) throw Error();
    }
    if (groups.reduce((sum, item) => sum + item.correct, 0) !== s.correct ||
        groups.reduce((sum, item) => sum + item.onTime, 0) !== s.correctTimely) throw Error();
  } else if (s.conditions !== undefined) throw Error();
  const split = s.correctTimelyByLength;
  if (r.inputLanguage && workloadOf(r.id) === "mixed" && !split) throw Error();
  if (split !== undefined) {
    only(split, "short long");
    if (workloadOf(r.id) !== "mixed" || !count(split.short) || !count(split.long) || split.short > Math.ceil(s.planned / 2) ||
        split.long > Math.floor(s.planned / 2) || split.long + split.short !== s.correctTimely) throw Error();
  }
  const round = (n: number) => Math.round(n * 1000) / 1000;
  if ((s.queueP50Ms !== null && !num(s.queueP50Ms)) ||
      s.serviceGoodputRps !== (s.incomplete ? null : round(s.timely * 1000 / s.durationMs)) ||
      s.businessGoodputPerMin !== (s.incomplete ? null : round(s.correctTimely * 60000 / s.durationMs))) throw Error();
  if (!extended && s.sources === undefined) return;
  if (!s.sources) throw Error();
  only(s.sources, "observed upstream replay non-stream");
  const sources = [s.sources.observed, s.sources.upstream, s.sources.replay, s.sources["non-stream"]];
  const scheduled = s.rate ? round(s.planned * 1000 / s.rate) : null;
  if (!sources.every(count) || sources.reduce((n, v) => n + v, 0) !== s.succeeded ||
      s.sources.observed + s.sources.upstream !== s.firstVisibleCount ||
      (s.firstDeltaP50Ms !== null && !num(s.firstDeltaP50Ms)) ||
      (s.firstDeltaP50Ms === null) !== !s.firstVisibleCount ||
      !count(s.serverCancellationUnknown) || s.serverCancellationUnknown > s.dispatched - s.succeeded ||
      s.serverCancellationUnknown < s.timeouts + s.cancelled ||
      !count(s.queued) || s.queued > s.planned - s.queueFull || ((!s.rate || !r.queue) && s.queued !== 0) ||
      ![s.promptTokensMin, s.promptTokensMax].every(n => n === null || count(n)) ||
      (s.promptTokensMin === null) !== (s.promptTokensMax === null) || (s.promptTokensMin ?? 0) > (s.promptTokensMax ?? 0) ||
      s.scheduleMs !== scheduled || (s.drainMs !== null && (!scheduled || !num(s.drainMs))) ||
      (scheduled !== null && !s.incomplete && (s.drainMs === null || round(s.durationMs - scheduled) !== s.drainMs))) throw Error();
}

export async function parseDeviceReceipt(file: File) {
  if (file.size > 256 * 1024) throw Error();
  const raw = await file.text();
  let keys = 0;
  const data: Receipt = JSON.parse(raw, (_key, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) keys += Object.keys(value).length;
    return value;
  });
  // Ambiguous keys can hide a changed count, goal or device behind the final occurrence.
  if (keys !== countJsonMembers(raw, true)) throw Error();
  const { recipe: r, stages, controller: host, stopped } = data;
  validateMetadata(data);
  const v2 = data.schema === v2Schema;
  if ((!v2 && data.schema !== "local-llm-lab.device-check.v1") ||
    (workloadOf(r.id) === "control" && r.requests % 4 !== 0) || (workloadOf(r.id) === "mixed" && r.requests < 2) || !hash(data.recipeSha256) || !hash(data.modelHash) ||
    !uuid(data.runId) || !num(data.elapsedMs) || typeof data.startedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(data.startedAt) ||
    !["unknown", "user-declared-local", "user-declared-remote"].includes(data.execution.source) ||
    !short(host.release) ||
    ![host.platform, host.arch, host.node].every(short) || (host.chip !== null && !short(host.chip)) ||
    !num(host.memoryGiB) || !Number.isFinite(Date.parse(data.startedAt)) || new Date(data.startedAt).toISOString() !== data.startedAt ||
    !["openai", "ollama"].includes(r.api) || !["auto", "buffered"].includes(r.timing) ||
    !Array.isArray(r.levels) || !r.levels.length ||
    !r.levels.every((n, i) => [1, 2, 4].includes(n) && (!i || r.levels[i - 1] < n)) ||
    ![r.windows, r.requests, r.deadlineMs, r.timeoutMs, r.maxSeconds].every(n => count(n) && n > 0) ||
    !count(r.queue) || r.queue > 32 || r.windows > 5 || r.requests > 120 || r.requests < Math.max(...r.levels) ||
    r.deadlineMs > 300000 || r.timeoutMs > 300000 || r.maxSeconds > 1800 ||
    (r.goals !== undefined && !isDeviceGoals(r.goals)) ||
    r.temperature !== 0 || r.maxTokens !== 80 || r.warmups !== 1 || r.strictRule !== "one-numeric-amount-exact" ||
    (r.rate !== null && (!num(r.rate) || r.rate < 0.1 || r.rate > 20)) ||
    !Array.isArray(stages) || ![null, "budget", "cancelled", "stage-failed", "warmup-failed", "artifact-mismatch", "memory-pressure", "pressure-unavailable", "unsafe-escalation", "window-below-target"].includes(stopped) ||
    !(data.warmup.elapsedMs === null || num(data.warmup.elapsedMs))) throw Error();
  if (v2) validateResidency(data);
  const artifact = data.artifact;
  if (artifact !== undefined && (r.api !== "ollama" ||
      !["catalog-match", "unknown", "changed"].includes(artifact.status) ||
      (artifact.status === "catalog-match" && (!hash(artifact.digest) || !short(artifact.version) ||
        !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(artifact.version) || !short(artifact.quantization) ||
        !/^[\w.-]{1,32}$/.test(artifact.quantization))))) throw Error();
  const total = (r.levels.length + Number(Boolean(r.rate))) * r.windows;
  if (stages.length > total || (!stopped && (stages.length !== total || data.warmup.status !== "success"))) throw Error();
  stages.forEach((s, i) => {
    validateWindow(s, r, data.pressure !== undefined, v2);
    if (v2) validatePressureWindow(s, data.pressure!);
    const group = Math.floor(i / r.windows);
    const rate = group === r.levels.length;
    if (s.mode !== (rate ? "rate" : "closed") || s.rate !== (rate ? r.rate : null) ||
      s.window !== i % r.windows + 1 || s.level !== r.levels[Math.min(group, r.levels.length - 1)] ||
      ![s.planned, s.dispatched, s.succeeded, s.correct, s.timely, s.correctTimely, s.timeouts, s.cancelled,
        s.failed, s.unsent, s.queueFull, s.maxInFlight, s.firstVisibleCount].every(count) ||
      typeof s.incomplete !== "boolean" || (s.incomplete && (!stopped || i !== stages.length - 1)) ||
      !num(s.durationMs) || (!s.incomplete && !s.durationMs) ||
      ![s.p50Ms, s.p95Ms, s.p99Ms, s.firstVisibleP50Ms].every(n => n === null || num(n)) ||
      s.planned !== r.requests || s.dispatched + s.unsent !== s.planned || s.maxInFlight > s.level ||
      s.dispatched !== s.succeeded + s.timeouts + s.failed + s.cancelled || s.queueFull > s.unsent ||
      (s.correct > s.succeeded || s.timely > s.succeeded) ||
      (s.timeouts + s.cancelled > 0 && !s.incomplete) ||
      (s.maxInFlight > s.dispatched || (s.maxInFlight === 0) !== (s.dispatched === 0)) ||
      (!stopped && (s.timeouts || s.failed || s.cancelled || s.unsent !== s.queueFull)) ||
      (!rate && s.queueFull > 0) || (s.p50Ms === null) !== !s.succeeded ||
      (s.firstVisibleP50Ms === null) !== !s.firstVisibleCount ||
      (s.firstVisibleCount === s.succeeded && s.firstVisibleP50Ms !== null && s.firstVisibleP50Ms > s.p50Ms!) ||
      (s.firstDeltaP50Ms != null && s.firstDeltaP50Ms > s.firstVisibleP50Ms!) ||
      [s.queueP50Ms, s.p50Ms, s.p95Ms, s.p99Ms, s.firstVisibleP50Ms].some(v => v !== null && v > s.durationMs) ||
      (s.p95Ms !== null && s.p95Ms < s.p50Ms!) || (s.p99Ms !== null && s.p99Ms < (s.p95Ms ?? s.p50Ms!)) ||
      (r.timing === "buffered" && s.firstVisibleCount > 0) ||
      s.correctTimely > Math.min(s.correct, s.timely) || s.correct + s.timely - s.correctTimely > s.succeeded ||
      s.firstVisibleCount > s.succeeded || (s.succeeded < 20 && s.p95Ms !== null) ||
      (s.succeeded < 100 && s.p99Ms !== null)) throw Error();
  });
  if (stopped === "pressure-unavailable" && !data.pressure?.missing) throw Error();
  if (stopped === "unsafe-escalation" || stopped === "window-below-target") {
    const last = stages.at(-1);
    if (!last || last.incomplete || stages.length >= total) throw Error();
    if (stopped === "unsafe-escalation") {
      const next = Math.floor(stages.length / r.windows);
      const level = r.levels[Math.min(next, r.levels.length - 1)];
      if ((!v2 && (last.mode !== "closed" || last.window !== r.windows)) ||
          (level === 1 && next < r.levels.length) ||
          ((!data.pressure?.missing || level === 1) && data.pressure?.peak !== "warning")) throw Error();
    }
    if (stopped === "window-below-target") {
      if (last.mode !== "closed" || (last.level === r.levels.at(-1) && !r.rate)) throw Error();
      const g = r.goals;
      const passed = !g ? last.correctTimely === last.planned :
        (last.planned-last.correctTimely)*100/last.planned <= g.maxMissPct &&
        last.correctTimely*60000/last.durationMs >= g.minGoodput &&
        (g.firstP50Ms === null || (last.firstVisibleCount === last.succeeded &&
          last.firstVisibleP50Ms !== null && last.firstVisibleP50Ms <= g.firstP50Ms));
      if (last.maxInFlight === last.level && passed) throw Error();
    }
  }
  // Independently rebuild the public exercise. A self-consistent hash alone does not establish its content.
  const tasks = publicTasks(r);
  if (r.inputLanguage && data.warmup.status !== "unsent") {
    const prompt = tasks[0].prompt;
    if (data.warmup.inputChars !== Array.from(prompt).length ||
        data.warmup.inputBytes !== new TextEncoder().encode(prompt).byteLength) throw Error();
  }
  if ((await jsonSha(tasks)) !== r.tasksSha256 || (await jsonSha(r)) !== data.recipeSha256) throw Error();
  return data;
}

// The same list drives the validation reason and the side-by-side repair view.
// Keep raw prompt material, host metadata and model identifiers out of it.
export function recipeDifferences(a: Receipt["recipe"], b: Receipt["recipe"]) {
  const fields = [
    ["输入语言", a.inputLanguage ?? "zh", b.inputLanguage ?? "zh"],
    ["测试场景", workloadOf(a.id), workloadOf(b.id)],
    ["推理接口", a.api, b.api],
    ["计时方式", a.timing, b.timing],
    ["在途档位", a.levels.join(" / "), b.levels.join(" / ")],
    ["窗口数", a.windows, b.windows],
    ["每窗计划量", a.requests, b.requests],
    ["请求速率", a.rate, b.rate, "/s"],
    ["队列长度", a.queue, b.queue],
    ["请求超时", a.timeoutMs, b.timeoutMs, "ms"],
    ["总测试时限", a.maxSeconds, b.maxSeconds, "s"],
    ["停测条件", a.pressureLimit ?? "critical", b.pressureLimit ?? "critical"],
    ["每分钟任务量", a.goals?.minGoodput, b.goals?.minGoodput, "/min"],
    ["允许未达标比例", a.goals?.maxMissPct, b.goals?.maxMissPct, "%"],
    ["首字 P50 上限", a.goals?.firstP50Ms, b.goals?.firstP50Ms, "ms"],
    ["整题时限", a.deadlineMs, b.deadlineMs, "ms"],
  ] as const;
  return fields.flatMap(([label, left, right, unit]) => left === right ? [] : [{ label, left, right, unit }]);
}

export function comparisonBlockers(a: Receipt, b: Receipt, message: (text: string) => string = text => text) {
  if (a.runId === b.runId) return [message("同一次运行，重复导入不会增加复测次数。")];
  const reasons: string[] = [];
  if (a.recipe.tasksSha256 !== b.recipe.tasksSha256) reasons.push(message("公开任务不同，请使用同一份配方重新运行。"));
  if (a.recipeSha256 !== b.recipeSha256 || JSON.stringify(a.recipe) !== JSON.stringify(b.recipe)) {
    const fields = recipeDifferences(a.recipe, b.recipe).map(row => message(row.label));
    reasons.push(fields.length ? message("配方不同，请统一") + fields.join(message("、")) + message("后重测。") : message("配方不同，请核对负载、时限和接口。"));
  }
  if (a.stopped || b.stopped) {
    const stopped = [a, b].flatMap((r, i) => {
      if (!r.stopped) return [];
      const kind = ({
        "pressure-unavailable": message("无法读取内存压力"), "unsafe-escalation": message("压力不明或有警告，未升档"), "window-below-target": message("窗口未达标，未升档"),
        "memory-pressure": message("内存压力超限"), "artifact-mismatch": message("模型或引擎不符"), budget: message("时间预算用尽"),
        cancelled: message("手动停止"), "stage-failed": message("窗口异常"), "warmup-failed": message("预热失败"),
      } as Record<string, string>)[r.stopped];
      return [(i ? "B" : "A") + " · " + kind];
    });
    reasons.push(message("存在中断或失败的测试（") + stopped.join(message("，")) + message("），请先完整复跑。"));
  }
  if (a.repeat?.originRunId === b.runId && b.repeat?.originRunId === a.runId)
    reasons.push(message("两份摘要互相标记为来源，请核对原始文件。"));
  if ([a,b].some(r => r.execution.source !== "user-declared-local")) reasons.push(message("执行设备未确认，不能按控制机归因。"));
  const x = a.artifact, y = b.artifact;
  if (x?.status === "changed" || y?.status === "changed") reasons.push(message("测试前后模型目录记录或引擎版本发生变化。"));
  else if (x?.status !== "catalog-match" || y?.status !== "catalog-match") reasons.push(message("缺少制品核对记录，同名模型可能使用不同权重。"));
  else {
    if (x.digest !== y.digest || x.quantization !== y.quantization) reasons.push(message("模型目录摘要或量化不同。"));
    if (x.version !== y.version) reasons.push(message("Ollama 版本不同。"));
  }
  return reasons;
}
