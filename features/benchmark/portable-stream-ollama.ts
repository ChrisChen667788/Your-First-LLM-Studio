import type { StreamCheck, StreamFrame } from "./portable-stream-types";

type Data = Record<string, unknown>;
const object = (value: unknown): value is Data => typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const truncated = new Set(["length", "max_tokens", "max_output_tokens", "max_length", "context_length_exceeded"]);

// Ollama's native stream is NDJSON for a single invocation. Only the final
// done frame reports usage. Neither a transport sentinel nor a usage field
// establishes completion. Do not merge two invocations in the same file.
export function ollamaStream(frames: StreamFrame[]): StreamCheck {
  const result: StreamCheck = { status: "interrupted", text: "", reasoning: 0, chunks: 0 };
  const fail = (status: StreamCheck["status"], issueLine: number): StreamCheck => ({ ...result, status, issueLine });
  const identifiers = new Map<string, string>();
  let mode: "generate" | "chat" | undefined;
  let tool: number | undefined, thought: number | undefined;
  for (const [index, { line, data: d, event }] of frames.entries()) {
    if (d === "[DONE]" || event !== undefined) return fail("conflict", line);
    if (d.error != null) return fail("error", line);
    if (
      typeof d.done !== "boolean" ||
      ["choices", "output", "delta", "finish_reason", "content", "role"].some((k) => k in d)
    )
      return fail("conflict", line);
    for (const key of ["request_id", "response_id", "custom_id", "scope", "side", "batch"]) {
      const value = d[key];
      if (value === undefined) continue;
      if (
        typeof value !== "string" ||
        !value.trim() ||
        value.length > 512 ||
        (identifiers.has(key) && identifiers.get(key) !== value)
      )
        return fail("conflict", line);
      identifiers.set(key, value);
    }
    if (d.model !== undefined) {
      if (
        typeof d.model !== "string" ||
        !d.model.trim() ||
        d.model.trim() !== d.model ||
        d.model.length > 256 ||
        /[\p{Cc}\p{Cf}]/u.test(d.model) ||
        (result.model && result.model !== d.model)
      )
        return fail("conflict", line);
      result.model = d.model;
    }
    const reason = d.done_reason;
    if (reason !== undefined && (typeof reason !== "string" || (!d.done && reason !== "")))
      return fail("conflict", line);
    const chat = "message" in d;
    const generate = "response" in d || "thinking" in d;
    if (chat && generate) return fail("conflict", line);
    const current = chat ? "chat" : generate ? "generate" : undefined;
    if ((current && mode && current !== mode) || (!current && !d.done)) return fail("conflict", line);
    mode ??= current;
    const payload = chat ? d.message : d;
    if (
      !object(payload) ||
      (chat &&
        ((payload.role !== undefined && payload.role !== "assistant") || "tool_calls" in d || "response" in payload))
    )
      return fail("conflict", line);
    if ("delta" in payload || "choices" in payload || "function_call" in payload || "reasoning_content" in payload)
      return fail("conflict", line);
    if (payload.error != null) return fail("error", line);
    const answer = chat ? payload.content : d.response;
    if (answer !== undefined && typeof answer !== "string") return fail("conflict", line);
    if (payload.thinking !== undefined && typeof payload.thinking !== "string") return fail("conflict", line);
    if (payload.tool_calls !== undefined && !Array.isArray(payload.tool_calls)) return fail("conflict", line);
    if (Array.isArray(payload.tool_calls) && payload.tool_calls.length) tool ??= line;
    if (payload.refusal || d.refusal) return fail("refused", line);
    if (!d.done && answer === undefined && !payload.thinking && !payload.tool_calls) return fail("conflict", line);
    const input = d.prompt_eval_count,
      output = d.eval_count,
      cached = d.prompt_eval_cached_count;
    if (
      [input, output, cached].some((value) => value !== undefined && (!d.done || !count(value))) ||
      (count(input) && count(cached) && cached > input)
    )
      return fail("conflict", line);

    if (payload.thinking) {
      thought ??= line;
      result.reasoning++;
    }
    if (answer) {
      result.text += answer;
      result.chunks++;
    }
    if (d.truncated === true && !d.done) return fail("truncated", line);
    if (!d.done) continue;

    if (index !== frames.length - 1) return fail("conflict", frames[index + 1].line);
    if (count(input)) result.input = input;
    if (count(output)) result.output = output;
    if (d.truncated === true || (reason && truncated.has(reason))) return fail("truncated", line);
    if (reason === "error") return fail("error", line);
    if (reason === "content_filter" || reason === "refusal") return fail("refused", line);
    if (tool || reason === "tool_calls") return fail("tool", tool ?? line);
    if (reason !== undefined && reason !== "stop") return fail("interrupted", line);
    if (!result.text.trim()) return thought ? fail("reasoning", thought) : fail("empty", line);
    return { ...result, status: "complete" };
  }
  return fail("interrupted", frames.at(-1)?.line ?? 1);
}
