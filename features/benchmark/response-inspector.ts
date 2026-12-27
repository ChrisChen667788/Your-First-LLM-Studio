import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";

export const RESPONSE_LIMIT_BYTES = 128 * 1024;

export type ResponseProblem =
  "invalid" | "duplicate" | "large" | "unsupported" | "ambiguous" | "mixed" | "upstream" | "incomplete";
export type ResponseKind = "chat" | "ollama" | "lmstudio" | "sse" | "ndjson";
export type ResponseBody = "text" | "thinking" | "empty" | "refusal" | "tool";
export type ResponseFinish = "stop" | "length" | "filter" | "tool" | "missing" | "other";
export type ResponseInspection =
  | { ok: false; problem: ResponseProblem }
  | {
      ok: true;
      kind: ResponseKind;
      body: ResponseBody;
      finish: ResponseFinish;
      delivered: boolean;
      hasText: boolean;
      hasThinking: boolean;
      usage: "missing" | "invalid" | "reported";
      outputTokens: number | null;
      reasoningTokens: number | null;
    };

type Bag = Record<string, unknown>;
const object = (v: unknown): v is Bag => typeof v === "object" && v !== null && !Array.isArray(v);
const malformed = /[\uD800-\uDFFF]/u;
const MAX_EVENTS = 1024;

class Problem {
  constructor(readonly code: ResponseProblem) {}
}
function need(valid: unknown, problem: ResponseProblem): asserts valid {
  if (!valid) throw new Problem(problem);
}
function decode(raw: string): Bag {
  const parsed: unknown = JSON.parse(raw);
  need(object(parsed), "unsupported");
  let keys = 0;
  function walk(v: unknown, depth: number) {
    need(depth <= 32, "large");
    if (typeof v === "string") need(!malformed.test(v), "invalid");
    else if (Array.isArray(v)) for (const item of v) walk(item, depth + 1);
    else if (object(v))
      for (const [k, item] of Object.entries(v)) {
        need(!malformed.test(k), "invalid");
        keys++;
        walk(item, depth + 1);
      }
  }
  walk(parsed, 0);
  need(keys === countJsonMembers(raw, true), "duplicate");
  need(parsed.error == null && parsed.type !== "error", "upstream");
  return parsed;
}

// Reject spellings which JSON.parse might otherwise silently round into a
// plausible count. Content strings, including embedded JSON, are skipped.
function ambiguousCount(raw: string) {
  for (const [, key, num] of raw.matchAll(/("(?:[^"\\]|\\.)*")\s*(?::\s*([0-9.eE+-]+))?/gu)) {
    if (
      num &&
      !/^(0|[1-9]\d*)$/.test(num) &&
      [
        "completion_tokens",
        "reasoning_tokens",
        "eval_count",
        "total_output_tokens",
        "reasoning_output_tokens",
      ].includes(JSON.parse(key))
    )
      return true;
  }
  return false;
}
function present(v: unknown) {
  if (v == null) return false;
  need(typeof v === "string", "unsupported");
  return !!v.trim();
}
function reason(value: unknown): ResponseFinish {
  if (value == null || value === "") return "missing";
  need(typeof value === "string", "invalid");
  switch (value) {
    case "stop":
    case "eos":
    case "end_turn":
      return "stop";
    case "length":
    case "max_tokens":
    case "max_output_tokens":
      return "length";
    case "content_filter":
    case "safety":
      return "filter";
    case "tool_calls":
    case "function_call":
      return "tool";
    case "error":
      throw new Problem("upstream");
    default:
      return "other";
  }
}

class Evidence {
  text = false;
  thinking = false;
  refusal = false;
  tool = false;
  finish: ResponseFinish = "missing";
  output: number | null = null;
  reasoning: number | null = null;
  invalid = false;
  private identifiers = new Map<string, string>();

  frame(raw: string) {
    const value = decode(raw);
    if (ambiguousCount(raw)) this.invalid = true;
    this.identity(value);
    return value;
  }
  identity(value: Bag) {
    for (const k of ["id", "model", "model_instance_id", "response_id"]) {
      const id = value[k];
      if (id == null) continue;
      need(typeof id === "string" && id.trim(), "invalid");
      need(!this.identifiers.has(k) || this.identifiers.get(k) === id, "mixed");
      this.identifiers.set(k, id);
    }
  }
  counts(output: unknown, reasoning: unknown) {
    for (const [key, n] of [
      ["output", output],
      ["reasoning", reasoning],
    ] as const) {
      if (n === undefined) continue;
      if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || (this[key] != null && this[key] !== n))
        this.invalid = true;
      else this[key] = n;
    }
  }
  chatUsage(usage: unknown) {
    if (usage == null) return;
    if (!object(usage)) {
      this.invalid = true;
      return;
    }
    const details = usage.completion_tokens_details;
    if (details != null && !object(details)) this.invalid = true;
    this.counts(usage.completion_tokens, object(details) ? details.reasoning_tokens : undefined);
  }
  message(m: unknown) {
    need(object(m), "unsupported");
    need(m.role == null || m.role === "assistant", "unsupported");
    // Only actual provider fields qualify. Never strip or inspect markers
    // inside textual content, and never retain their contents in the result.
    for (const key of ["reasoning", "reasoning_content", "thinking"]) if (present(m[key])) this.thinking = true;
    if (present(m.refusal)) this.refusal = true;
    if (m.function_call != null) {
      need(object(m.function_call), "unsupported");
      this.tool = true;
    }
    if (m.tool_calls != null) {
      need(Array.isArray(m.tool_calls) && m.tool_calls.every(object), "unsupported");
      if (m.tool_calls.length) this.tool = true;
    }
    if (Array.isArray(m.content)) {
      for (const part of m.content) {
        need(object(part), "unsupported");
        if (part.type === "refusal") this.refusal = true;
        else {
          need(part.type === "text" || part.type === "output_text", "unsupported");
          if (present(part.text)) this.text = true;
        }
      }
    } else if (present(m.content)) this.text = true;
  }
  result(kind: ResponseKind): ResponseInspection {
    const body = this.refusal
      ? "refusal"
      : this.tool || this.finish === "tool"
        ? "tool"
        : this.text
          ? "text"
          : this.thinking
            ? "thinking"
            : "empty";
    const invalid = this.invalid || (this.output !== null && this.reasoning !== null && this.reasoning > this.output);
    return {
      ok: true,
      kind,
      body,
      finish: this.finish,
      delivered: body === "text" && this.finish === "stop",
      hasText: this.text,
      hasThinking: this.thinking,
      usage: invalid ? "invalid" : this.output === null && this.reasoning === null ? "missing" : "reported",
      outputTokens: invalid ? null : this.output,
      reasoningTokens: invalid ? null : this.reasoning,
    };
  }
}

function chat(d: Bag, e: Evidence, stream: boolean) {
  need(Array.isArray(d.choices), "unsupported");
  need(
    d.output === undefined && d.done === undefined && d.message === undefined && d.response === undefined,
    "mixed",
  );
  need(d.choices.length === 1, "ambiguous");
  const c = d.choices[0];
  need(object(c), "invalid");
  need(c.index == null || c.index === 0, "ambiguous");
  need(!(c.delta != null && c.message != null), "mixed");
  need(stream ? c.delta != null : c.message != null, "unsupported");
  e.message(stream ? c.delta : c.message);
  e.finish = reason(c.finish_reason);
  e.chatUsage(d.usage);
}

function native(d: Bag, e: Evidence) {
  need(
    Array.isArray(d.output) && typeof d.model_instance_id === "string" && d.model_instance_id.trim(),
    "unsupported",
  );
  need(
    d.choices === undefined && d.done === undefined && d.message === undefined && d.response === undefined,
    "mixed",
  );
  need(d.error == null, "upstream");
  for (const item of d.output) {
    need(object(item), "invalid");
    switch (item.type) {
      case "message":
        if (present(item.content)) e.text = true;
        break;
      case "reasoning":
        if (present(item.content)) e.thinking = true;
        break;
      case "tool_call":
      case "invalid_tool_call":
        e.tool = true;
        break;
      case "refusal":
        e.refusal = true;
        break;
      case "error":
        throw new Problem("upstream");
      default:
        throw new Problem("unsupported");
    }
  }
  if (object(d.stats)) {
    e.counts(d.stats.total_output_tokens, d.stats.reasoning_output_tokens);
  } else if (d.stats != null) e.invalid = true;
  e.finish = reason(d.finish_reason ?? d.stop_reason);
}

function ollama(frames: Bag[], e: Evidence) {
  let done = false,
    seen = false;
  let endpoint: "chat" | "generate" | undefined;
  for (const item of frames) {
    need(!done && item.choices === undefined && item.output === undefined, "mixed");
    need(typeof item.done === "boolean", "incomplete");
    need(item.done || item.done_reason == null || item.done_reason === "", "mixed");
    if (item.message != null) {
      need(endpoint !== "generate" && item.thinking == null, "mixed");
      endpoint = "chat";
      e.message(item.message);
      seen = true;
    } else if (item.response != null || item.thinking != null) {
      need(endpoint !== "chat", "mixed");
      endpoint = "generate";
      if (present(item.thinking)) e.thinking = true;
      if (present(item.response)) e.text = true;
      seen = true;
    } else need(item.done && seen, "unsupported");
    need(item.message == null || item.response == null, "mixed");
    done = item.done;
    e.counts(item.eval_count, undefined);
    if (done) e.finish = reason(item.done_reason);
  }
  need(done, "incomplete");
  return e.result(frames.length === 1 ? "ollama" : "ndjson");
}

function events(raw: string) {
  const frames: string[] = [];
  for (const block of raw.split(/\n[\t ]*\n+/)) {
    const data: string[] = [];
    for (const line of block.split("\n")) {
      need(!/^event:\s*error\s*$/i.test(line), "upstream");
      if (!line.trim() || line.startsWith(":") || /^(event|id|retry):/.test(line)) continue;
      need(line.startsWith("data:"), "mixed");
      data.push(line.slice(5).trimStart());
    }
    if (!data.length) continue;
    if (
      data.length > 1 &&
      data.every((d) => d.trim() === "[DONE]" || (d.startsWith("{") && d.trimEnd().endsWith("}")))
    ) {
      for (const line of data) frames.push(line.trim());
    } else frames.push(data.join("\n").trim());
    need(frames.length <= MAX_EVENTS, "large");
  }
  return frames;
}

function sse(raw: string, e: Evidence) {
  const frames = events(raw);
  let ended = false,
    seen = false,
    hasUsageFrame = false,
    lm = false;
  for (const rawFrame of frames) {
    need(!ended, "mixed");
    if (rawFrame === "[DONE]") {
      need(!lm && seen, "mixed");
      ended = true;
      continue;
    }
    const d = e.frame(rawFrame);
    if (d.type === "chat.start") {
      need(!seen && !lm && d.choices === undefined && d.done === undefined && d.output === undefined, "mixed");
      lm = true;
      continue;
    }
    if (lm) {
      need(d.choices === undefined && d.done === undefined, "mixed");
      if (d.type === "chat.end") {
        need(object(d.result), "incomplete");
        e.identity(d.result);
        native(d.result, e);
        ended = true;
        seen = true;
      } else
        need(
          typeof d.type === "string" &&
            /^(?:model_load|prompt_processing|reasoning|tool_call|message)\.(?:start|delta|progress|arguments|failure|success|end)$/.test(
              d.type,
            ),
          "unsupported",
        );
      continue;
    }
    if (Array.isArray(d.choices) && d.choices.length === 0 && d.usage != null) {
      need(
        seen &&
          e.finish !== "missing" &&
          !hasUsageFrame &&
          d.done === undefined &&
          d.output === undefined &&
          d.message === undefined &&
          d.response === undefined,
        "mixed",
      );
      e.chatUsage(d.usage);
      hasUsageFrame = true;
      continue;
    }
    need(e.finish === "missing" && !hasUsageFrame, "mixed");
    chat(d, e, true);
    seen = true;
  }
  need(ended && seen, "incomplete");
  return e.result("sse");
}

export function inspectResponse(raw: string): ResponseInspection {
  try {
    need(typeof raw === "string" && !malformed.test(raw), "invalid");
    need(raw.length <= RESPONSE_LIMIT_BYTES && new TextEncoder().encode(raw).length <= RESPONSE_LIMIT_BYTES, "large");
    raw = raw.trim().replace(/\r\n?/g, "\n");
    need(raw, "invalid");
    const evidence = new Evidence();
    if (/^(?:data:|event:|id:|retry:|:)/.test(raw)) return sse(raw, evidence);
    let one: Bag;
    try {
      one = evidence.frame(raw);
    } catch (error) {
      if (!(error instanceof SyntaxError) || !raw.includes("\n")) throw error;
      const lines = raw.split("\n").filter((line) => line.trim());
      need(lines.length <= MAX_EVENTS, "large");
      return ollama(
        lines.map((line) => evidence.frame(line)),
        evidence,
      );
    }
    if (one.choices !== undefined) {
      chat(one, evidence, false);
      return evidence.result("chat");
    }
    if (one.output !== undefined) {
      native(one, evidence);
      return evidence.result("lmstudio");
    }
    if (one.done !== undefined || one.message !== undefined || one.response !== undefined)
      return ollama([one], evidence);
    throw new Problem("unsupported");
  } catch (e) {
    return { ok: false, problem: e instanceof Problem ? e.code : "invalid" };
  }
}
