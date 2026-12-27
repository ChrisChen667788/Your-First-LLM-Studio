import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { checkTaskPrivacy } from "./task-input";
import { readPersonalImport } from "./upgrade-import";
import { MAX_PACK_BYTES, type UpgradePack } from "./upgrade-planner";
import {
  bareFollowup,
  composeQuestion,
  CONVERSATION_PROMPT_LIMIT,
  sourceGroups,
  type ContextProblem,
  type ConversationContext,
} from "./conversation-context";

export const CONVERSATION_MAX_BYTES = 4 * 1024 * 1024;
export { CONVERSATION_PROMPT_LIMIT };
export const CONVERSATION_SELECTION_LIMIT = 256;
const MAX_SOURCES = 256,
  MAX_MESSAGES = 4096,
  MAX_DEPTH = 24;
export type ConversationProblem =
  | ContextProblem
  | "size"
  | "syntax"
  | "depth"
  | "limit"
  | "duplicate-key"
  | "ambiguous"
  | "broken"
  | "cycle"
  | "media"
  | "privacy"
  | "duplicate"
  | "selection";
export type ConversationRow = {
  id: number;
  source: number;
  turn: number;
  kind: "messages" | "sharegpt" | "openwebui";
  prompt: string;
  dependent: boolean;
  privateHint: boolean;
  duplicateOf: number | null;
};
type Issue = { source: number; problem: ConversationProblem };
export type ConversationResult =
  | { ok: false; problem: ConversationProblem }
  | { ok: true; rows: ConversationRow[]; issues: Issue[]; ignored: number };
export type ConversationSelection = { id: number; prompt: string; context?: ConversationContext };
export type ConversationPack =
  { ok: true; pack: UpgradePack } | { ok: false; problem: ConversationProblem; id?: number };

export const conversationExample = JSON.stringify([
  {
    messages: [
      {
        role: "user",
        content: "Summarize this delivery update in two lines. The shipment arrives Friday instead of Tuesday.",
      },
      { role: "assistant", content: "Example reply. Not used for grading." },
      { role: "user", content: "Can you make that more formal?" },
    ],
  },
  { messages: [{ role: "user", content: "Translate ‘Save changes’ into Japanese." }] },
  { conversations: [{ from: "human", value: "Translate ‘Save changes’ into Japanese." }] },
  { messages: [{ role: "user", content: "Send a test note to demo@example.invalid." }] },
]);

type Obj = Record<string, unknown>;
const object = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const unpaired = /[\uD800-\uDFFF]/u;
class Invalid {
  constructor(readonly problem: ConversationProblem) {}
}
function need(ok: unknown, problem: ConversationProblem): asserts ok {
  if (!ok) throw new Invalid(problem);
}
function problem(error: unknown): ConversationProblem {
  return error instanceof Invalid ? error.problem : "syntax";
}
function scan(value: unknown, depth = 0): number {
  need(depth <= MAX_DEPTH, "depth");
  let members = 0;
  if (typeof value === "string") need(!unpaired.test(value), "encoding");
  else if (Array.isArray(value)) for (const entry of value) members += scan(entry, depth + 1);
  else if (object(value))
    for (const [key, entry] of Object.entries(value)) {
      need(!unpaired.test(key), "encoding");
      members += 1 + scan(entry, depth + 1);
    }
  return members;
}
function decode(raw: string): unknown {
  const value: unknown = JSON.parse(raw);
  need(scan(value) === countJsonMembers(raw, true), "duplicate-key");
  return value;
}

function checkedText(value: unknown) {
  need(typeof value === "string", "unsupported");
  need(!unpaired.test(value) && !/[\0\uFFFD]/.test(value), "encoding");
  const text = value.replace(/\r\n?/g, "\n").trim();
  need(text, "empty");
  need(text.length <= CONVERSATION_PROMPT_LIMIT, "long");
  return text;
}
const privacyText = interfaceText("en");
function blocked(text: string) {
  try {
    checkTaskPrivacy(text, privacyText);
    return false;
  } catch {
    return true;
  }
}
export function conversationPrivacyHint(prompt: string) {
  // Hints are deliberately local and fallible. They do not rewrite prompts.
  return (
    blocked(prompt) ||
    /(?:https?:\/\/|\/(?:Users|home)\/|[a-z]:\\Users\\|\b(?:\d[ -]?){9,15}\b|(?:住址|家庭地址|手机号|電話番号|휴대폰|passport|address)\s*[:：])/iu.test(
      prompt,
    )
  );
}

const media = [
  "images",
  "image",
  "image_url",
  "video",
  "video_url",
  "audio",
  "input_audio",
  "files",
  "file",
  "file_id",
  "attachments",
  "asset_pointer",
  "tool_calls",
  "function_call",
];
function hasMedia(item: Obj) {
  return media.some((k) => item[k] != null && !(Array.isArray(item[k]) && item[k].length === 0));
}
function promptOf(message: Obj, kind: ConversationRow["kind"]) {
  need(!hasMedia(message), "media");
  const content = kind === "sharegpt" ? message.value : message.content;
  if (kind === "messages" && Array.isArray(content)) {
    need(content.length, "empty");
    need(content.length <= 256, "limit");
    const blocks = content.map((part) => {
      need(object(part) && part.type === "text" && typeof part.text === "string" && !hasMedia(part), "media");
      return part.text;
    });
    return checkedText(blocks.join("\n"));
  }
  return checkedText(content);
}

type Message = { item: Obj; user: boolean; responded: boolean };
type Conversation = { kind: ConversationRow["kind"]; messages: Message[] };
type Budget = { messages: number };
function reserve(total: Budget, n: number) {
  total.messages += n;
  need(total.messages <= MAX_MESSAGES, "limit");
}
function openWebUI(history: unknown, budget: Budget): Conversation {
  need(object(history) && object(history.messages), "broken");
  const { currentId, messages } = history;
  need(typeof currentId === "string" && currentId.trim(), "broken");
  const ids = Object.keys(messages);
  reserve(budget, ids.length);
  const nodes = new Map<string, Obj>();
  for (const id of ids) {
    const row = messages[id];
    need(id.trim() && object(row), "broken");
    need(row.id === id, "ambiguous");
    need(row.parentId === null || typeof row.parentId === "string", "broken");
    need(Array.isArray(row.childrenIds) && row.childrenIds.every((x) => typeof x === "string"), "broken");
    need(!("from" in row) && !("value" in row), "ambiguous");
    need(row.role === "assistant" || row.role === "user", "unsupported");
    need(typeof row.content === "string", "unsupported");
    nodes.set(id, row);
  }

  // Follow the selected branch, never array/object iteration order or the
  // last timestamp. Validate the graph independently before yielding any text.
  const active: Message[] = [];
  const seen = new Set<string>();
  let id: string | null = currentId;
  while (id !== null) {
    need(!seen.has(id), "cycle");
    seen.add(id);
    const item: Obj | undefined = nodes.get(id);
    need(item, "broken");
    active.push({ item, user: item.role === "user", responded: item.role === "assistant" });
    id = item.parentId as string | null;
  }
  const parentOf = new Map<string, string>();
  for (const [key, node] of nodes) {
    for (const child of node.childrenIds as string[]) {
      need(nodes.has(child), "broken");
      need(!parentOf.has(child), "ambiguous");
      parentOf.set(child, key);
    }
  }
  const roots: string[] = [];
  for (const [key, node] of nodes) {
    if (node.parentId === null) {
      need(!parentOf.has(key), "ambiguous");
      roots.push(key);
    } else {
      need(nodes.has(node.parentId as string) && parentOf.has(key), "broken");
      need(parentOf.get(key) === node.parentId, "ambiguous");
    }
  }
  need(roots.length === 1, "ambiguous");
  // Every non-root has exactly one parent; a detached component is a cycle.
  let reached = 0;
  const pending = [...roots];
  while (pending.length) {
    const key = pending.pop()!;
    reached++;
    for (const child of nodes.get(key)!.childrenIds as string[]) pending.push(child);
  }
  need(reached === nodes.size, "cycle");
  need((nodes.get(currentId)!.childrenIds as string[]).length === 0, "ambiguous");
  return { kind: "openwebui", messages: active.reverse() };
}
function conversation(raw: unknown, budget: Budget): Conversation {
  need(object(raw), "unsupported");
  const forms = ["messages", "conversations", "chat", "history", "mapping"].filter((k) => Object.hasOwn(raw, k));
  need(forms.length <= 1, "ambiguous");
  need(forms.length === 1 && forms[0] !== "mapping", "unsupported");
  if (forms[0] === "chat") {
    need(object(raw.chat), "unsupported");
    need(!("conversations" in raw.chat || "mapping" in raw.chat), "ambiguous");
    return openWebUI(raw.chat.history, budget);
  }
  if (forms[0] === "history") return openWebUI(raw.history, budget);
  const share = forms[0] === "conversations";
  const rows = raw[forms[0]];
  need(Array.isArray(rows), "unsupported");
  reserve(budget, rows.length);
  const messages = rows.map((item) => {
    need(object(item), "unsupported");
    need(share ? !("role" in item || "content" in item) : !("from" in item || "value" in item), "ambiguous");
    const role = share ? item.from : item.role;
    need(typeof role === "string", "unsupported");
    const user = role === (share ? "human" : "user");
    const responded = role === (share ? "gpt" : "assistant");
    need(
      user || responded || ["system", "tool", "developer", "function", "observation"].includes(role),
      "unsupported",
    );
    return { item, user, responded };
  });
  return { kind: share ? "sharegpt" : "messages", messages };
}

export function parseConversationInput(raw: string, format: "json" | "jsonl" = "json"): ConversationResult {
  try {
    need(typeof raw === "string" && (format === "json" || format === "jsonl"), "unsupported");
    need(
      raw.length <= CONVERSATION_MAX_BYTES && new TextEncoder().encode(raw).byteLength <= CONVERSATION_MAX_BYTES,
      "size",
    );
    raw = raw.replace(/^\uFEFF/, "");
    need(raw.trim(), "empty");
    const issues: Issue[] = [],
      rows: ConversationRow[] = [];
    const firstByText = new Map<string, number>();
    let ignored = 0;
    const budget = { messages: 0 };
    function append(source: number, get: () => unknown) {
      try {
        const data = conversation(get(), budget);
        let turn = 0,
          prior = false;
        for (const { item, user, responded } of data.messages) {
          if (!user) {
            ignored++;
            prior = prior || responded;
            continue;
          }
          turn++;
          try {
            const prompt = promptOf(item, data.kind);
            const key = prompt.normalize("NFC");
            const id = rows.length + 1;
            const duplicateOf = firstByText.get(key) ?? null;
            if (!duplicateOf) firstByText.set(key, id);
            rows.push({
              id,
              source,
              turn,
              kind: data.kind,
              prompt,
              dependent: turn > 1 || prior || !!item.context || bareFollowup(prompt),
              duplicateOf,
              privateHint: conversationPrivacyHint(prompt),
            });
          } catch (e) {
            if (problem(e) === "limit") throw e;
            issues.push({ source, problem: problem(e) });
          }
        }
      } catch (error) {
        if (problem(error) === "limit") throw error;
        issues.push({ source, problem: problem(error) });
      }
    }
    if (format === "jsonl") {
      let line = 0,
        amount = 0;
      // Iterate without creating an array proportional to the number of blank lines.
      for (const match of raw.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)) {
        line++;
        if (!match[0].trim()) continue;
        need(++amount <= MAX_SOURCES, "limit");
        append(line, () => decode(match[0]));
      }
    } else {
      const root = decode(raw);
      const records = Array.isArray(root) ? root : [root];
      need(records.length <= MAX_SOURCES, "limit");
      records.forEach((record, i) => append(i + 1, () => record));
    }
    if (!rows.length) return { ok: false, problem: issues[0]?.problem ?? "empty" };
    return { ok: true, rows, issues, ignored };
  } catch (error) {
    return { ok: false, problem: problem(error) };
  }
}

export async function readConversationFile(file: File): Promise<ConversationResult> {
  if (file.size > CONVERSATION_MAX_BYTES) return { ok: false, problem: "size" };
  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    return parseConversationInput(raw, /\.(?:jsonl|ndjson)$/i.test(file.name) ? "jsonl" : "json");
  } catch {
    return { ok: false, problem: "encoding" };
  }
}

export function prepareConversationPack(
  rows: ConversationRow[],
  selection: ConversationSelection[],
  locale: AppLocale = "zh-CN",
): ConversationPack {
  if (!selection.length || selection.length > CONVERSATION_SELECTION_LIMIT)
    return { ok: false, problem: "selection" };
  const lookup = new Map(rows.map((r) => [r.id, r]));
  if (lookup.size !== rows.length) return { ok: false, problem: "ambiguous" };
  const ids = new Set<number>(),
    used = new Set<string>();
  const ui = interfaceText(locale);
  const title = ui("对话提问", "Chat prompts", "對話提問", "대화 질문", "会話の質問");
  const source = ui("本地对话", "Local chat", "本機對話", "로컬 대화", "ローカル会話");
  const cases = [];
  const sources = [];
  let size = 0;
  for (const choice of selection) {
    const { id } = choice;
    const row = lookup.get(id);
    if (!row || ids.has(id) || ![row.source, row.turn, id].every((n) => Number.isSafeInteger(n) && n > 0))
      return { ok: false, problem: "selection" };
    ids.add(id);
    try {
      const composed = composeQuestion(row, checkedText(choice.prompt), choice.context, locale);
      if (!composed.ok) return { ok: false, problem: composed.problem, id };
      const { prompt, excerpts, jsonRule } = composed;
      need(!blocked(prompt), "privacy");
      const key = prompt.normalize("NFC");
      need(!used.has(key), "duplicate");
      used.add(key);
      size += new TextEncoder().encode(prompt).byteLength;
      need(size <= MAX_PACK_BYTES, "size");
      sources.push({ source: row.source, excerpts });
      cases.push({
        caseId: "chat-" + row.source + "-" + row.turn,
        localOnly: true,
        ...(jsonRule && { contextProbe: "verbatim-v1", jsonRule }),
        prompt,
        scenario: title,
        source,
      });
    } catch (error) {
      return { ok: false, problem: problem(error), id };
    }
  }
  try {
    const groups = sourceGroups(sources);
    const data = JSON.stringify({ label: title, cases: cases.map((row, i) => ({ ...row, sourceGroupId: groups[i] })) });
    if (new TextEncoder().encode(data).byteLength > MAX_PACK_BYTES) return { ok: false, problem: "size" };
    const pack = readPersonalImport(data, "json", locale);
    if (new TextEncoder().encode(JSON.stringify(pack)).byteLength > MAX_PACK_BYTES)
      return { ok: false, problem: "size" };
    return { ok: true, pack };
  } catch {
    return { ok: false, problem: "unsupported" };
  }
}
