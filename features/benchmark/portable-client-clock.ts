import { decodeStream, maxStreamBytes, StreamFault } from "./portable-stream";
import type { StreamFrame } from "./portable-stream-types";
import { nativeStats } from "./portable-native-stats";
import { measurePauses, type Mark, type Pauses } from "./capture-pauses";
import { clockTag } from "./portable-timing";

export const timingFormat = "studio.client-clock.v1";
export const maxTimingBytes = 256 * 1024;
const day = 86_400_000;
const limit = 10_000_000_000_000;
type Issue = "size" | "syntax" | "digest" | "sequence" | "clock" | "identity" | "stream";

export class TimingFault extends Error {
  constructor(
    readonly line: number,
    readonly issue: Issue = "syntax",
  ) {
    super(issue);
  }
}

// All points are readings on the named client clock in whole milliseconds.
// Service and manual durations carry no epoch and never shift those readings.
export type Timing = {
  frameCount: number;
  pauses?: Pauses;
  clock: string;
  request: string;
  digest: string;
  started: number;
  ended: number;
  preflight: boolean;
  sent: number | null;
  firstByte: number | null;
  reasoning: number | null;
  visible: number | null;
  reasoningLine: number | null;
  visibleLine: number | null;
  upstream: number | null;
  manual: number | null;
  queue: number | null;
  cache: "fresh" | "hit" | "unknown";
};

function bounded(text: string, max: number) {
  if (text.length > max) throw new TimingFault(1, "size");
  if (/[\uD800-\uDFFF]/u.test(text)) throw new TimingFault(1);
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > max) throw new TimingFault(1, "size");
  return bytes;
}

// Decode response bytes using TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).
// Neither SSE comments, CRLF, nor a BOM may be removed before this check.
export async function timingDigest(raw: string) {
  const bytes = bounded(raw, maxStreamBytes);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

type Dict = Record<string, unknown>;
const object = (v: unknown): v is Dict => v !== null && typeof v === "object" && !Array.isArray(v);
const fields = new Set([
  "format",
  "unit",
  "clock",
  "request",
  "digest",
  "started",
  "sent",
  "firstByte",
  "ended",
  "frames",
  "preflight",
  "cache",
  "manual",
  "upstream",
  "queue",
]);
const pointFields = new Set(["seq", "at"]);
type Location = { start: number; keys: Map<string, number> };

// JSON.parse first checks grammar. Retain source lines, duplicate decoded keys
// and integer spelling before trusting its lossy numeric/object conversion.
// A flat attachment has one root object and at most 2048 flat frame objects.
function readAttachment(source: string) {
  bounded(source, maxTimingBytes);
  const text = source.replace(/^\uFEFF/, "");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    const line = error instanceof SyntaxError && error.message.match(/\bline (\d+) column \d+\b/);
    throw new TimingFault(line ? Number(line[1]) : 1);
  }
  if (!object(data)) throw new TimingFault(1);
  const locations: Location[] = [];
  let depth = 0,
    line = 1;
  for (const m of text.matchAll(/"(?:\\.|[^"\\])*"|[{}]|\r\n?|\n|-?\d[\d.eE+-]*/gu)) {
    const token = m[0];
    if (token === "{") {
      if (++depth > 2) throw new TimingFault(line);
      if (locations.length > 2048) throw new TimingFault(line, "size");
      locations.push({ start: line, keys: new Map() });
    } else if (token === "}") depth--;
    else if (token[0] === '"') {
      let i = m.index + token.length;
      while (i < text.length && /[ \r\n\t]/.test(text[i])) i++;
      if (text[i] !== ":") continue;
      const key = JSON.parse(token) as string;
      const location = depth === 1 ? locations[0] : locations[locations.length - 1];
      if (!(depth === 1 ? fields : pointFields).has(key) || location.keys.has(key)) throw new TimingFault(line);
      location.keys.set(key, line);
    } else if (token[0] === "\n" || token[0] === "\r") line++;
    else if (!/^\d+$/.test(token) || Number(token) > limit) throw new TimingFault(line, "clock");
  }
  const [header, ...points] = locations;
  function at(key: string) {
    return header.keys.get(key) ?? header.start;
  }
  if (data.format !== timingFormat) throw new TimingFault(at("format"));
  if (data.unit !== "ms") throw new TimingFault(at("unit"));
  if (!Array.isArray(data.frames)) throw new TimingFault(at("frames"));
  if (data.frames.length > 2048) throw new TimingFault(at("frames"), "size");
  return { data, frames: data.frames as unknown[], at, points };
}

function checkedFrames({ preview: { result, protocol }, frames }: ReturnType<typeof decodeStream>) {
  if (result.status === "conflict") throw new TimingFault(result.issueLine ?? 1, "stream");
  if (
    (result.status === "error" ||
      (protocol === "ollama" && (result.status === "truncated" || result.status === "refused"))) &&
    frames.some((f) => f.line > (result.issueLine ?? 0) && f.data !== "[DONE]")
  )
    throw new TimingFault(result.issueLine ?? 1, "stream");
  return frames;
}

// Decode once for all three views. Drop the original frames immediately after indexing.
export async function timedStream(raw: string) {
  const decoded = decodeStream(raw);
  const base = { preview: decoded.preview, stats: nativeStats(decoded) };
  try {
    const index = indexStream(checkedFrames(decoded));
    const digest = await timingDigest(raw);
    return {
      ...base,
      preview: { ...base.preview, logDigest: digest },
      parse: readTiming.bind(null, digest, index),
    };
  } catch (e) {
    return { ...base, unavailable: e instanceof TimingFault ? e : new TimingFault(1, "stream") };
  }
}

function content({ data }: StreamFrame) {
  if (
    data === "[DONE]" ||
    data.error != null ||
    data.type === "error" ||
    data.object === "error" ||
    data.status === "aborted"
  )
    return {};
  if (Array.isArray(data.choices)) {
    const choice = data.choices[0];
    const d = choice?.delta;
    if (choice?.error || d?.tool_calls?.length || d?.function_call || d?.refusal) return {};
    return { text: d?.content, thinking: [d?.reasoning, d?.reasoning_content, d?.thinking] };
  }
  if ("done" in data) {
    const msg = object(data.message) ? data.message : undefined;
    const item = msg ?? data;
    if (item.error != null || item.refusal || (Array.isArray(item.tool_calls) && item.tool_calls.length))
      return {};
    return { text: msg ? msg.content : data.response, thinking: [msg ? msg.thinking : data.thinking] };
  }
  if (data.type === "message.delta") return { text: data.content };
  if (data.type === "reasoning.delta") return { thinking: [data.content] };
  return {};
}
const nonblank = (v: unknown) => typeof v === "string" && /[^\s\p{Cc}\p{Cf}]/u.test(v);
function millis(v: unknown, line: number, max = limit) {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0 || v > max) throw new TimingFault(line, "clock");
  return v;
}

// The returned validator is safe to keep while selecting a different file.
// Capture only the digest and indices, never raw frames or private deltas.
function indexStream(records: StreamFrame[]) {
  const marks: Mark[] = [];
  let visible: { index: number; line: number } | undefined;
  let reasoning: typeof visible;
  let id: { value: string; line: number } | undefined;
  for (const [index, record] of records.entries()) {
    const { line, data } = record;
    if (data === "[DONE]") continue;
    for (const item of [data, data.result]) {
      if (!object(item) || item.request_id === undefined) continue;
      if (!clockTag(item.request_id) || (id && id.value !== item.request_id))
        throw new TimingFault(line, "identity");
      id ??= { value: item.request_id, line };
    }
    const { text, thinking } = content(record);
    const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
    const message = object(data.message) ? data.message : data;
    if (data.type === "tool_call.start" || data.type === "tool_call.success") {
      marks.push({ index, line, kind: data.type === "tool_call.start" ? "start" : "finish" });
    } else if (
      choice?.delta?.tool_calls?.length ||
      choice?.delta?.function_call ||
      choice?.finish_reason === "tool_calls" ||
      (Array.isArray(message.tool_calls) && message.tool_calls.length)
    ) {
      if (marks.at(-1)?.kind !== "tool") marks.push({ index, line, kind: "tool" });
    } else if (nonblank(text)) {
      visible ??= { index, line };
      marks.push({ index, line, kind: "text" });
    }
    if (!reasoning && thinking?.some(nonblank)) reasoning = { index, line };
  }
  return { marks, length: records.length, visible, reasoning, id };
}

export async function prepareClock(raw: string): Promise<(attachment: string) => Timing> {
  const hash = await timingDigest(raw);
  try {
    return readTiming.bind(null, hash, indexStream(raw ? checkedFrames(decodeStream(raw)) : []));
  } catch (e) {
    if (e instanceof StreamFault) throw new TimingFault(e.line, "stream");
    throw e;
  }
}

export async function parseTiming(raw: string, attachment: string): Promise<Timing> {
  return (await prepareClock(raw))(attachment);
}

function readTiming(hash: string, index: ReturnType<typeof indexStream>, attachment: string): Timing {
  const { data, frames, at, points } = readAttachment(attachment);
  const { digest, clock, request, cache = "unknown", preflight = false } = data;
  if (!clockTag(clock)) throw new TimingFault(at("clock"), "identity");
  if (!clockTag(request)) throw new TimingFault(at("request"), "identity");
  if (cache !== "unknown" && cache !== "fresh" && cache !== "hit") throw new TimingFault(at("cache"));
  if (
    typeof preflight !== "boolean" ||
    (preflight &&
      (index.length || "sent" in data || "firstByte" in data || "queue" in data || cache !== "unknown"))
  )
    throw new TimingFault(at("preflight"), "clock");
  if (digest !== hash) throw new TimingFault(at("digest"), "digest");
  if (index.id && index.id.value !== request) throw new TimingFault(at("request"), "identity");
  if (index.length !== frames.length)
    throw new TimingFault(points[index.length]?.start ?? at("frames"), "sequence");
  const started = millis(data.started, at("started"));
  const ended = millis(data.ended, at("ended"));
  if (ended < started || ended - started > day) throw new TimingFault(at("ended"), "clock");
  let cursor = started;
  function advance(value: unknown, line: number) {
    const n = millis(value, line);
    if (n < cursor || n > ended) throw new TimingFault(line, "clock");
    return (cursor = n);
  }
  const sent = preflight ? null : advance(data.sent, at("sent"));
  if (!index.length && "firstByte" in data) throw new TimingFault(at("firstByte"), "clock");
  const firstByte = "firstByte" in data ? advance(data.firstByte, at("firstByte")) : null;
  let visible: number | null = null,
    reasoning: number | null = null;
  const times: (number | null)[] = [];
  for (const [i, frame] of frames.entries()) {
    const point = points[i];
    if (!object(frame) || !point || frame.seq !== i + 1)
      throw new TimingFault(point?.keys.get("seq") ?? point?.start ?? at("frames"), "sequence");
    const observed = frame.at === null ? null : advance(frame.at, point.keys.get("at") ?? point.start);
    // Missing time on the first qualifying frame stays unknown, even if a
    // subsequent frame is timed. Never retain the reasoning text itself.
    times.push(observed);
    if (index.visible?.index === i) visible = observed;
    if (index.reasoning?.index === i) reasoning = observed;
  }
  const duration = (key: string) => (key in data ? millis(data[key], at(key), day) : null);
  return {
    digest,
    frameCount: index.length,
    pauses: measurePauses(index.marks, times, firstByte ?? sent ?? started, ended),
    clock,
    request,
    started,
    sent,
    firstByte,
    reasoning,
    reasoningLine: index.reasoning?.line ?? null,
    visible,
    visibleLine: index.visible?.line ?? null,
    ended,
    preflight,
    cache,
    upstream: duration("upstream"),
    manual: duration("manual"),
    queue: duration("queue"),
  };
}

export async function revealText(raw: string, digest: string, line: number) {
  if ((await timingDigest(raw)) !== digest) throw new TimingFault(1, "digest");
  const frame = checkedFrames(decodeStream(raw)).find((f) => f.line === line);
  const value = frame && content(frame).text;
  if (typeof value !== "string" || !nonblank(value)) throw new TimingFault(line, "stream");
  return value;
}
