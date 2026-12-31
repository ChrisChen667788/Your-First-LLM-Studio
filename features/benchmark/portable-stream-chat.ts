import type { StreamCheck, StreamFrame } from "./portable-stream-types";

type Bag = Record<string, unknown>;
const object = (v: unknown): v is Bag => !!v && typeof v === "object" && !Array.isArray(v);
const identity = (v: unknown): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

// vLLM can send continuous usage snapshots, then a separate usage chunk.
// These are cumulative counters; summing snapshots would charge each token again.
function updateUsage(check: StreamCheck, usage: unknown) {
  if (!object(usage)) return false;
  const { prompt_tokens: input, completion_tokens: output, total_tokens: total } = usage;
  if (!count(input) || !count(output) || (total !== undefined && (!count(total) || total !== input + output)))
    return false;
  if ((check.input !== undefined && check.input !== input) || (check.output !== undefined && check.output > output))
    return false;
  check.input = input;
  check.output = output;
  return true;
}

export function chatStream(frames: StreamFrame[]): StreamCheck {
  const check: StreamCheck = { text: "", status: "interrupted", chunks: 0, reasoning: 0 };
  const issue = (line: number, status: StreamCheck["status"] = "conflict"): StreamCheck => ({
    ...check,
    status,
    issueLine: line,
  });
  let id: string | undefined, request: string | undefined, finish: string | undefined;
  let finishAt = 0,
    toolAt = 0,
    refusalAt = 0;
  let done = false,
    usageTail = false,
    started = false;
  for (const { line, data, event } of frames) {
    if (
      event === "error" ||
      (data !== "[DONE]" &&
        (data.error != null ||
          data.object === "error" ||
          data.type === "error" ||
          data.status === "aborted" ||
          data.finish_reason === "abort"))
    )
      return issue(line, "error");
    if (done || (event !== undefined && event !== "message")) return issue(line);
    if (data === "[DONE]") {
      if (!finish) return issue(line, "interrupted");
      done = true;
      continue;
    }
    if (
      (data.object !== undefined && data.object !== "chat.completion.chunk") ||
      "done" in data ||
      "message" in data ||
      "response" in data ||
      "type" in data ||
      "delta" in data ||
      "finish_reason" in data ||
      "tool_calls" in data ||
      "refusal" in data ||
      !identity(data.id) ||
      !identity(data.model) ||
      (id !== undefined && id !== data.id) ||
      (check.model !== undefined && check.model !== data.model)
    )
      return issue(line);
    id = data.id;
    check.model = data.model;
    if (data.request_id !== undefined) {
      if (!identity(data.request_id) || (request !== undefined && request !== data.request_id)) return issue(line);
      request = data.request_id;
    }
    const choices = data.choices;
    if (!Array.isArray(choices) || choices.length > 1) return issue(line);
    if (!choices.length) {
      if (!finish || usageTail || !updateUsage(check, data.usage)) return issue(line);
      usageTail = true;
      continue;
    }
    const choice: unknown = choices[0];
    if (finish || !object(choice) || choice.index !== 0 || "message" in choice || "text" in choice)
      return issue(line);
    if (
      choice.error != null ||
      choice.finish_reason === "abort" ||
      choice.finish_reason === "error" ||
      choice.stop_reason === "abort" ||
      choice.stop_reason === "error"
    )
      return issue(line, "error");
    if (data.usage != null && !updateUsage(check, data.usage)) return issue(line);
    const delta = choice.delta;
    if (!object(delta) || (delta.role != null && (delta.role !== "assistant" || started))) return issue(line);
    started = true;

    const hidden = [delta.reasoning, delta.reasoning_content, delta.thinking];
    if ([...hidden, delta.content, delta.refusal].some((v) => v != null && typeof v !== "string")) return issue(line);
    if (hidden.some((v) => !!v)) check.reasoning++;
    if (delta.tool_calls != null && !Array.isArray(delta.tool_calls)) return issue(line);
    if (
      (Array.isArray(delta.tool_calls) && delta.tool_calls.length) ||
      delta.function_call != null ||
      choice.finish_reason === "tool_calls" ||
      choice.finish_reason === "function_call"
    )
      toolAt ||= line;
    if (delta.refusal || choice.finish_reason === "content_filter" || choice.finish_reason === "refusal")
      refusalAt ||= line;
    if (typeof delta.content === "string" && delta.content) {
      check.text += delta.content;
      check.chunks++;
    }
    if (choice.finish_reason != null) {
      if (typeof choice.finish_reason !== "string" || !choice.finish_reason.trim()) return issue(line);
      finish = choice.finish_reason;
      finishAt = line;
    }
  }
  if (finish === "length" || finish === "max_tokens" || finish === "max_output_tokens")
    return issue(finishAt, "truncated");
  if (!done) return frames.length ? issue(frames[frames.length - 1].line, "interrupted") : check;
  if (refusalAt) return issue(refusalAt, "refused");
  if (toolAt) return issue(toolAt, "tool");
  if (finish !== "stop") return issue(finishAt, "interrupted");
  if (!check.text.trim()) return issue(finishAt, check.reasoning ? "reasoning" : "empty");
  return { ...check, status: "complete" };
}
