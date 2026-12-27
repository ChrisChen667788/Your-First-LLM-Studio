import { ProviderResponseError } from "@/lib/agent/provider-response";
import type { AgentUsage } from "@/lib/agent/types";
import { normalizeAgentUsage } from "@/lib/agent/usage";

// Same delimiters as the MLX gateway. Keep only the partial delimiter between
// events, so a split "<thi" cannot produce a visible time or leak reasoning.
const hidden = new Map([
  ["<think>", "</think>"], ["<thinking>", "</thinking>"], ["<|channel>thought", "<channel|>"],
]);
const markers = [...hidden.keys(), ...hidden.values()];
const markerLength = Math.max(...markers.map(t => t.length));
const terminalReasons = new Set(["stop", "length", "max_tokens", "content_filter", "end_turn", "stop_sequence", "eos", "eos_token"]);

function visibleAnswer(onReasoning?:()=>void, strictPrefix=false) {
  let hasAnswer=false;
  let pending = "";
  // A nested close must not expose the rest of an outer thought span.
  const closing: string[] = [];
  return (segment: string, final = false, finishReason?: string) => {
    const text = pending + segment;
    pending = "";
    let cursor = 0, visible = "";
    for (const match of text.matchAll(/<\/?think(?:ing)?>|<\|channel>thought|<channel\|>/g)) {
      const tag = match[0];
      if (!closing.length) visible += text.slice(cursor, match.index);
      const end = hidden.get(tag);
      if (end) {
        // Removing an embedded span could join unrelated digits into a correct answer.
        if (strictPrefix && !closing.length && (hasAnswer || visible.trim()))
          throw new ProviderResponseError("Reasoning interrupted a visible answer.", "shape");
        if (closing.length >= 64) throw new ProviderResponseError("Too many nested reasoning markers.", "shape");
        onReasoning?.();
        closing.push(end);
      } else if (closing.at(-1) === tag) closing.pop();
      else if (strictPrefix) throw new ProviderResponseError("Unmatched reasoning marker.", "shape");
      cursor = match.index! + tag.length;
    }
    let tail = text.slice(cursor);
    const suffix = tail.slice(-markerLength);
    const start = suffix.lastIndexOf("<");
    if (!final && start >= 0 && markers.some(tag => tag.startsWith(suffix.slice(start)))) {
      pending = suffix.slice(start);
      tail = tail.slice(0, -pending.length);
    }
    if (final && closing.length && !["length", "max_tokens", "content_filter"].includes(finishReason ?? ""))
      throw new ProviderResponseError("Unterminated reasoning section.", "incomplete");
    const answer=visible + (closing.length ? "" : tail);
    if (strictPrefix && answer.trim()) hasAnswer=true;
    return answer;
  };
}

// The transport owns UTF-8, size limits, cancellation and [DONE]. This state
// belongs to one request and enforces the single chat choice across events.
export function evaluationStream(startedAt: number, onReasoning?:()=>void, strictPrefix=false) {
  const project = visibleAnswer(onReasoning,strictPrefix);
  const parts: string[] = [];
  let actualModel: string | undefined;
  let finishReason: string | undefined;
  let firstDelta: number | null = null, firstVisible: number | null = null;
  let usage: AgentUsage | undefined;
  let received = false;

  function append(segment: string) {
    if (!segment) return;
    if (segment.trim()) firstVisible ??= Date.now() - startedAt;
    parts.push(segment);
  }

  function push(chunk: Record<string, unknown>) {
    received = true;
    if (chunk.model != null) {
      if (typeof chunk.model !== "string" || !chunk.model.trim())
        throw new ProviderResponseError("The stream reported an invalid model identity.", "shape");
      if (actualModel && actualModel !== chunk.model)
        throw new ProviderResponseError("The stream reported conflicting model identities.", "shape");
      actualModel = chunk.model;
    }
    usage = normalizeAgentUsage(chunk.usage, "openai-compatible", usage);
    // Some implementations send a cumulative usage record before [DONE].
    // requestProviderText already validates lane count, index, delta and text.
    const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : undefined;
    if (!choice) {
      if (!chunk.usage || typeof chunk.usage !== "object" || Array.isArray(chunk.usage))
        throw new ProviderResponseError("The stream reported no completion choice or usage.", "shape");
      return;
    }
    if (finishReason) throw new ProviderResponseError("Unexpected completion after the final choice.", "shape");
    const delta = choice.delta ?? {};
    if ([delta.content, delta.reasoning_content, delta.reasoning, delta.thinking].some(v => typeof v === "string" && v))
      firstDelta ??= Date.now() - startedAt;
    if (onReasoning && [delta.reasoning_content,delta.reasoning,delta.thinking].some(v=>typeof v==="string" && v.trim())) onReasoning();
    if (delta.content) append(project(delta.content));
    if (choice.finish_reason != null) {
      if (!terminalReasons.has(choice.finish_reason))
        throw new ProviderResponseError("Invalid or unsuccessful evaluation finish reason.", "shape");
      finishReason = choice.finish_reason;
      append(project("", true, finishReason));
    }
  }

  function finish(response: Response) {
    if (!finishReason) throw new ProviderResponseError("The stream ended without a finish reason.", "incomplete");
    const header = response.headers.get("x-studio-stream-source");
    const source = header === "upstream" || header === "buffered" || header === "non-stream" ? header : "observed";
    const timed = source !== "buffered" && source !== "non-stream";
    return {
      content: parts.join(""), actualModel, finishReason, usage, streamSource: source,
      firstTokenLatencyMs: timed ? firstDelta : null, firstVisibleTokenLatencyMs: timed ? firstVisible : null,
    } as const;
  }

  return {
    push, finish,
    get received() { return received; },
    get started() { return firstDelta !== null || Boolean(finishReason); },
    preview: () => parts.join("").trim().slice(0, 400),
  };
}
