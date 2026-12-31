import { decodeStream } from "./portable-stream";
import type { StreamFrame } from "./portable-stream-types";

type Bag = Record<string, unknown>;
type Reading = number | null;
type Generation = { fromLine: number; throughLine: number; firstVisible: number | null; beforeTool: boolean };

// Server counters only. No content, identifier, queue histogram or client
// timestamp belongs here. A null reading never contributes a zero sample.
export type NativeStats = {
  protocol: "lm" | "ollama" | "chat" | "unknown";
  invalid: boolean;
  input: Reading;
  cached: Reading;
  prefix: "unknown" | "none" | "partial" | "full" | "invalid";
  fresh: Reading;
  inputRate: Reading;
  output: Reading;
  reasoning: Reading;
  firstTokenSeconds: Reading;
  loadSeconds: Reading;
  generationRate: Reading;
  loadNs: Reading;
  totalNs: Reading;
  promptNs: Reading;
  outputNs: Reading;
  usageLine: number | null;
  generations: Generation[];
};

const bag = (v: unknown): Bag | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Bag) : undefined;
const counter = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function blank(protocol: NativeStats["protocol"]): NativeStats {
  return {
    protocol,
    invalid: false,
    input: null,
    cached: null,
    prefix: "unknown",
    fresh: null,
    inputRate: null,
    output: null,
    reasoning: null,
    firstTokenSeconds: null,
    loadSeconds: null,
    generationRate: null,
    loadNs: null,
    totalNs: null,
    promptNs: null,
    outputNs: null,
    usageLine: null,
    generations: [],
  };
}

function read(s: NativeStats, value: unknown, fractional = false): Reading {
  if (value == null) return null;
  if (counter(value)) return value;
  if (fractional && typeof value === "number" && value >= 0 && value <= Number.MAX_SAFE_INTEGER) return value;
  s.invalid = true;
  return null;
}

function split(s: NativeStats, cached: unknown) {
  if (cached == null) return;
  if (!counter(cached) || s.input === null || cached > s.input) {
    s.invalid = true;
    s.prefix = "invalid";
    return;
  }
  s.cached = cached;
  s.fresh = s.input - cached;
  s.prefix = cached === 0 ? "none" : s.fresh === 0 ? "full" : "partial";
}

// A tool may initiate another generation inside the same chat. Keep source
// boundaries; whole-chat counts and rates cannot be allocated across these.
function lmStats(s: NativeStats, frames: StreamFrame[]) {
  let section: Generation | undefined;
  let loads = 0;
  for (const { data, line } of frames) {
    if (data === "[DONE]") break;
    if (data.type === "model_load.end") {
      s.loadSeconds = read(s, data.load_time_seconds, true);
      loads++;
    }
    if (data.type === "tool_call.start") {
      if (section) section.beforeTool = true;
      else s.generations.push({ fromLine: line, throughLine: line, firstVisible: null, beforeTool: true });
      section = undefined;
    }
    if (data.type === "message.start" || data.type === "reasoning.start") {
      if (!section) {
        section = { fromLine: line, throughLine: line, firstVisible: null, beforeTool: false };
        s.generations.push(section);
      }
    }
    if (section && typeof data.type === "string" && /^(?:message|reasoning)\./.test(data.type)) {
      section.throughLine = line;
      if (data.type === "message.delta" && typeof data.content === "string" && data.content.trim())
        section.firstVisible ??= line;
    }
    if (data.type !== "chat.end") continue;
    const usage = bag(bag(data.result)?.stats);
    if (!usage) continue;
    s.usageLine = line;
    s.firstTokenSeconds = read(s, usage.time_to_first_token_seconds, true);
    s.generationRate = read(s, usage.tokens_per_second, true);
    s.reasoning = read(s, usage.reasoning_output_tokens);
    const reported = read(s, usage.model_load_time_seconds, true);
    if (reported !== null && s.loadSeconds !== null && reported !== s.loadSeconds) {
      s.invalid = true;
      s.loadSeconds = null;
    } else s.loadSeconds ??= reported;
  }
  if (loads > 1) {
    s.invalid = true;
    s.loadSeconds = null;
  }
}

function ollamaStats(s: NativeStats, { line, data }: StreamFrame) {
  if (data === "[DONE]" || data.done !== true) return;
  s.usageLine = line;
  split(s, data.prompt_eval_cached_count);
  s.totalNs = read(s, data.total_duration);
  s.loadNs = read(s, data.load_duration);
  s.promptNs = read(s, data.prompt_eval_duration);
  s.outputNs = read(s, data.eval_duration);
  // prompt_eval_duration is for newly processed input. Older logs without
  // a cache counter allow only 0..input, not a measured processing rate.
  if (s.fresh !== null && s.fresh > 0 && s.promptNs !== null && s.promptNs > 0) {
    const rate = s.fresh / (s.promptNs / 1e9);
    if (rate <= Number.MAX_SAFE_INTEGER) s.inputRate = rate;
    else s.invalid = true;
  }
}

function chatStats(s: NativeStats, frames: StreamFrame[]) {
  // Continuous usage and the optional tail are snapshots. Do not add them
  // or splice token details from a different snapshot onto the last one.
  for (let i = frames.length - 1; i >= 0; --i) {
    const { data, line } = frames[i];
    if (data === "[DONE]") continue;
    const usage = bag(data.usage);
    if (!usage) continue;
    s.usageLine = line;
    split(s, bag(usage.prompt_tokens_details)?.cached_tokens);
    const hidden = read(s, bag(usage.completion_tokens_details)?.reasoning_tokens);
    if (hidden !== null && (s.output === null || hidden > s.output)) s.invalid = true;
    else s.reasoning = hidden;
    return;
  }
}

export function nativeStats(raw: string | ReturnType<typeof decodeStream>): NativeStats {
  try {
    const {
      preview: { protocol, result },
      frames,
    } = typeof raw === "string" ? decodeStream(raw) : raw;
    const s = blank(protocol);
    // Do not salvage counters from a different request or beyond a failure.
    if (result.status === "conflict") return { ...s, invalid: true, prefix: "invalid" };

    const trusted = result.status === "error" ? frames.filter((f) => f.line < (result.issueLine ?? 0)) : frames;
    s.input = result.input ?? null;
    s.output = result.output ?? null;
    if (protocol === "lm") lmStats(s, trusted);
    else if (protocol === "chat") chatStats(s, trusted);
    else if (trusted.length) ollamaStats(s, trusted[trusted.length - 1]);
    return s;
  } catch {
    return { ...blank("unknown"), invalid: true };
  }
}
