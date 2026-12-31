import { batchBytes, batchLines } from "./personal-json-batch";
import { personalJsonLimit, readLocalDocument, type LocalNode } from "./personal-json-document";
import type { PortablePlan, PortableReply, PortableStage, ReplyState } from "./portable-types";

import { readContext } from "./portable-context";
import { parseEventStream, responseChoices, ResponseError, type EventChoice } from "./portable-events";
export { ResponseError, type ResponseProblem } from "./portable-events";

// Stop at the first limit. A stale reader must not replace a later file or edit.
export async function readResponseFile(file: Blob, current = () => true) {
  if (file.size > batchBytes) throw new ResponseError("size");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const block = 16 * 1024;
  let source = "",
    breaks = 0,
    afterCR = false;
  for (let offset = 0; offset < file.size; offset += block) {
    if (!current()) return;
    const bytes = await file.slice(offset, offset + block).arrayBuffer();
    if (!current()) return;
    let part: string;
    try {
      part = decoder.decode(bytes, { stream: offset + block < file.size });
    } catch {
      throw new ResponseError("encoding");
    }
    for (const char of part) {
      if (char === "\r" || (char === "\n" && !afterCR)) breaks++;
      else if (breaks === batchLines && !(char === "\n" && afterCR)) throw new ResponseError("lines");
      if (breaks > batchLines) throw new ResponseError("lines");
      afterCR = char === "\r";
    }
    source += part;
  }
  if (!source.trim()) throw new ResponseError("empty");
  return source.replace(/\r\n?/g, "\n");
}

type Node = LocalNode | undefined;
const get = (node: Node, key: string) => (node?.kind === "object" ? node.children.get(key) : undefined);
const string = (n: Node) => (n?.kind === "string" ? n.value : undefined);
const present = (n: Node) => !!n && n.kind !== "null";
const yes = (n: Node) => n?.kind === "boolean" && n.value === "true";
const stop = (value?: string) =>
  value === "length" || value === "max_tokens" || value === "max_length" || value === "context_length_exceeded";
type Meta = Omit<PortableReply, "text" | "state">;
type Answer = EventChoice;
type Block = { line: number; text: string };
type ParsedResponse = { info: Meta; choices: Answer[]; chunks?: Block[]; eventLine?: number; lastLine?: number };
type Frame = ParsedResponse & { stream?: string; unfinished?: boolean; sawThinking?: boolean };
function hasThinking(message: Node) {
  return ["thinking", "reasoning", "reasoning_content"].some((key) => !!string(get(message, key))?.trim());
}
function finalText(text: string, thinking = false): ReplyState {
  if (!text.trim()) return thinking ? "reasoning" : "empty";
  // Preserve the entire payload. A split reasoning block with no final
  // answer is diagnostic, even if the last transport frame said "stop".
  if (/^\s*<think>/i.test(text)) {
    const end = text.toLowerCase().lastIndexOf("</think>");
    if (end === -1 || !text.slice(end + 8).trim()) return "reasoning";
  }
  return "complete";
}
export type ResponseBindings = Record<number, { id?: string; choice?: number }>;

function tag(node: Node, line: number) {
  if (node === undefined) return;
  const value = string(node);
  if (!value || value !== value.trim() || value.length > 256 || /[\p{Cc}\p{Cf}]/u.test(value))
    throw new ResponseError("meta", line);
  return value;
}
function metadata(root: LocalNode, body: Node, line: number): Meta {
  const native = string(get(body, "object")) === "response";
  const embedded = native ? get(get(body, "metadata"), "studio") : undefined;
  const meta = get(root, "studio") ?? get(body, "studio") ?? (embedded?.kind === "object" ? embedded : undefined);
  let context;
  try {
    const shell =
      meta && get(root, "studio") !== meta ? { ...root, children: new Map(root.children).set("studio", meta) } : root;
    context = readContext(shell, body);
  } catch {
    throw new ResponseError("meta", line);
  }
  const task = tag(get(root, "custom_id"), line);
  const claim = native ? tag(get(get(body, "metadata"), "custom_id"), line) : undefined;
  if (task && claim && task !== claim) throw new ResponseError("meta", line);

  if (
    meta &&
    (meta.kind !== "object" ||
      [...meta.children.keys()].some(
        (k) =>
          ![
            "responseId",
            "runId",
            "mode",
            "cache",
            "template",
            "at",
            "round",
            "history",
            "elapsedMs",
            "clock",
            "load",
            "previousResponseId",
          ].includes(k),
      ))
  )
    throw new ResponseError("meta", line);
  const round = get(meta, "round");
  if (round && (round.kind !== "number" || !/^[1-9]\d{0,3}$/.test(round.token))) throw new ResponseError("meta", line);
  const cache = tag(get(meta, "cache"), line) ?? "unknown";
  const mode = tag(get(meta, "mode"), line) ?? "unknown";
  if (cache !== "unknown" && cache !== "hit" && cache !== "miss") throw new ResponseError("meta", line);
  if (mode !== "unknown" && mode !== "schema" && mode !== "json" && mode !== "prompt")
    throw new ResponseError("meta", line);
  const format =
    (native ? get(get(body, "text"), "format") : undefined) ??
    get(body, "format") ??
    get(body, "response_format") ??
    get(root, "response_format");
  const type = string(get(format, "type"));
  const detected =
    type === "json_schema"
      ? "schema"
      : type === "json_object" || string(format) === "json"
        ? "json"
        : type === "text"
          ? "prompt"
          : format?.kind === "object" && (type === "object" || type === "array" || get(format, "properties"))
            ? "schema"
            : "unknown";
  if (detected !== "unknown" && mode !== "unknown" && mode !== detected) throw new ResponseError("meta", line);
  const supplied = tag(get(meta, "responseId"), line);
  const reported = tag(get(body, "id"), line);
  if (reported && supplied && reported !== supplied) throw new ResponseError("meta", line);
  const end = get(body, "completed_at");
  let at = tag(get(meta, "at") ?? (native ? undefined : get(body, "created_at")), line);
  if (native && end && end.kind !== "null" && !at) {
    const ms = Number(end.token) * 1000;
    if (end.kind !== "number" || !Number.isSafeInteger(ms) || ms < 0 || ms > 253402300799999)
      throw new ResponseError("meta", line);
    at = new Date(ms).toISOString();
  }
  if (
    at &&
    (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(at) ||
      !Number.isFinite(Date.parse(at)))
  )
    throw new ResponseError("meta", line);
  return {
    line,
    id: task ?? claim ?? "",
    context,
    round: round ? Number(round.token) : 1,
    mode: mode === "unknown" ? detected : mode,
    cache,
    at,
    runId: tag(get(meta, "runId"), line),
    template: tag(get(meta, "template"), line),
    responseId: reported ?? supplied ?? tag(get(get(root, "response"), "request_id"), line),
    model: tag(get(body, "model") ?? get(root, "model"), line),
  };
}

function messageResult(message: Node, reason: string | undefined, finished: boolean, alternative?: Node): Answer {
  const content = get(message, "content") ?? alternative;
  const text = string(content) ?? "";
  const role = get(message, "role");
  if (role && string(role) !== "assistant") return { text: "", state: "invalid" };
  if (stop(reason)) return { text, state: "truncated" };
  const tools = get(message, "tool_calls");
  if (
    reason === "tool_calls" ||
    reason === "function_call" ||
    present(get(message, "function_call")) ||
    (present(tools) && (tools?.kind !== "array" || tools.children.size > 0))
  )
    return { text, state: "tool" };
  if (present(content) && string(content) === undefined) return { text, state: "invalid" };
  if (!finished || (reason !== undefined && reason !== "stop")) return { text, state: "interrupted" };
  return { text, state: finalText(text, hasThinking(message)) };
}

function frame(source: string, line: number): Frame {
  const doc = readLocalDocument(source);
  if (!doc.root)
    throw new ResponseError(doc.issue === "duplicate" ? "key" : doc.issue === "limit" ? "size" : "json", line);
  const root = doc.root,
    response = get(root, "response");
  const batch = response?.kind === "object";
  const body = batch ? get(response, "body") : root;
  const status = string(get(root, "status"));
  const failed = () => ({ info: metadata(root, undefined, line), choices: [{ state: "error", text: "" } as Answer] });
  // Failed outer requests can contain valid-looking, stale or malformed bodies.
  // Never use a payload to override a failed transport.
  const transport = get(root, "status_code");
  if (
    (transport && (transport.kind !== "number" || !/^2\d\d$/.test(transport.token))) ||
    (present(get(root, "error")) && string(get(root, "object")) !== "response") ||
    status === "error" ||
    (status === "failed" && string(get(root, "object")) !== "response")
  )
    return failed();
  if (batch) {
    const code = get(response, "status_code");
    if (
      code?.kind !== "number" ||
      !/^2\d\d$/.test(code.token) ||
      present(get(response, "error")) ||
      body?.kind !== "object"
    )
      return failed();
  }
  if (present(get(body, "error")) && string(get(body, "object")) !== "response") return failed();
  const info = metadata(root, body, line);
  if (batch) {
    // Only the outer receipt can assign a batch answer to an exported task.
    for (const inner of [response, body]) {
      const claim = tag(get(inner, "custom_id"), line);
      if (claim !== undefined && claim !== info.id) throw new ResponseError("meta", line);
    }
  }
  const single = (state: ReplyState, text = ""): Frame => ({ info, choices: [{ text, state }] });
  const native = body && string(get(body, "object")) === "response";
  for (const layer of batch ? [root, response, ...(native ? [] : [body])] : native ? [] : [root]) {
    const signal = get(layer, "status");
    if (!signal) continue;
    const value = string(signal);
    if (value === "failed" || value === "error") return failed();
    if (value === "partial" || value === "incomplete" || value === "cancelled" || value === "canceled")
      return single("interrupted");
    if (value !== "complete" && value !== "completed") return single("invalid");
  }
  if (body && native) {
    if (batch && ((!get(root, "custom_id") && info.id) || get(root, "choices") || get(root, "output")))
      throw new ResponseError("meta", line);
    if ([root, response, body].some((n) => yes(get(n, "truncated")) || stop(string(get(n, "finish_reason")))))
      return single("truncated");
    return { info, choices: responseChoices(body, line, finalText) };
  }
  const choices = get(body, "choices");
  if (choices) {
    if (get(root, "output") || get(root, "done") || get(root, "message") || response?.kind === "string")
      throw new ResponseError("shape", line);
    if (choices.kind !== "array" || choices.children.size > 32) throw new ResponseError("shape", line);
    if (!choices.children.size) return single("empty");
    return {
      info,
      choices: [...choices.children.values()].map((choice) => {
        const message = get(choice, "message"),
          reason = string(get(choice, "finish_reason"));
        const result = messageResult(message, reason, !!reason, get(choice, "text"));
        if (
          [root, response, body, choice].some(
            (item) => yes(get(item, "truncated")) || stop(string(get(item, "finish_reason"))),
          )
        )
          return { ...result, state: "truncated" as const };
        if (present(get(choice, "error"))) return { text: "", state: "error" as const };
        return result;
      }),
    };
  }
  if (!body || batch) throw new ResponseError("shape", line);
  if (get(root, "output") && status === "complete") {
    if (get(root, "done") || get(root, "message") || response) throw new ResponseError("shape", line);
    const output = get(root, "output")!;
    const text = string(output) ?? source.slice(output.start, output.end);
    if (yes(get(root, "truncated")) || stop(string(get(root, "finish_reason")))) return single("truncated", text);
    if (get(root, "finish_reason") && string(get(root, "finish_reason")) !== "stop") return single("interrupted", text);
    return single(finalText(text), text);
  }
  const message = get(root, "message"),
    done = get(root, "done"),
    reason = string(get(root, "done_reason"));
  if (!message && response?.kind !== "string" && !done) throw new ResponseError("shape", line);
  if (message && response?.kind === "string") throw new ResponseError("shape", line);
  if (done && done.kind !== "boolean") throw new ResponseError("shape", line);
  const answer = messageResult(message ?? root, reason, yes(done), response);
  if (yes(get(root, "truncated"))) answer.state = "truncated";
  return {
    info,
    choices: [answer],
    sawThinking: hasThinking(message ?? root),
    stream: message ? "chat" : response ? "generate" : "terminal",
    unfinished: done?.kind === "boolean" && !yes(done) && !reason && answer.state !== "truncated",
    chunks: [{ line, text: answer.text }],
  };
}

// Ollama streams are sequential records, never a bag of partial strings.
// Do not infer identity across a model, task, round or stream-type change.
function join(left: Frame, right: Frame) {
  if (
    !left.unfinished ||
    (left.stream !== right.stream && right.stream !== "terminal") ||
    !right.chunks ||
    !left.chunks
  )
    return false;
  for (const key of ["id", "round", "model", "mode", "runId", "responseId", "cache", "template"] as const)
    if (left.info[key] !== right.info[key]) return false;
  const a = left.choices[0],
    b = right.choices[0];
  left.chunks.push(...right.chunks);
  a.text += b.text;
  if (a.text.length > personalJsonLimit) throw new ResponseError("size", right.info.line);
  left.sawThinking ||= right.sawThinking;
  if (a.state === "tool" || b.state === "tool") a.state = "tool";
  else if (a.state === "invalid" || b.state === "invalid") a.state = "invalid";
  else if (b.state === "complete" || b.state === "empty" || b.state === "reasoning")
    a.state = finalText(a.text, left.sawThinking);
  else a.state = b.state;
  left.unfinished = right.unfinished;
  if (right.info.context) left.info.context = right.info.context;
  left.info.at = right.info.at ?? left.info.at;
  return true;
}

export function parsePortableResponses(text: string): ParsedResponse[] {
  if (text.length > batchBytes || new TextEncoder().encode(text).length > batchBytes) throw new ResponseError("size");
  const input = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!input.trim()) throw new ResponseError("empty");
  const lines = input.replace(/\n$/, "").split("\n", batchLines + 1);
  if (lines.length > batchLines) throw new ResponseError("lines");
  if (/^\s*(?:event:|data:|:|retry:|id:)/.test(input)) return parseEventStream(input, metadata, finalText);
  if (lines.length > 1 && input.length <= personalJsonLimit) {
    try {
      JSON.parse(input);
      return [frame(input, 1)];
    } catch (error) {
      if (error instanceof ResponseError) throw error;
    }
  }
  const results: Frame[] = [];
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) throw new ResponseError("json", index + 1);
    const next = frame(line, index + 1);
    if (!results.length || !join(results[results.length - 1], next)) results.push(next);
  }
  return results;
}

export function stagePortableResponses(plan: PortablePlan, parsed: ParsedResponse[], bindings: ResponseBindings = {}) {
  const available = new Map(plan.tasks.map((t) => [t.id, t.line]));
  const groups = new Map<string, number[]>();
  let waiting = false,
    unmatched = 0,
    duplicates = 0,
    conflicts = 0;
  const rows = parsed.map(({ info, choices, chunks, eventLine, lastLine }, i) => {
    const binding = bindings[info.line];
    const id = info.id || binding?.id || "";
    const line = available.get(id);
    const pick = choices.length === 1 ? 0 : binding?.choice;
    const selected = pick !== undefined && Number.isInteger(pick) ? choices[pick] : undefined;
    const reply: PortableReply | undefined =
      selected && line
        ? {
            ...info,
            id,
            state: selected.state,
            text: selected.text,
            eventIssue: selected.eventIssue,
            differenceAt: selected.differenceAt,
          }
        : undefined;
    if (!id || (!selected && line)) waiting = true;
    if (id && !line) unmatched++;
    if (line) {
      const key = JSON.stringify([id, info.round]);
      const group = groups.get(key);
      if (group) group.push(i);
      else groups.set(key, [i]);
    }
    return {
      info,
      choices,
      chunks,
      eventLine,
      lastLine,
      line,
      selected,
      reply,
      collision: "" as "" | "duplicate" | "conflict",
    };
  });
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const first = rows[group[0]].reply;
    if (!first) continue;
    const same = group.every((index) => {
      const item = rows[index].reply;
      return (
        item?.text === first.text &&
        item.state === first.state &&
        item.mode === first.mode &&
        item.cache === first.cache &&
        item.model === first.model &&
        item.template === first.template &&
        item.responseId === first.responseId &&
        item.runId === first.runId &&
        item.eventIssue === first.eventIssue &&
        JSON.stringify(item.context) === JSON.stringify(first.context)
      );
    });
    if (same) duplicates += group.length - 1;
    else conflicts++;
    for (const index of same ? group.slice(1) : group) rows[index].collision = same ? "duplicate" : "conflict";
  }
  const replies = rows.flatMap((row) => (row.reply && !row.collision ? [row.reply] : []));
  const stage: PortableStage = { replies, unmatched, duplicates, conflicts };
  return { rows, stage, ready: !waiting && replies.length > 0, waiting };
}
