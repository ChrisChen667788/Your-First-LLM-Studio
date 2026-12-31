import { parseArguments } from "./tool-trace";
import type { TraceProblem } from "./tool-trace-types";
import type { RecheckTrace } from "./recheck-types";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";

export type Bag = Record<string, unknown>;
export type Frame = { line: number; data: Bag; event?: string };
export const bag = (v: unknown): v is Bag => !!v && typeof v === "object" && !Array.isArray(v);
export function requireTrace(value: unknown, issue: TraceProblem): asserts value {
  if (!value) throw new Problem(issue);
}
export class Problem {
  constructor(readonly issue: TraceProblem) {}
}
export function identifier(v: unknown) {
  requireTrace(
    typeof v === "string" && !!v.trim() && v === v.trim() && v.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(v),
    "invalid",
  );
  return v;
}
export function name(v: unknown) {
  requireTrace(typeof v === "string" && /^[a-zA-Z0-9._-]{1,128}$/.test(v), "unsupported");
  return v;
}
export function consistent(trace: RecheckTrace, model: unknown) {
  if (model == null) return;
  const v = identifier(model);
  requireTrace(!trace.model || trace.model === v, "mixed");
  trace.model = v;
}
export function equivalent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equivalent(v, b[i]));
  if (!bag(a) || !bag(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equivalent(a[k], b[k]));
}
export function args(v: unknown) {
  const result = typeof v === "string" ? parseArguments(v) : v;
  requireTrace(bag(result), "arguments");
  return result;
}
// No trimming or re-serialization of JSON arguments before the legacy parser
// checks numbers, duplicate keys, surrogate pairs and nesting.
function object(raw: string) {
  const parsed = parseArguments(raw);
  if (parsed) return parsed;
  let count = 0;
  JSON.parse(raw, (_, v) => {
    if (bag(v)) count += Object.keys(v).length;
    return v;
  });
  requireTrace(count === countJsonMembers(raw, true), "duplicate");
  throw new Problem("invalid");
}

// For a single pretty-printed export, retain the physical line at which each
// object opens. For events, every coordinate is the first SSE/NDJSON frame line.
export type Position = (obj: Bag) => number;
export function sourcePositions(raw: string, root: Bag): Position {
  const lines = new WeakMap<Bag, number>();
  const stack: { value: unknown; key: string | number }[] = [];
  let line = 1;
  for (const m of raw.matchAll(/"(?:\\.|[^"\\])*"|\n|[{}\[\],]/gu)) {
    const token = m[0];
    const top = stack.at(-1);
    if (token === "\n") line++;
    else if (token === "{" || token === "[") {
      const value = !top ? root : (top.value as Bag)[top.key];
      if (bag(value)) lines.set(value, line);
      stack.push({ value, key: 0 });
    } else if (token === "}" || token === "]") stack.pop();
    else if (top && token === "," && typeof top.key === "number") top.key++;
    else if (top && token[0] === '"' && bag(top.value)) top.key = JSON.parse(token);
  }
  return (item) => lines.get(item) ?? 1;
}
type Frames = { list: Frame[]; single: boolean; position: Position; sse: boolean; done: boolean };
export function readFrames(raw: string, trace: RecheckTrace): Frames {
  const lines = raw.split("\n", 8194);
  requireTrace(lines.length <= 8192 || (lines.length === 8193 && !lines.at(-1)), "large");
  const first = lines.findIndex((v) => v.trim());
  requireTrace(first !== -1, "invalid");
  const sse = /^(?:event:|data:|id:|retry:|:)/.test(lines[first].trimStart());
  if (!sse) {
    const source = raw.trimStart().startsWith("[") ? '{"messages":' + raw + "}" : raw;
    let single = true;
    try {
      JSON.parse(raw);
    } catch {
      single = false;
    }
    if (single) {
      trace.line = first + 1;
      const data = object(source);
      const position = sourcePositions(source, data);
      trace.line = raw.trimEnd().split("\n").length;
      return { list: [{ line: first + 1, data }], single: true, position, sse, done: false };
    }
  }

  const list: Frame[] = [];
  let done = false;
  function append(input: string, line: number, event?: string) {
    trace.line = line;
    requireTrace(!done, "mixed");
    if (sse && input === "[DONE]") {
      requireTrace(!event || event === "message", "mixed");
      done = true;
      return;
    }
    requireTrace(list.length < 1024, "large");
    const data = object(input);
    requireTrace(!event || event === "message" || event === data.type, "mixed");
    list.push({ data, line, event });
    if (list.length === 1) trace.kind = kindOf(data, false, sse);
  }
  if (sse) {
    let parts: { src: string; line: number }[] = [],
      event: string | undefined,
      start = 0;
    for (let i = 0; i <= lines.length; i++) {
      const v = (lines[i] ?? "").trimStart();
      if (!v) {
        if (!parts.length) requireTrace(!event, "incomplete");
        else if (
          parts.length > 1 &&
          !event &&
          parts.every((p) => p.src === "[DONE]" || (p.src.startsWith("{") && p.src.endsWith("}")))
        ) {
          for (const p of parts) append(p.src, p.line);
        } else
          append(
            parts
              .map((p) => p.src)
              .join("\n")
              .trim(),
            start,
            event,
          );
        parts = [];
        start = 0;
        event = undefined;
        continue;
      }
      if (v.startsWith(":") || /^(?:id:|retry: *\d+$)/.test(v)) continue;
      start ||= i + 1;
      trace.line = start;
      if (v.startsWith("event:") && !event && v.slice(6).trim()) event = v.slice(6).trim();
      else if (v.startsWith("data:")) parts.push({ src: v.slice(5).trim(), line: i + 1 });
      else throw new Problem("mixed");
    }
  } else {
    for (const [i, v] of lines.entries()) if (v.trim()) append(v, i + 1);
  }
  requireTrace(list.length, "incomplete");
  return { list, single: false, sse, done, position: () => trace.line };
}
export function kindOf(data: Bag, single: boolean, sse: boolean): RecheckTrace["kind"] {
  if (Array.isArray(data.messages) || data.role != null) return "messages";
  if (Array.isArray(data.choices)) return sse ? "sse" : "chat";
  if (data.object === "response" || (typeof data.type === "string" && data.type.startsWith("response.")))
    return "responses";
  if (data.type === "chat.start" || ("model_instance_id" in data && "output" in data)) return "lmstudio";
  if ("done" in data || "message" in data) return single ? "ollama" : "ndjson";
  return "unknown";
}
export function visible(text: string) {
  // A tagged reasoning-only answer is not a completed turn. Never interpret
  // prose that resembles a function call as structured invocation data.
  if (!/^\s*<think>/i.test(text)) return text.trim() ? text : undefined;
  const end = text.toLowerCase().lastIndexOf("</think>");
  const tail = end < 0 ? "" : text.slice(end + 8);
  return tail.trim() ? tail : undefined;
}
export function body(value: unknown, type: "text" | "output_text" = "text") {
  if (typeof value === "string") return value;
  if (value == null) return "";
  requireTrace(Array.isArray(value), "unsupported");
  return value
    .map((part) => {
      requireTrace(bag(part) && part.type === type && typeof part.text === "string", "unsupported");
      return part.text;
    })
    .join("");
}
export function resultValue(v: unknown) {
  if (typeof v !== "string") return v;
  const raw = v.trim();
  if (!raw.startsWith("{") && !raw.startsWith("[")) return v;
  const decoded = parseArguments('{"value":' + raw + "}");
  if (decoded && Object.keys(decoded).length === 1) return decoded.value;
  // Invalid or conflicting JSON is never coerced to a successful object.
  return v;
}
