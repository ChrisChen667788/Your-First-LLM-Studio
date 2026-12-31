import { z } from "zod";
import { maxTimingBytes, parseTiming, timingDigest, timingFormat } from "./portable-client-clock";
import { streamFrames } from "./portable-stream";
import { equivalent } from "./recheck-trace-core";
import { isRecord, readObject } from "./portable-service-parser";
import type { ReviewSource } from "./recheck-types";

export const toolClockFormat = "studio.tool-clock.v1";
const day = 86_400_000;
const time = z.number().int().min(0).max(10_000_000_000_000);
const tag = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const frame = z.object({ seq: z.number().int().positive(), at: time.nullable() }).strict();
const span = z
  .object({
    phase: z.enum(["model", "host"]),
    clock: tag.optional(),
    endClock: tag.optional(),
    start: time,
    end: time,
  })
  .strict();
const alignment = z.object({ clock: tag, offset: z.number().int().min(-1e13).max(1e13), error: time }).strict();
const attempt = z
  .object({ request: tag, started: time, ended: time, status: z.enum(["failed", "cancelled"]) })
  .strict();
const identity = z
  .object({
    task: tag,
    candidate: tag,
    round: z.number().int().min(1).max(1_000_000),
    kind: z.enum(["fresh", "cached", "regraded", "unknown"]),
  })
  .strict();
export type RoundId = z.infer<typeof identity>;
const attachment = z
  .object({
    format: z.literal(toolClockFormat),
    unit: z.literal("ms"),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    request: tag,
    clock: tag,
    started: time,
    ended: time,
    frames: z.array(frame).max(2048).optional(),
    spans: z.array(span).max(512).default([]),
    calibrations: z.array(alignment).max(32).default([]),
    prior: z.array(attempt).max(64).optional(),
    service: tag.optional(),
    run: identity.optional(),
  })
  .strict();
type RecordTime = z.infer<typeof attachment>;
type Period = { start: number; end: number };
export const timeFields = [
  "first",
  "args",
  "done",
  "host",
  "model",
  "initial",
  "retry",
  "failed",
  "final",
  "total",
] as const;
export type ToolMs = Record<(typeof timeFields)[number], number | null>;
export type ToolClock = {
  digest: string;
  request: string;
  run?: RoundId;
  service?: string;
  ms: ToolMs;
  retries: number | null;
  gaps: boolean;
  unaligned: boolean;
};
export class ToolClockError extends Error {
  constructor(
    readonly reason: "format" | "digest" | "order" | "frames" | "limit" | "scope" | "unpaired" = "format",
  ) {
    super(reason);
  }
}
export function readClockObject(raw: string) {
  if (raw.length > maxTimingBytes || new TextEncoder().encode(raw).length > maxTimingBytes)
    throw new ToolClockError("limit");
  // Whole milliseconds only. Catch decimals rounded to integers by JSON.parse.
  if (/[^\s]/.test(raw.replace(/^\uFEFF/, "").replace(/"(?:\\.|[^"\\])*"|-?\d+|[{}\[\]:,]|true|false|null/g, "")))
    throw new ToolClockError();
  return readObject(raw.replace(/^\uFEFF/, ""));
}
export function unionMs(periods: readonly Period[]) {
  let end = -1,
    result = 0;
  for (const p of [...periods].sort((a, b) => a.start - b.start)) {
    result += Math.max(0, p.end - Math.max(end, p.start));
    end = Math.max(end, p.end);
  }
  return result;
}
function elapsed(data: RecordTime) {
  const offsets = new Map([[data.clock, 0]]);
  const seen = new Set([data.clock]);
  for (const a of data.calibrations) {
    if (seen.has(a.clock)) throw new ToolClockError("order");
    seen.add(a.clock);
    if (a.error === 0) offsets.set(a.clock, a.offset);
  }
  let unaligned = false;
  function duration(phase: "host" | "model") {
    const ranges: Period[] = [];
    let missing = false;
    for (const s of data.spans) {
      if (s.phase !== phase) continue;
      const clock = s.clock ?? data.clock,
        finish = s.endClock ?? clock;
      const a = offsets.get(clock),
        b = offsets.get(finish);
      if (clock === finish && s.start > s.end) throw new ToolClockError("order");
      if (a === undefined || b === undefined) {
        missing = true;
        continue;
      }
      const start = s.start + a,
        end = s.end + b;
      if (start < data.started || end < start || end > data.ended) throw new ToolClockError("order");
      ranges.push({ start, end });
    }
    if (missing) unaligned = true;
    return missing || !ranges.length ? null : unionMs(ranges);
  }
  const host = duration("host"),
    model = duration("model");
  return { host, model, unaligned };
}
function cost(data: RecordTime, failedFinal: boolean | null) {
  const { prior = [], started, ended } = data;
  const seen = new Set([data.request]);
  let cursor = 0;
  for (const p of prior) {
    if (seen.has(p.request) || p.started < cursor || p.ended < p.started || p.ended > started)
      throw new ToolClockError("order");
    cursor = p.ended;
    seen.add(p.request);
  }
  const total = ended - (prior[0]?.started ?? started);
  if (ended < started || total > day) throw new ToolClockError("order");
  // Legacy timings cannot say whether the attached request was the first attempt.
  if (!data.prior) return { initial: null, retry: null, failed: null, total };
  const initial = prior[0] ? prior[0].ended - prior[0].started : total;
  const failed =
    failedFinal === null
      ? null
      : prior.reduce((n, p) => n + p.ended - p.started, failedFinal ? ended - started : 0);
  return { initial, retry: total - initial, failed, total };
}
const visible = (s: unknown) => typeof s === "string" && /[^\s\p{Cc}\p{Cf}]/u.test(s);
function textFrame(data: Record<string, unknown>) {
  if (data.error != null) return false;
  if (data.role === "assistant" && visible(data.content)) return true;
  if (data.type === "message.delta") return visible(data.content);
  if (data.type === "response.output_text.delta") return visible(data.delta);
  if (Array.isArray(data.choices) && data.choices.length === 1) {
    const choice = data.choices[0];
    if (isRecord(choice)) {
      const message = choice.delta ?? choice.message;
      return isRecord(message) && !message.refusal && visible(message.content);
    }
  }
  if ("done" in data) {
    const message = data.message;
    return isRecord(message) ? message.role === "assistant" && visible(message.content) : visible(data.response);
  }
  return false;
}
function milestones(source: ReviewSource, data: RecordTime) {
  const none = { first: null, args: null, done: null, gaps: true };
  if (!data.frames?.length) {
    // A missing frame array cannot override an explicit server request ID.
    let records;
    try {
      records = streamFrames(source.raw).frames;
    } catch {
      return none;
    }
    for (const { data: d } of records) {
      if (d !== "[DONE]" && d.request_id !== undefined && d.request_id !== data.request)
        throw new ToolClockError("digest");
    }
    return none;
  }
  let records;
  try {
    records = streamFrames(source.raw).frames;
  } catch {
    throw new ToolClockError("frames");
  }
  if (records.length !== data.frames.length) throw new ToolClockError("frames");
  let previous = data.started;
  const stamps = new Map<number, number | null>();
  let firstLine: number | undefined;
  for (let i = 0; i < records.length; i++) {
    const { line, data: d } = records[i],
      p = data.frames[i];
    if (p.seq !== i + 1) throw new ToolClockError("frames");
    if (p.at != null) {
      if (p.at < previous || p.at > data.ended) throw new ToolClockError("order");
      previous = p.at;
    }
    stamps.set(line, p.at == null ? null : p.at - data.started);
    if (d === "[DONE]") continue;
    if (d.request_id !== undefined && d.request_id !== data.request) throw new ToolClockError("digest");
    if (!firstLine && textFrame(d)) firstLine = line;
  }
  // Match physical lines of the *first* complete event. A later timed event
  // must never stand in for a lost reading on an earlier event.
  function earliest(field: "argsLine" | "endLine") {
    if (source.trace.problem || source.trace.calls.some((call) => call[field] === undefined)) return null;
    const lines = source.trace.calls.flatMap((call) => (call[field] === undefined ? [] : [call[field]!]));
    return lines.length ? (stamps.get(Math.min(...lines)) ?? null) : null;
  }
  return {
    first: firstLine ? (stamps.get(firstLine) ?? null) : null,
    args: earliest("argsLine"),
    done: earliest("endLine"),
    gaps: data.frames.some((p) => p.at === null),
  };
}
export async function readToolClock(source: ReviewSource, raw: string): Promise<ToolClock> {
  const object = readClockObject(raw);
  if (object.digest !== source.digest || (await timingDigest(source.raw)) !== source.digest)
    throw new ToolClockError("digest");
  let data: RecordTime;
  if (object.format === timingFormat) {
    const old = await parseTiming(source.raw, raw);
    data = attachment.parse({
      format: toolClockFormat,
      unit: "ms",
      digest: old.digest,
      request: old.request,
      clock: old.clock,
      started: old.started,
      ended: old.ended,
      frames: object.frames,
    });
  } else data = attachment.parse(object);
  const { host, model, unaligned } = elapsed(data);
  const { first, args, done, gaps } = milestones(source, data);
  const failed =
    source.trace.problem === "upstream" || source.trace.problem === "incomplete"
      ? true
      : source.trace.problem
        ? null
        : false;
  const ms = { first, args, done, host, model, final: data.ended - data.started, ...cost(data, failed) };
  return {
    digest: data.digest,
    request: data.request,
    run: data.run,
    service: data.service,
    retries: data.prior?.length ?? null,
    ms,
    gaps,
    unaligned,
  };
}
export const singleSession = (source: ReviewSource) => new Set(source.trace.calls.map((c) => c.session)).size <= 1;
function sameResults(a: ReviewSource, b: ReviewSource) {
  const calls = a.trace.calls;
  return (
    calls.length === b.trace.calls.length &&
    calls.every((call, i) => {
      const other = b.trace.calls[i];
      return (
        call.state === "returned" &&
        other.state === "returned" &&
        call.result !== undefined &&
        other.result !== undefined &&
        call.name === other.name &&
        equivalent(call.args, other.args) &&
        equivalent(call.result, other.result)
      );
    })
  );
}
export function clockDeltas(a: ReviewSource, b: ReviewSource, x: ToolClock, y: ToolClock, comparable: boolean) {
  if (
    !comparable ||
    !x.service ||
    x.service !== y.service ||
    !x.run ||
    !y.run ||
    x.run.task !== y.run.task ||
    x.run.kind !== "fresh" ||
    y.run.kind !== "fresh" ||
    x.request === y.request ||
    x.digest !== a.digest ||
    y.digest !== b.digest ||
    a.trace.problem ||
    b.trace.problem ||
    !singleSession(a) ||
    !singleSession(b) ||
    !sameResults(a, b)
  )
    return;
  const change = (k: "model" | "host") => (x.ms[k] != null && y.ms[k] != null ? y.ms[k]! - x.ms[k]! : null);
  return { model: change("model"), host: change("host") };
}
