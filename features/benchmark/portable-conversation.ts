import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import type { PortableMessage } from "./portable-types";

export const chatBytes = 256 * 1024;
const maxMessages = 512;
type Row = Record<string, unknown>;
type Block = { role: PortableMessage["role"]; text?: string; sensitive: boolean };
type ChatMessage = Block & { number: number; parent?: number; model?: string; source: Row };
type Segment = ReturnType<typeof chatSegment>;
type Problem = "size" | "invalid" | "branch" | "unknown";

export class ChatImportError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}
const object = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const requireChat: (ok: unknown, issue?: Problem) => asserts ok = (ok, issue = "invalid") => {
  if (!ok) throw new ChatImportError(issue);
};
function decode(text: string) {
  requireChat(text.length <= chatBytes && new TextEncoder().encode(text).length <= chatBytes, "size");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ChatImportError("unknown");
  }
  // Reject duplicate JSON keys even when one spelling uses Unicode escapes.
  let members = 0;
  function scan(value: unknown, depth = 0) {
    requireChat(depth <= 24, "size");
    if (typeof value === "string") requireChat(!/[\uD800-\uDFFF\0]/u.test(value));
    if (Array.isArray(value)) {
      for (const child of value) scan(child, depth + 1);
    } else if (object(value)) {
      for (const child of Object.values(value)) {
        members++;
        scan(child, depth + 1);
      }
    }
  }
  scan(data);
  requireChat(members === countJsonMembers(text, true));
  return data;
}

const referenceKeys = ["citation", "reference", "citations", "references", "sources", "annotations", "url"];
const attachmentKeys = [
  "attachments",
  "attachment",
  "document",
  "documents",
  "asset_pointer",
  "files",
  "file",
  "image",
  "images",
  "image_url",
  "audio",
  "video",
  "document_ids",
  "file_id",
];
const privateKeys = [...attachmentKeys, ...referenceKeys, "tool_calls", "function_call"];
function extras(value: Row, keys: string[]) {
  return keys.some((k) => (Array.isArray(value[k]) ? value[k].length > 0 : value[k] != null));
}

function hasExtras(value: Row) {
  return extras(value, privateKeys);
}
function inMessage(message: ChatMessage, keys: string[], partTypes: string[]) {
  const row = message.source;
  return (
    extras(row, keys) ||
    (Array.isArray(row.content) &&
      row.content.some((p) => object(p) && (extras(p, keys) || partTypes.includes(String(p.type)))))
  );
}

function block(row: Row): Block | undefined {
  const role = row.role;
  if (role !== "user" && role !== "assistant" && role !== "system" && role !== "developer") return;
  const parts = row.content;
  const sensitive = hasExtras(row);
  if (typeof parts === "string") return { role, text: parts, sensitive };
  if (!Array.isArray(parts)) return { role, sensitive: true };
  // Do not concatenate multiple blocks, render image/file bytes, or read tool and reasoning blocks.
  const plain = parts.filter(
    (p): p is Row =>
      object(p) &&
      typeof p.type === "string" &&
      ["text", "input_text", "output_text"].includes(p.type) &&
      typeof p.text === "string",
  );
  return {
    role,
    text: plain.length === 1 ? (plain[0].text as string) : undefined,
    sensitive: sensitive || plain.length !== parts.length || plain.some(hasExtras),
  };
}

function modelName(row: Row) {
  const value = row.model;
  if (typeof value === "string" && value.length <= 256 && value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value)) return value;
}

function listOf(data: unknown): { rows: unknown[]; graph: boolean } {
  if (Array.isArray(data)) return { rows: data, graph: false };
  requireChat(object(data), "unknown");
  const root = object(data.chat) ? data.chat : data;
  if (object(root.history) && object(root.history.messages)) {
    // Prefer the complete history graph to a flattened view of its current leaf.
    const rows = Object.entries(root.history.messages).map(([id, m]) => {
      requireChat(object(m) && id && m.id === id && Object.hasOwn(m, "parentId"), "branch");
      return m;
    });
    return { rows, graph: true };
  }
  if (Array.isArray(root.conversations) && root.messages === undefined) {
    return {
      rows: root.conversations.map((m) => {
        requireChat(object(m) && !("role" in m || "content" in m));
        return { ...m, role: m.from === "human" ? "user" : m.from === "gpt" ? "assistant" : m.from, content: m.value };
      }),
      graph: false,
    };
  }
  requireChat(Array.isArray(root.messages) && !("conversations" in root), "unknown");
  return { rows: root.messages, graph: root.messages.some((m) => object(m) && Object.hasOwn(m, "parentId")) };
}

function version(row: Row) {
  if (row.type !== "multiStep") return row;
  if (!Array.isArray(row.steps) || row.steps.length !== 1) return { ...row, content: undefined };
  const step = row.steps[0];
  if (!object(step) || step.type !== "contentBlock") return { ...row, content: undefined };
  const gen = object(step.genInfo) ? step.genInfo : object(row.genInfo) ? row.genInfo : {};
  const stats = object(gen.stats) ? gen.stats : {};
  return {
    ...row,
    content: step.content,
    attachments: extras(step, attachmentKeys) || extras(row, attachmentKeys) ? [true] : undefined,
    references: extras(step, referenceKeys) || extras(row, referenceKeys) ? [true] : undefined,
    tool_calls:
      extras(step, ["tool_calls", "function_call"]) || extras(row, ["tool_calls", "function_call"])
        ? [true]
        : undefined,
    model: row.model ?? gen.indexedModelIdentifier,
    prompt_eval_count: stats.promptTokensCount,
    finish_reason: row.finish_reason ?? step.finish_reason,
  };
}

export function readChatLog(text: string) {
  const data = decode(text);
  const { rows, graph } = listOf(data);
  requireChat(rows.length <= maxMessages, "size");
  const ids = new Map<string, number>();
  if (graph)
    rows.forEach((row, i) => {
      requireChat(object(row) && typeof row.id === "string" && row.id.trim() && !ids.has(row.id), "branch");
      ids.set(row.id, i + 1);
    });
  const messages: ChatMessage[] = [];
  let previous: number | undefined,
    unrecognized = 0,
    ambiguous = false;
  for (const item of rows) {
    requireChat(object(item), "unknown");
    let parent = previous;
    if (graph) {
      requireChat(!("versions" in item), "branch");
      if (item.parentId === null) parent = undefined;
      else {
        requireChat(typeof item.parentId === "string" && ids.has(item.parentId), "branch");
        parent = ids.get(item.parentId);
      }
    }
    const alternatives = Array.isArray(item.versions) ? item.versions : [item];
    requireChat(!!alternatives.length && messages.length + alternatives.length <= maxMessages, "size");
    for (const alt of alternatives) {
      requireChat(object(alt), "unknown");
      const source = alt === item ? alt : version(alt);
      const fields = block(source);
      if (!fields) {
        requireChat(!graph, "unknown");
        unrecognized++;
        previous = undefined;
        continue;
      }
      // Consecutive answers to the same turn are alternatives, never each other's history.
      const prior = parent ? messages[parent - 1] : undefined;
      if (!graph) {
        if (fields.role === "assistant" && prior?.role === "assistant") {
          parent = prior.parent;
          ambiguous = true;
        } else if (ambiguous && fields.role !== "assistant") {
          parent = undefined;
          ambiguous = false;
        }
      }
      previous = messages.length + 1;
      messages.push({
        ...fields,
        number: previous,
        parent,
        source,
        model: fields.role === "assistant" ? modelName(source) : undefined,
      });
    }
    // A later turn must not silently inherit the last alternative.
    if (alternatives.length > 1) previous = undefined;
  }
  if (graph) {
    for (const message of messages) {
      const childIds = message.source.childrenIds;
      if (childIds !== undefined) {
        const expected = messages.filter((m) => m.parent === message.number);
        requireChat(
          Array.isArray(childIds) &&
            childIds.length === expected.length &&
            new Set(childIds).size === expected.length &&
            expected.every((c) => childIds.includes(c.source.id)),
          "branch",
        );
      }
      path(messages, message.number);
    }
  }
  const ends = messages.filter(
    (m) => m.role === "assistant" && m.text?.trim() && m.parent && messages[m.parent - 1]?.role === "user",
  );
  requireChat(ends.length, "unknown");
  return { messages, ends, unrecognized, claims: object(data) ? claimFields(data) : {} };
}
export type ChatLog = ReturnType<typeof readChatLog>;
function path(messages: ChatMessage[], end: number) {
  const list: ChatMessage[] = [];
  let next: number | undefined = end;
  while (next !== undefined) {
    const message: ChatMessage | undefined = messages[next - 1];
    requireChat(message && list.length < messages.length, "branch");
    list.push(message);
    next = message.parent;
  }
  return list.reverse();
}
export function chatStarts(log: ChatLog, end: number) {
  if (!log.ends.some((a) => a.number === end)) return [];
  return path(log.messages, end).slice(0, -1);
}

function metrics(list: Block[]) {
  if (list.some((m) => m.text === undefined)) return;
  return list.reduce(
    (sum, m) => {
      const text = m.text!;
      return { chars: sum.chars + [...text].length, bytes: sum.bytes + new TextEncoder().encode(text).length };
    },
    { chars: 0, bytes: 0 },
  );
}
function tokenCount(...values: unknown[]) {
  const supplied = values.filter((v) => v != null);
  const n = supplied[0];
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && supplied.every((v) => v === n) ? n : undefined;
}
function documents(value: unknown) {
  return Array.isArray(value) && value.every((id) => typeof id === "string" && id.trim())
    ? new Set<string>(value)
    : undefined;
}

function claimFields(source: Row) {
  const keys = ["batch", "batch_id", "scope", "side", "round", "custom_id"];
  return Object.fromEntries(keys.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]));
}

export function chatSegment(log: ChatLog, start: number, end: number) {
  const starts = chatStarts(log, end);
  const first = starts.findIndex((m) => m.number === start);
  requireChat(first >= 0, "branch");
  const selected = starts.slice(first);
  const question = selected.at(-1)!;
  const answer = log.messages[end - 1],
    row = answer.source;
  const request = object(row.request) ? row.request : undefined;
  const constraints = [log.claims, claimFields(question.source), claimFields(request ?? {}), claimFields(row)];
  const claims: Row = Object.assign({}, ...constraints);
  const conflict = constraints.some((c) => Object.keys(c).some((k) => c[k] !== claims[k]));
  const raw = request?.messages;
  const system = request?.system;
  const observed = Array.isArray(raw) ? raw.map((m) => (object(m) ? block(m) : undefined)) : [];
  if (system !== undefined)
    observed.unshift(typeof system === "string" ? { role: "system", text: system, sensitive: false } : undefined);
  const sent =
    Array.isArray(raw) && observed.length && observed.every((m): m is Block => !!m && m.text !== undefined)
      ? observed
      : undefined;
  const lastUser = sent?.findLast((m) => m.role === "user");
  const systems = (list: Block[]) =>
    list.filter((m) => m.role === "system" || m.role === "developer").map((m) => [m.role, m.text]);
  const complete = selected.every((m) => m.text !== undefined);
  const systemChanged =
    sent && complete ? JSON.stringify(systems(sent)) !== JSON.stringify(systems(selected)) : undefined;
  const questionChanged = sent && complete ? question.text !== lastUser?.text : undefined;
  const orderChanged = sent
    ? sent.length !== selected.length || sent.some((m, i) => m.role !== selected[i].role)
    : undefined;
  const changed = sent && complete ? orderChanged || sent.some((m, i) => m.text !== selected[i].text) : undefined;
  const expectedDocs = documents(question.source.document_ids);
  const sentDocs = documents(request?.sent_document_ids);
  const omitted =
    expectedDocs?.size && sentDocs ? [...expectedDocs].filter((id) => !sentDocs.has(id)).length : undefined;
  const usage = object(row.usage) ? row.usage : {};
  const tokens = tokenCount(usage.prompt_tokens, usage.input_tokens, row.prompt_eval_count);
  const inputCut = request?.input_truncated === true || row.input_truncated === true;
  const outputCut =
    [row.finish_reason, row.done_reason].some(
      (s) => s === "length" || s === "max_tokens" || s === "max_output_tokens",
    ) || row.truncated === true;
  const history = selected.slice(0, -1).map((m) => ({ role: m.role, content: m.text! }));
  const sensitive =
    selected.some((m) => m.sensitive) ||
    answer.sensitive ||
    observed.some((m) => m?.sensitive) ||
    !!(request && hasExtras(request));
  const span = [...selected, answer];
  const attachments = span.filter((m) =>
    inMessage(m, attachmentKeys, ["file", "input_file", "image", "input_image", "image_url", "audio", "video"]),
  ).length;
  const references = span.filter((m) =>
    inMessage(m, referenceKeys, ["citation", "reference", "url", "annotation"]),
  ).length;
  const models = span.flatMap((m) => (m.model ? [m.model] : []));
  return {
    selected,
    attachments,
    references,
    answer,
    question,
    history,
    models,
    systemChanged,
    questionChanged,
    orderChanged,
    changed,
    omitted,
    inputCut,
    outputCut,
    claims,
    sensitive,
    original: metrics(selected),
    actual: sent && metrics(sent),
    tokens,
    ready:
      !conflict &&
      complete &&
      !!question.text?.trim() &&
      !changed &&
      !inputCut &&
      !omitted &&
      !sensitive &&
      !(request && ("messages" in request || "system" in request) && !sent),
  };
}

export function chatEntry(segment: Segment, line: number) {
  requireChat(segment.ready, "unknown");
  const { answer, history, question, tokens, outputCut } = segment;
  const row = answer.source;
  const meta = object(row.studio) ? row.studio : {};
  const fields = ["runId", "responseId", "template", "at", "round"];
  const hints = Object.fromEntries(fields.filter((k) => Object.hasOwn(meta, k)).map((k) => [k, meta[k]]));
  const incomplete =
    row.done === false ||
    row.error != null ||
    (row.status != null && row.status !== "complete" && row.status !== "completed") ||
    [row.done_reason, row.finish_reason].some((v) => v != null && v !== "stop");
  // Chat exports never establish a fresh run. Preserve explicit execution IDs for duplicate detection.
  const reply = JSON.stringify({
    output: answer.text,
    model: answer.model,
    status: outputCut || !incomplete ? "complete" : "partial",
    truncated: outputCut,
    ...segment.claims,
    usage: tokens === undefined ? undefined : { input_tokens: tokens },
    studio: { ...hints, cache: "unknown", history: segment.changed === false ? history : undefined },
  });
  return { line, prompt: question.text, reply, manual: true };
}

// A plain export can include titles, separators and quoted documents. Never infer
// roles from the file name, a heading or the order of unassigned paragraphs.
export function readChatParagraphs(text: string) {
  requireChat(text.length <= chatBytes && new TextEncoder().encode(text).length <= chatBytes, "size");
  requireChat(!/[\uD800-\uDFFF\0]/u.test(text) && !/^\s*(?:\{|\[)/.test(text), "unknown");
  const parts = text.split(/\r?\n[ \t]*\r?\n/).filter((part) => part.trim());
  requireChat(parts.length >= 2, "unknown");
  requireChat(parts.length <= maxMessages, "size");
  return parts;
}

export function selectChatParagraphs(parts: string[], question: number, answer: number) {
  requireChat(
    Number.isInteger(question) &&
      Number.isInteger(answer) &&
      question > 0 &&
      answer > question &&
      answer <= parts.length,
    "branch",
  );
  return readChatLog(
    JSON.stringify([
      { role: "user", content: parts[question - 1] },
      { role: "assistant", content: parts[answer - 1] },
    ]),
  );
}

// Allowlisted projection only. Neither source/answer messages nor arbitrary keys
// can be sent to the clipboard or downloaded through this control.
export function chatSummary(segment: Segment, manual = false) {
  return JSON.stringify(
    {
      format: "studio.chat-range.v1",
      selection: manual ? "paragraphs" : "messages",
      messages: segment.selected.length + 1,
      attachmentMessages: manual ? null : segment.attachments,
      referenceMessages: manual ? null : segment.references,
      inputChanged: segment.changed ?? null,
      inputTruncationReported: segment.inputCut || null,
      outputTruncationReported: segment.outputCut || null,
    },
    null,
    2,
  );
}
export async function copyChatSummary(text: string, clipboard?: Pick<Clipboard, "writeText">) {
  try {
    if (!clipboard) return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
