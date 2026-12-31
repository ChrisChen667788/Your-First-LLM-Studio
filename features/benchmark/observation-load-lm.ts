import { checkSize, isRecord, readObject, serviceRows, ServiceFault } from "./portable-service-parser";

type Clock = { clock: string; reference: string; offset: number; error: number };
type Point = { line: number; at: number; source: Clock; server: number | null; serverClock?: string };
type Window = { first: Point; last: Point; request: number };
type Match = "overlap" | "uncertain" | "unrelated" | "unaligned" | "none";
type Gap = {
  from: number;
  to: number;
  elapsed: number;
  server: number | null;
  match: Match;
  other?: number;
  start?: number;
  end?: number;
  low?: number;
  high?: number;
};
type Trace = {
  index: number;
  first: number;
  frames: number;
  gaps: Gap[];
  prompts: { start: number; end: number; elapsed: number }[];
};
type Recording = { trace: Trace; previous?: Point; prompt?: Point; closed: boolean };
type Instance = { requests: Map<string, Recording>; windows: Window[]; gaps: Window[] };

const identifier = (s: unknown): s is string =>
  typeof s === "string" && /^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$/.test(s);
const instant = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 10_000_000_000_000;
function same(...fields: unknown[]) {
  const id = fields.find((v) => v != null);
  return identifier(id) && fields.every((v) => v == null || id === v) ? id : undefined;
}

// Distances between intervals have a common offset error. Evaluate both
// extremes for the minimum and the best alignment for the maximum.
function overlap(w: Window, others: Window[]): Gap {
  const { first: a, last: b } = w;
  const gap: Gap = {
    from: a.line,
    to: b.line,
    elapsed: b.at - a.at,
    server:
      a.server != null && b.server != null && a.serverClock === b.serverClock && b.server >= a.server
        ? b.server - a.server
        : null,
    match: "none",
  };
  if (!gap.elapsed) return gap;
  for (const win of others) {
    if (win.request === w.request) continue;
    const { first: c, last: d } = win;
    if (c.at === d.at) continue;
    const x = a.source,
      y = c.source;
    if (x.clock !== y.clock && x.reference !== y.reference) {
      if (gap.match === "none" || gap.match === "unrelated") gap.match = "unaligned";
      continue;
    }
    if (gap.match === "none") gap.match = "unrelated";
    const margin = x.clock === y.clock ? 0 : x.error + y.error;
    const start = c.at + y.offset - x.offset - a.at;
    const end = start + (d.at - c.at);
    const length = Math.min(gap.elapsed, end - start);
    const low = Math.max(0, Math.min(length, end - margin, gap.elapsed - start - margin));
    const high = Math.max(0, Math.min(length, end + margin, gap.elapsed - start + margin));
    if (!high || low < (gap.low ?? 0) || (low === (gap.low ?? 0) && high <= (gap.high ?? 0))) continue;
    gap.match = low ? "overlap" : "uncertain";
    gap.other = win.request;
    gap.start = c.line;
    gap.end = d.line;
    gap.low = low;
    gap.high = high;
  }
  return gap;
}

// One file is one capture. Native stream types are read from the root or
// data envelope. Never infer a clock, timestamp unit or request from proximity.
export function readPhaseLog(raw: string) {
  checkSize(raw);
  const lines = raw.replace(/^\uFEFF/, "").split(/\r\n?|\n/, serviceRows + 2);
  if (lines.length > serviceRows + 1 || (lines.length > serviceRows && lines[serviceRows].trim()))
    throw new ServiceFault("length");
  const align = new Map<string, Clock>();
  const rows: { line: number; data: Record<string, unknown> }[] = [];
  for (const [index, src] of lines.entries()) {
    const line = index + 1;
    if (!src.trim() || /^(?::|event:|id:|retry:)/.test(src)) continue;
    const record = readObject(src.replace(/^data:\s*/, ""), line);
    if (record.type !== "clock.sync") {
      rows.push({ line, data: record });
      continue;
    }
    const { clock, reference, offsetMs, errorMs } = record;
    if (
      !identifier(clock) ||
      !identifier(reference) ||
      clock === reference ||
      align.has(clock) ||
      typeof offsetMs !== "number" ||
      !instant(Math.abs(offsetMs)) ||
      !instant(errorMs)
    )
      throw new ServiceFault("format", line);
    align.set(clock, { clock, reference, offset: offsetMs, error: errorMs });
  }
  if (!rows.length || [...align.values()].some((x) => align.has(x.reference))) throw new ServiceFault("format");
  const machines = new Map<string, Instance>();
  const traces: Trace[] = [];
  let unmatched = 0,
    hasEvents = false;
  for (const { line, data: d } of rows) {
    const v = isRecord(d.data) ? d.data : d;
    const kind = v.type;
    if (
      typeof kind === "string" &&
      /^(?:message|chat|reasoning|prompt_processing|model_load|tool_call|server|llm)\./.test(kind)
    )
      hasEvents = true;
    const key = same(d.instanceId, d.model_instance_id, v.model_instance_id, v.instanceId);
    const id = same(d.requestId, d.request_id, v.request_id, v.requestId);
    if (!key || !id || typeof kind !== "string") {
      unmatched++;
      continue;
    }
    if (kind === "message.delta" && typeof v.content === "string" && !/[^\s\p{Cc}\p{Cf}]/u.test(v.content))
      continue;
    if (kind === "prompt_processing.progress" || kind === "usage" || kind === "heartbeat") continue;
    const machine: Instance = machines.get(key) ?? { requests: new Map(), windows: [], gaps: [] };
    const existing = machine.requests.get(id);
    if (
      ![
        "message.delta",
        "prompt_processing.start",
        "prompt_processing.end",
        "message.start",
        "message.end",
        "chat.start",
        "chat.end",
        "error",
        "tool_call.start",
        "tool_call.success",
        "tool_call.failure",
        "reasoning.start",
        "model_load.start",
      ].includes(kind)
    ) {
      if (existing) existing.previous = undefined;
      unmatched++;
      continue;
    }
    const { clock, atMs, serverAtMs, serverClock } = d;
    if (
      !identifier(clock) ||
      !instant(atMs) ||
      (kind === "message.delta" && typeof v.content !== "string" && d.visible !== true)
    ) {
      if (existing) {
        existing.previous = undefined;
        existing.prompt = undefined;
      }
      unmatched++;
      continue;
    }
    let group = existing;
    if (!group) {
      const trace: Trace = { index: traces.length + 1, first: line, frames: 0, gaps: [], prompts: [] };
      group = { trace, closed: false };
      traces.push(trace);
      machine.requests.set(id, group);
      machines.set(key, machine);
    }
    if (group.closed || (kind === "chat.start" && existing)) {
      group.closed = true;
      unmatched++;
      continue;
    }
    const source = align.get(clock) ?? { clock, reference: clock, offset: 0, error: 0 };
    const point: Point = {
      line,
      at: atMs,
      source,
      server: instant(serverAtMs) && identifier(serverClock) ? serverAtMs : null,
      serverClock: identifier(serverClock) ? serverClock : undefined,
    };
    const request = group.trace.index;
    if (kind === "message.delta") {
      if (group.prompt) {
        group.prompt = undefined;
        unmatched++;
      }
      const first = group.previous;
      if (first) {
        if (first.source.clock === clock && first.at <= atMs) machine.gaps.push({ first, last: point, request });
        else unmatched++;
      }
      group.trace.frames++;
      group.previous = point;
      continue;
    }
    group.previous = undefined;
    if (kind === "prompt_processing.start") {
      if (group.prompt) {
        unmatched += 2;
        group.prompt = undefined;
        continue;
      }
      group.prompt = point;
    } else if (kind === "prompt_processing.end") {
      const first = group.prompt;
      group.prompt = undefined;
      if (!first || first.source.clock !== clock || first.at > atMs) {
        unmatched += first ? 2 : 1;
        continue;
      }
      machine.windows.push({ first, last: point, request });
      group.trace.prompts.push({ start: first.line, end: line, elapsed: atMs - first.at });
    } else if (kind === "chat.end" || kind === "error" || kind === "tool_call.failure") group.closed = true;
  }
  if (!traces.length && !hasEvents) throw new ServiceFault("format");
  for (const m of machines.values()) {
    for (const group of m.requests.values()) if (group.prompt) unmatched++;
    for (const gap of m.gaps) traces[gap.request - 1].gaps.push(overlap(gap, m.windows));
  }
  return { traces, unmatched };
}
export type PhaseLog = ReturnType<typeof readPhaseLog>;
export function phaseFilter(view: PhaseLog, exclude: boolean) {
  const traces = exclude ? view.traces.filter((t) => !t.gaps.some((g) => g.match === "overlap")) : view.traces;
  return { traces, excluded: view.traces.length - traces.length };
}
