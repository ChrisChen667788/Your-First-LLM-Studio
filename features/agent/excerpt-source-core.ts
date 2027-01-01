import { visible } from "./adoption-sources-chat";
import { isRecord, type ServiceObject } from "@/features/benchmark/portable-service-parser";

export type ExportTurn = {
  task: string;
  attempt: string;
  kind: "chat" | "result" | "stream" | "plain";
  status: "normal" | "failed" | "late" | "edited" | "adopted";
  model?: string;
  titleModel?: string;
  evidence?: string;
  /** Local correlation only. Never serialize to a review or use as a display label. */
  identity?: string;
  text: string;
  reasoningOnly: boolean;
  truncated: boolean;
};

export function requireExport(ok: unknown): asserts ok {
  if (!ok) throw Error("input");
}

export function alias(v: unknown): string | undefined {
  if (
    typeof v !== "string" ||
    v.length > 160 ||
    v.trim() !== v ||
    !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.:@+-]*(?:\/[\p{L}\p{N}_.:@+-]+)*$/u.test(v) ||
    /^(?:sk-|github_pat_|gh[pousr]_|xox[baprs]-|[a-z]:\/)/i.test(v) ||
    /@[^/]+\.[a-z]{2,}$/iu.test(v)
  )
    return;
  return v;
}

export const records = (input: unknown) => {
  requireExport(Array.isArray(input) && input.length <= 8192 && input.every(isRecord));
  return input as ServiceObject[];
};

export function key(protocol: string, ...values: unknown[]) {
  if (values.every((v) => !!alias(v))) return JSON.stringify([protocol, ...values]);
}

export function state(v: ServiceObject): ExportTurn["status"] {
  if (
    v.error ||
    (typeof v.status === "string" && /^(?:failed|error|cancelled|aborted|interrupted)$/i.test(v.status))
  )
    return "failed";
  if (v.edited === true || v.status === "edited") return "edited";
  if (v.late === true || v.status === "late") return "late";
  if (v.adopted === true || v.status === "adopted") return "adopted";
  return "normal";
}

export const cut = (v: ServiceObject) =>
  v.truncated === true ||
  [v.finishReason, v.finish_reason, v.done_reason, v.stop_reason, v.status].some(
    (reason) =>
      typeof reason === "string" &&
      [
        "truncated",
        "length",
        "max_tokens",
        "context_length_exceeded",
        "max_output_tokens",
        "incomplete",
        "interrupted",
        "max_length",
        "content_filter",
        "tool_calls",
        "function_call",
      ].includes(reason),
  );

// Stop at the first ambiguous boundary, including LM Studio's flattened RAG
// attachment preamble. Never search for speaker labels in an embedded file.
const boundary =
  /(?:the following content was found in the files provided by the user:|<\|(?:im_start|channel|assistant|user|system)\|>|\[INST\]|<\/?(?:details|analysis|reasoning_content|tool_calls|tool_response|tool_output|retrieved_context|attachments|user|developer|prompt)\b|<!--)/iu;
export function clean(raw: string, markThoughts = false) {
  requireExport(!/[\0\uFFFD\uD800-\uDFFF]/u.test(raw));
  // Paired tool/attachment tags are understood by visible(); let it remove
  // those without losing subsequent visible text.
  let text = raw
    .replace(/\r\n?/gu, "\n")
    .replace(/(<\/?)(?:analysis|reasoning_content)(?=[>\s])/giu, "$1think");
  // Reject unfinished opening tags before giving the shared extractor a
  // chance to scan for '>' past another tag on a very long malformed line.
  for (const m of text.matchAll(
    /<(?:think|thinking|reasoning|tool_call|tool_result|attachment|system|context|retrieval|documents?|files?|source|metadata)\b[^<>]*/giu,
  ))
    requireExport(text[m.index + m[0].length] === ">");
  // NUL cannot enter through an import. A transient marker lets us assign
  // a thought-only block to its own turn after hidden speakers are stripped.
  if (markThoughts)
    text = text.replace(/<(?:think|thinking|reasoning)\b|\[(?:THINK|THINKING|思考)\]/giu, "\0$&");
  const stop = boundary.exec(text);
  const safe = visible(stop ? text.slice(0, stop.index) : text);
  return { text: safe.text, thoughts: safe.thoughts > 0, blocked: !!stop || safe.hidden > 0 };
}

type TurnInfo = Pick<ExportTurn, "kind" | "task" | "attempt"> & Partial<Omit<ExportTurn, "text">>;
export function turn(info: TurnInfo, body: string): ExportTurn {
  const shown = clean(body);
  return {
    ...info,
    text: shown.text,
    status: info.status ?? "normal",
    reasoningOnly: !shown.text && (shown.thoughts || !!info.reasoningOnly),
    truncated: !!info.truncated || shown.blocked || /(?:…|\.\.\.|\[truncated\])$/iu.test(shown.text),
  };
}

export function thought(data: ServiceObject) {
  return (
    [data.type, data.channel].some((v) => v === "analysis" || v === "reasoning" || v === "thinking") ||
    [data.reasoning_content, data.reasoning, data.thinking].some((v) => typeof v === "string" && !!v.trim())
  );
}

export function hiddenChannel(data: ServiceObject) {
  return (
    !!data.hidden ||
    data.visibility === "hidden" ||
    (data.channel != null && data.channel !== "final") ||
    (typeof data.type === "string" &&
      /^(?:analysis|reasoning|thinking|commentary|tool_call|tool_result|attachment|retrieval)$/iu.test(
        data.type,
      ))
  );
}
