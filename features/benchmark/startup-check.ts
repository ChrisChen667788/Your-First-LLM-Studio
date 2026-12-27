import { comparisonBlockers, recipeDifferences, type Receipt } from "./device-receipt";

export type StartupStatus = "unsent" | "timeout" | "failure" | "interrupted" | "success";
type Advice =
  | "identity"
  | "pressure"
  | "sensor"
  | "budget"
  | "cancel"
  | "timeout"
  | "transport"
  | "service"
  | "payload"
  | "unsent"
  | "stage"
  | "done";
function action(r: Receipt): Advice {
  const code = r.warmup.status;
  if (r.stopped === "artifact-mismatch" || r.artifact?.status === "changed" || code.startsWith("identity-"))
    return "identity";
  if (r.stopped === "memory-pressure") return "pressure";
  if (r.stopped === "pressure-unavailable" || (r.stopped === "unsafe-escalation" && r.pressure?.missing))
    return "sensor";
  if (r.stopped === "unsafe-escalation") return "pressure";
  if (r.stopped === "budget") return "budget";
  if (r.stopped === "cancelled" || code === "cancelled") return "cancel";
  if (code === "timeout" || code === "unsent") return code;
  if (code === "success") return r.stopped ? "stage" : "done";
  if (code === "connection-error" || code === "incomplete") return "transport";
  if (code === "service-error" || code === "http-error") return "service";
  return "payload";
}
function warmupState(w: Receipt["warmup"]): StartupStatus {
  switch (w.status) {
    case "success":
    case "timeout":
    case "unsent":
      return w.status;
    case "cancelled":
      return "interrupted";
    default:
      return "failure";
  }
}
const round = (n: number) => Math.round(n * 1000) / 1000;
export function residency(r: Receipt) {
  const before = r.residency?.before;
  if (!before) return r.residencyBeforeWarmup ?? "unknown";
  if (before.status === "not-resident") return "not-resident";
  if (before.status === "resident" && before.identity === "digest") return "resident";
  return "unknown";
}
export function startupCheck(r: Receipt) {
  const w = r.warmup;
  const state = warmupState(w);
  const dispatched = state !== "unsent";
  const elapsed = dispatched ? w.elapsedMs : null;
  const load = dispatched ? (w.loadMs ?? null) : null;
  // A timeout is a client-side limit. Never substitute that value for
  // service-provided loading time or fabricate phases by subtraction.
  const conflict = load !== null && elapsed !== null && load > elapsed;
  const totalConflict = elapsed !== null && elapsed > r.elapsedMs;
  const invalidFirst =
    (w.firstVisibleMs != null && (w.firstDeltaMs == null || w.firstVisibleMs < w.firstDeltaMs)) ||
    [w.firstVisibleMs, w.firstDeltaMs].some((n) => n != null && (elapsed == null || n > elapsed));
  const useStreams = dispatched && !invalidFirst && (w.source === "observed" || w.source === "upstream");
  const formal = r.stages.reduce((n, s) => n + s.dispatched, 0);
  return {
    state,
    action: action(r),
    dispatched,
    elapsed,
    load,
    conflict,
    totalConflict,
    invalidFirst,
    firstDelta: useStreams ? w.firstDeltaMs : null,
    firstVisible: useStreams ? w.firstVisibleMs : null,
    streamUnknown: !useStreams && (w.firstDeltaMs !== null || w.firstVisibleMs !== null),
    unusedMs: Math.max(0, round(r.recipe.maxSeconds * 1000 - r.elapsedMs)),
    formal,
    windows: r.stages.filter((s) => !s.incomplete).length,
    before: residency(r),
    pending:
      w.serverCancellation === "unknown" ||
      state === "timeout" ||
      state === "interrupted" ||
      w.status === "connection-error" ||
      w.status === "incomplete",
    pressureMissing: !r.pressure || r.pressure.missing || r.pressure.peak == null,
    pressureHigh: r.pressure?.peak === "warning" || r.pressure?.peak === "critical",
    verified: r.artifact?.status === "catalog-match",
  };
}
export type StartupCheckResult = ReturnType<typeof startupCheck>;
function equal(ok: boolean) {
  return ok ? ("same" as const) : ("different" as const);
}
export function compareStartup(a: Receipt, b: Receipt) {
  const x = startupCheck(a),
    y = startupCheck(b);
  const left = a.artifact,
    right = b.artifact;
  const artifact =
    left?.status === "changed" || right?.status === "changed"
      ? "different"
      : left?.status !== "catalog-match" || right?.status !== "catalog-match"
        ? "unknown"
        : equal(
            left.digest === right.digest &&
              left.quantization === right.quantization &&
              left.version === right.version,
          );
  const sameTask = a.recipe.id === b.recipe.id && a.recipe.tasksSha256 === b.recipe.tasksSha256;
  const sameConditions =
    recipeDifferences({ ...a.recipe, timeoutMs: b.recipe.timeoutMs, maxSeconds: b.recipe.maxSeconds }, b.recipe)
      .length === 0 &&
    a.recipe.strictRule === b.recipe.strictRule &&
    a.recipe.temperature === b.recipe.temperature &&
    a.recipe.maxTokens === b.recipe.maxTokens;
  const hostA = a.controller,
    hostB = b.controller;
  const scope = {
    separate: equal(a.runId !== b.runId),
    model: equal(a.modelHash === b.modelHash),
    artifact,
    task: equal(sameTask),
    settings: equal(sameConditions),
    host:
      a.execution.source !== "user-declared-local" ||
      b.execution.source !== "user-declared-local" ||
      !hostA.chip ||
      !hostB.chip
        ? "unknown"
        : equal(
            hostA.chip === hostB.chip &&
              hostA.platform === hostB.platform &&
              hostA.arch === hostB.arch &&
              hostA.memoryGiB === hostB.memoryGiB &&
              hostA.release === hostB.release &&
              hostA.node === hostB.node,
          ),
    resident: x.before === "unknown" || y.before === "unknown" ? "unknown" : equal(x.before === y.before),
    wait: equal(a.recipe.timeoutMs === b.recipe.timeoutMs),
    budget: equal(a.recipe.maxSeconds === b.recipe.maxSeconds),
  } as const;
  const usable = (s: StartupCheckResult) =>
    s.state === "success" &&
    s.elapsed !== null &&
    !s.conflict &&
    !s.totalConflict &&
    !s.invalidFirst &&
    !s.pressureHigh &&
    !s.pressureMissing;
  const comparable =
    Object.values(scope).every((s) => s === "same") &&
    usable(x) &&
    usable(y) &&
    comparisonBlockers(a, b).length === 0;
  return {
    scope,
    comparable,
    elapsedDelta: comparable ? round(y.elapsed! - x.elapsed!) : null,
    loadDelta: comparable && x.load != null && y.load != null ? round(y.load - x.load) : null,
  };
}

function bound(s: string, max: number) {
  if (!/^[1-9]\d{0,5}$/.test(s)) return null;
  const value = Number(s);
  return value <= max ? value : null;
}
export function startupBudget(r: Receipt, wait: string, total: string) {
  const timeout = bound(wait, 300000),
    seconds = bound(total, 1800);
  if (timeout == null || seconds == null) return null;
  const budget = seconds * 1000;
  const requests = r.recipe.requests * (r.recipe.levels.length + Number(r.recipe.rate !== null)) * r.recipe.windows;
  const first = (1 + r.recipe.requests) * timeout;
  const serial = (1 + requests) * timeout;
  return {
    timeout,
    seconds,
    requests,
    first,
    serial,
    shortDeadline: timeout < r.recipe.deadlineMs,
    room: budget <= timeout ? "warmup" : budget < first ? "first" : budget < serial ? "partial" : "all",
    remaining: Math.max(0, budget - timeout),
  } as const;
}
export function shareStartup(r: Receipt, b: Receipt | undefined, draft: ReturnType<typeof startupBudget>) {
  const status = (item: Receipt) => {
    const q = startupCheck(item);
    return {
      state: q.state,
      action: q.action,
      formalDispatches: q.formal,
      completeWindows: q.windows,
      clockConflict: q.conflict || q.totalConflict || q.invalidFirst,
      cancellationUnknown: q.pending,
      resident: q.before,
      verified: q.verified,
      pressureUnknown: q.pressureMissing,
      pressureHigh: q.pressureHigh,
    };
  };
  return {
    schema: "local-llm-lab.startup-status.v1",
    primary: status(r),
    secondary: b ? status(b) : null,
    comparable: b ? compareStartup(r, b).comparable : null,
    simulation: draft
      ? { room: draft.room, formalRequests: draft.requests, timeoutBelowDeadline: draft.shortDeadline }
      : null,
  };
}
