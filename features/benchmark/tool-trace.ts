import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import type { ToolTrace, TraceProblem, TraceCall } from "./tool-trace-types";

const maxBytes = 128 * 1024;
const maxEvents = 1024;
const maxCalls = 32;
type Bag = Record<string, unknown>;
const badText = /[\uD800-\uDFFF]/u;
const namePattern = /^[a-zA-Z0-9._-]{1,128}$/;
const object = (v: unknown): v is Bag => !!v && typeof v === "object" && !Array.isArray(v);

class TraceFailure {
  constructor(readonly problem: TraceProblem) {}
}
function need(value: unknown, problem: TraceProblem): asserts value {
  if (!value) throw new TraceFailure(problem);
}
function bounded(raw: string) {
  need(typeof raw === "string", "invalid");
  need(raw.length <= maxBytes && new TextEncoder().encode(raw).length <= maxBytes, "large");
  need(!badText.test(raw), "invalid");
}

// JSON.parse keeps the final occurrence of a duplicate key. Count all syntactic
// members, including escaped names hidden in nested arrays, before trusting it.
function inspect(value: unknown, depth: number, limit: number, issue: TraceProblem): number {
  need(depth <= limit, "large");
  if (typeof value === "number")
    need(Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)), issue);
  if (typeof value === "string") need(!badText.test(value), issue);
  let members = 0;
  if (Array.isArray(value)) {
    for (const v of value) members += inspect(v, depth + 1, limit, issue);
  } else if (object(value)) {
    for (const name of Object.keys(value)) {
      need(!badText.test(name), issue);
      members += 1 + inspect(value[name], depth + 1, limit, issue);
    }
  }
  return members;
}
// Reject numbers that change value when JSON.parse rounds them. Decimal
// spellings such as 10e-1 and 1.00 remain equivalent. Quoted values (e.g.
// identifiers or textual amounts) are never interpreted as numbers here.
function decimalKey(token: string) {
  const [m, exponent = "0"] = token.replace(/^-/, "").split(/[eE]/);
  const [whole, fraction = ""] = m.split(".");
  const digits = (whole + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  let end = digits.length;
  while (digits[end - 1] === "0") end--;
  return digits.slice(0, end) + "e" + (Number(exponent) + digits.length - end - fraction.length);
}
function decode(raw: string, issue: TraceProblem) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TraceFailure(issue);
  }
  // Outer response envelopes get a little headroom. Native argument objects
  // are checked again relative to their own root, as are string arguments.
  const count = inspect(parsed, 0, issue === "arguments" ? 32 : 40, issue);
  need(count === countJsonMembers(raw, true), "duplicate");
  for (const [token] of raw.matchAll(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gu)) {
    if (token[0] !== '"' && /[.eE]/.test(token)) {
      need(decimalKey(token) === decimalKey(String(Number(token))), issue);
    }
  }
  return parsed;
}
function argumentsObject(value: unknown) {
  if (typeof value === "string") value = decode(value, "arguments");
  need(object(value), "arguments");
  inspect(value, 0, 32, "arguments");
  return value;
}
export function parseArguments(raw: string): Bag | null {
  try {
    bounded(raw);
    const result = decode(raw, "arguments");
    return object(result) ? result : null;
  } catch {
    return null;
  }
}

function messageText(message: Bag) {
  need(message.role == null || message.role === "assistant", "unsupported");
  need(message.function_call == null, "unsupported");
  const { content } = message;
  if (content == null) return false;
  if (typeof content === "string") return content.trim().length > 0;
  need(Array.isArray(content), "unsupported");
  let visible = false;
  for (const part of content) {
    need(object(part) && part.type === "text" && typeof part.text === "string", "unsupported");
    if (part.text.trim()) visible = true;
  }
  return visible;
}
function callDetails(call: unknown) {
  need(object(call) && (call.type == null || call.type === "function") && object(call.function), "unsupported");
  return call.function;
}
function callName(value: unknown): string {
  need(typeof value === "string" && namePattern.test(value), "unsupported");
  return value;
}
function callArray(value: unknown): unknown[] {
  if (value == null) return [];
  need(Array.isArray(value), "unsupported");
  need(value.length <= maxCalls, "large");
  return value;
}
function readMessage(message: unknown, calls: TraceCall[], ids: Set<string>) {
  need(object(message), "unsupported");
  const visible = messageText(message);
  const list = callArray(message.tool_calls);
  need(calls.length + list.length <= maxCalls, "large");
  for (const entry of list) {
    const f = callDetails(entry);
    if (object(entry) && entry.id != null) {
      need(typeof entry.id === "string" && entry.id.length > 0 && !ids.has(entry.id), "ambiguous");
      ids.add(entry.id);
    }
    calls.push({ name: callName(f.name), args: argumentsObject(f.arguments) });
  }
  return visible;
}
function response(value: unknown) {
  need(object(value), "unsupported");
  need(value.error == null, "upstream");
  need(
    !(Object.hasOwn(value, "choices") && (Object.hasOwn(value, "message") || Object.hasOwn(value, "done"))),
    "mixed",
  );
  return value;
}
function choiceFrom(d: Bag) {
  need(Array.isArray(d.choices), "unsupported");
  need(d.choices.length <= 1, "ambiguous");
  const c: unknown = d.choices[0];
  need(object(c), "incomplete");
  need(c.index == null || c.index === 0, "ambiguous");
  return c;
}
function complete(reason: unknown, count: number) {
  need(reason === "stop" || (reason === "tool_calls" && count > 0), "incomplete");
}
function finalChat(d: Bag): ToolTrace {
  const c = choiceFrom(d);
  need(c.delta == null, "incomplete");
  const calls: TraceCall[] = [];
  const text = readMessage(c.message, calls, new Set());
  need(
    object(c.message) && (Object.hasOwn(c.message, "content") || Object.hasOwn(c.message, "tool_calls")),
    "unsupported",
  );
  complete(c.finish_reason, calls.length);
  need(text || calls.length, "incomplete");
  return { ok: true, kind: "chat", calls, text };
}
function identities() {
  const previous = new Map<string, string>();
  return (d: Bag) => {
    for (const key of ["id", "model"]) {
      const v = d[key];
      if (v == null) continue;
      need(typeof v === "string" && v.trim(), "invalid");
      need(!previous.has(key) || previous.get(key) === v, "mixed");
      previous.set(key, v);
    }
  };
}

function ollama(lines: Bag[]): ToolTrace {
  const same = identities();
  const calls: TraceCall[] = [],
    ids = new Set<string>();
  let text = false,
    done = false,
    hasMessage = false;
  for (const line of lines) {
    need(!done && line.choices == null, "mixed");
    same(line);
    need(typeof line.done === "boolean", "incomplete");
    if (line.message != null) {
      text = readMessage(line.message, calls, ids) || text;
      if (
        object(line.message) &&
        (Object.hasOwn(line.message, "content") || Object.hasOwn(line.message, "tool_calls"))
      )
        hasMessage = true;
    } else need(line.done && hasMessage, "unsupported");
    done = line.done;
    if (line.done_reason != null && line.done_reason !== "")
      need(done && line.done_reason === "stop", "incomplete");
  }
  need(done, "incomplete");
  need(hasMessage, "unsupported");
  need(text || calls.length, "incomplete");
  return { ok: true, kind: lines.length === 1 ? "ollama" : "ndjson", calls, text };
}

// SSE data may occupy several physical lines. Join according to the event
// protocol. Event ids are transport ids, not Chat Completions response ids.
function events(raw: string) {
  const blocks = raw.split(/\n[ \t]*\n/);
  const list: string[] = [];
  for (const block of blocks) {
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (!line || line.startsWith(":") || /^(event|id|retry):/.test(line)) continue;
      need(line.startsWith("data:"), "mixed");
      data.push(line.slice(5).trimStart());
    }
    if (!data.length) continue;
    // Plain-text exports sometimes drop empty lines between complete frames.
    // Split only when every line is a self-contained object or [DONE].
    if (data.length > 1 && data.every((s) => s === "[DONE]" || (s.startsWith("{") && s.endsWith("}"))))
      list.push(...data);
    else list.push(data.join("\n").trim());
    need(list.length <= maxEvents, "large");
  }
  return list;
}
type Fragment = { id?: string; name?: string; chunks: string[] };
function merge(entry: unknown, fragments: Map<number, Fragment>) {
  need(object(entry), "unsupported");
  const index = entry.index;
  need(typeof index === "number" && Number.isSafeInteger(index) && index >= 0, "ambiguous");
  need(index < maxCalls, "large");
  const fragment: Fragment = fragments.get(index) ?? { chunks: [] };
  const fn = callDetails(entry);
  if (entry.id != null) {
    need(typeof entry.id === "string" && entry.id.length > 0, "invalid");
    need(!fragment.id || fragment.id === entry.id, "mixed");
    for (const [otherIndex, item] of fragments) need(otherIndex === index || item.id !== entry.id, "ambiguous");
    fragment.id = entry.id;
  }
  if (fn.name != null) {
    const name = callName(fn.name);
    need(!fragment.name || fragment.name === name, "mixed");
    fragment.name = name;
  }
  if (fn.arguments != null) {
    need(typeof fn.arguments === "string", "arguments");
    fragment.chunks.push(fn.arguments);
  }
  fragments.set(index, fragment);
}
function streamed(raw: string): ToolTrace {
  const same = identities();
  const fragments = new Map<number, Fragment>();
  let done = false,
    finished = false,
    text = false,
    hasDelta = false;
  for (const event of events(raw)) {
    need(!done, "mixed");
    if (event === "[DONE]") {
      done = true;
      continue;
    }
    const d = response(decode(event, "invalid"));
    same(d);
    if (Array.isArray(d.choices) && !d.choices.length && object(d.usage) && finished) continue;
    need(!finished, "mixed");
    const c = choiceFrom(d);
    need(object(c.delta) && c.message == null, "unsupported");
    text = messageText(c.delta) || text;
    if (c.delta.content != null || c.delta.tool_calls != null) hasDelta = true;
    for (const entry of callArray(c.delta.tool_calls)) merge(entry, fragments);
    if (c.finish_reason != null) {
      complete(c.finish_reason, fragments.size);
      finished = true;
    }
  }
  need(done && finished && hasDelta, "incomplete");
  const calls: TraceCall[] = [];
  for (let i = 0; i < fragments.size; i++) {
    const f = fragments.get(i);
    need(f && f.name, "incomplete");
    calls.push({ name: f.name, args: argumentsObject(f.chunks.join("")) });
  }
  need(text || calls.length, "incomplete");
  return { ok: true, kind: "sse", text, calls };
}

export function parseToolTrace(raw: string): ToolTrace {
  try {
    bounded(raw);
    const input = raw.trim().replace(/\r\n?/g, "\n");
    need(input, "invalid");
    if (/^(?:(?:event|data|id|retry)?:)/.test(input)) return streamed(input);
    let parsed: unknown;
    try {
      parsed = decode(input, "invalid");
    } catch (err) {
      if (!(err instanceof TraceFailure) || err.problem !== "invalid" || !input.includes("\n")) throw err;
      const lines = input.split("\n").filter((line) => line.trim());
      need(lines.length <= maxEvents, "large");
      return ollama(lines.map((line) => response(decode(line, "invalid"))));
    }
    const d = response(parsed);
    if (Object.hasOwn(d, "choices")) return finalChat(d);
    need(Object.hasOwn(d, "message") || Object.hasOwn(d, "done"), "unsupported");
    return ollama([d]);
  } catch (err) {
    return { ok: false, problem: err instanceof TraceFailure ? err.problem : "invalid" };
  }
}
