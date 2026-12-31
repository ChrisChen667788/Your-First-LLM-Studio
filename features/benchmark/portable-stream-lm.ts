import type { StreamCheck, StreamFrame } from "./portable-stream-types";

type Bag = Record<string, unknown>;
const bag = (value: unknown): value is Bag => !!value && typeof value === "object" && !Array.isArray(value);
const identifier = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(value);
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function usage(stats: unknown, check: StreamCheck) {
  if (stats === undefined) return true;
  if (!bag(stats)) return false;
  const { input_tokens: input, total_output_tokens: output, reasoning_output_tokens: hidden } = stats;
  if (
    (input !== undefined && !count(input)) ||
    (output !== undefined && !count(output)) ||
    (hidden !== undefined && (!count(hidden) || (output !== undefined && hidden > output)))
  )
    return false;
  if (input !== undefined) check.input = input;
  if (output !== undefined) check.output = output;
  return true;
}

// Native POST /api/v1/chat SSE. Only message deltas may enter the answer.
// Check each boundary separately. Equal concatenations can still represent
// different messages separated by calls or reasoning in a tool-assisted chat.
export function lmStream(frames: StreamFrame[]): StreamCheck {
  const check: StreamCheck = { status: "interrupted", text: "", reasoning: 0, chunks: 0 };
  const issue = (line: number, status: StreamCheck["status"] = "conflict"): StreamCheck => ({
    ...check,
    status,
    issueLine: line,
  });
  const ids = new Map<string, string>();
  function consistent(data: Bag) {
    for (const key of ["request_id", "response_id", "model_instance_id"]) {
      const value = data[key];
      if (value === undefined) continue;
      if (!identifier(value) || (ids.has(key) && ids.get(key) !== value)) return false;
      ids.set(key, value);
    }
    return !("choices" in data || "done" in data || "object" in data);
  }

  const messages: string[] = [];
  const tools: Array<{ name: string; afterMessages: number }> = [];
  let open: "message" | "reasoning" | "tool_call" | "model_load" | "prompt_processing" | undefined;
  let tool: string | undefined;
  let messageStart = 0;
  let ended = false;
  for (const { line, event, data } of frames) {
    if (ended || data === "[DONE]") return issue(line);
    const type = data.type;
    if (typeof type !== "string" || (event !== undefined && event !== type) || !consistent(data)) return issue(line);
    if (type === "error" || data.error != null || type === "tool_call.failure") return issue(line, "error");
    if (type === "chat.start") {
      if (check.model !== undefined || !identifier(data.model_instance_id)) return issue(line);
      check.model = data.model_instance_id;
      continue;
    }
    if (!check.model) return issue(line);
    switch (type) {
      case "model_load.start":
      case "prompt_processing.start":
        if (open) return issue(line);
        open = type === "model_load.start" ? "model_load" : "prompt_processing";
        break;
      case "model_load.progress":
      case "prompt_processing.progress":
        if (
          type !== open + ".progress" ||
          typeof data.progress !== "number" ||
          !Number.isFinite(data.progress) ||
          data.progress < 0 ||
          data.progress > 1
        )
          return issue(line);
        break;
      case "model_load.end":
      case "prompt_processing.end":
        if (type !== open + ".end") return issue(line);
        open = undefined;
        break;
      case "message.start":
      case "reasoning.start":
        if (open) return issue(line);
        open = type === "message.start" ? "message" : "reasoning";
        messageStart = check.text.length;
        break;
      case "message.delta":
      case "reasoning.delta":
        if (type !== open + ".delta" || typeof data.content !== "string") return issue(line);
        if (type === "message.delta") {
          check.text += data.content;
          check.chunks++;
        } else check.reasoning++;
        break;
      case "message.end":
      case "reasoning.end":
        if (type !== open + ".end") return issue(line);
        if (open === "message") messages.push(check.text.slice(messageStart));
        open = undefined;
        break;
      case "tool_call.start":
        if (open || !identifier(data.tool)) return issue(line);
        open = "tool_call";
        tool = data.tool;
        break;
      case "tool_call.arguments":
      case "tool_call.success":
        if (open !== "tool_call" || tool !== data.tool || !tool || !bag(data.arguments)) return issue(line);
        if (type === "tool_call.success") {
          if (typeof data.output !== "string") return issue(line);
          tools.push({ name: tool, afterMessages: messages.length });
          open = undefined;
          tool = undefined;
        }
        break;
      case "chat.end": {
        const result = data.result;
        if (!bag(result) || result.model_instance_id !== check.model || !consistent(result)) return issue(line);
        if (result.error != null || result.status === "failed" || result.status === "error")
          return issue(line, "error");
        if (open) return issue(line, "interrupted");
        if (!Array.isArray(result.output)) return issue(line);
        let n = 0,
          used = 0,
          thinking = false;
        for (const part of result.output) {
          if (!bag(part)) return issue(line);
          if (part.type === "invalid_tool_call" || part.error != null) return issue(line, "error");
          if (part.type === "message") {
            if (typeof part.content !== "string" || part.content !== messages[n++]) return issue(line);
          } else if (part.type === "reasoning") {
            if (typeof part.content !== "string") return issue(line);
            thinking ||= !!part.content;
          } else if (part.type === "tool_call") {
            const expected = tools[used++];
            if (!identifier(part.tool) || part.tool !== expected?.name || n !== expected.afterMessages)
              return issue(line);
          } else return issue(line);
        }
        if (n !== messages.length || used !== tools.length || !usage(result.stats, check)) return issue(line);
        const finish = result.stop_reason ?? result.finish_reason;
        if (finish === "length" || finish === "max_tokens" || finish === "max_output_tokens")
          return issue(line, "truncated");
        if (
          (result.status !== undefined && result.status !== "completed" && result.status !== "complete") ||
          (finish != null && finish !== "stop" && finish !== "eos")
        )
          return issue(line, "interrupted");
        check.status =
          result.output.at(-1)?.type === "tool_call"
            ? "tool"
            : check.text.trim()
              ? "complete"
              : used
                ? "tool"
                : check.reasoning || thinking
                  ? "reasoning"
                  : "empty";
        ended = true;
        break;
      }
      default:
        return issue(line);
    }
  }
  return ended ? check : issue(frames.at(-1)?.line ?? 1, "interrupted");
}
