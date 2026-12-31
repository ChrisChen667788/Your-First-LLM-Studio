import type { Source } from "./adoption-types";
import { ollamaStream } from "@/features/benchmark/portable-stream-ollama";
import type { ServiceObject } from "@/features/benchmark/portable-service-parser";
export type Draft = Omit<Source, "id"> & { edit?: boolean; stop?: "interrupted" | "hidden" | "error" | "tool" };
export type Parsed = {
  kind: Source["origin"];
  rows: Draft[];
  hidden?: number;
  thoughts?: number;
  tools?: number;
};
// Strip only clearly paired internal sections. Stop at an unclosed boundary.
// Plain-text headers without a known end require explicit excerpt selection.
const inner =
  /<(think|thinking|reasoning|tool_call|tool_result|attachment|system|context|retrieval|documents?|file|source|files|metadata)\b[^>]*>|\[(THINK|THINKING|TOOL|ATTACHMENT|FILE|CONTEXT|SOURCES?|RETRIEVAL|附件|思考|檢索|检索|文件|添付|첨부)\]/iu;
const outside =
  /^[^\S\r\n]*(?:[>*+-][^\S\r\n]+)?(?:(?:#{1,6}[^\S\r\n]*)?(?:\*\*)?(?:attachments?|retrieved(?: content)?|retrieval|sources?|documents?|system prompt|thinking|tool(?: call| result)?|context|附件|检索(?:片段)?|檢索(?:片段)?|系统提示|系統提示|添付|첨부|検索結果|검색 결과|思考|工具结果|工具結果)(?:[:：]|\*\*|[^\S\r\n]*$)|<!--|!\[)/imu;
export function visible(text: string) {
  let shown = "",
    remaining = text,
    hidden = 0,
    thoughts = 0,
    tools = 0;
  for (let n = 0; n < 256; n++) {
    const open = inner.exec(remaining);
    const stop = outside.exec(remaining);
    if (stop && (!open || stop.index < open.index))
      return { text: (shown + remaining.slice(0, stop.index)).trim(), hidden: hidden + 1, thoughts, tools };
    if (!open) return { text: (shown + remaining).trim(), hidden, thoughts, tools };
    const tag = open[1] ?? open[2];
    if (/think|reason|思考/i.test(tag)) thoughts++;
    else if (/tool/i.test(tag)) tools++;
    else hidden++;
    shown += remaining.slice(0, open.index) + "\n";
    const suffix = remaining.slice(open.index + open[0].length);
    // Tags come exclusively from the finite grammar above. Preserve original
    // offsets even for characters whose lowercase form is longer.
    const end = new RegExp(open[1] ? "</" + tag + ">" : "\\[/" + tag + "\\]", "iu").exec(suffix)?.index ?? -1;
    if (end < 0 || inner.test(suffix.slice(0, end)))
      return { text: shown.trim(), hidden: hidden + 1, thoughts, tools };
    remaining = suffix.slice(end + tag.length + 3);
  }
  throw Error("limit");
}
const marker =
  /^(?:#{1,6}\s+|\*\*)?(assistant|user|system|developer|human|tool|you|model|助手|助理|用户|用戶|系统|系統|工具|アシスタント|ユーザー|システム|사용자|어시스턴트|시스템)(?:\*\*)?\s*(?:(?:[:：](?:\*\*)?)\s*(.*))?$/iu;
// "Model:" can be a file-wide export header, not the author of any turn.
const assistant = /^(?:assistant|助手|助理|アシスタント|어시스턴트)$/iu;
export function readChat(raw: string): Parsed {
  // A hidden attachment may itself contain a transcript. Remove it before
  // looking for any speaker boundaries, including nested role headings.
  let transcript = raw;
  if (/^---[ \t]*\r?\n/.test(raw)) {
    const end = /\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
    if (!end) return { kind: "lm", rows: [], hidden: 1 };
    transcript = raw.slice(end.index + end[0].length);
  }
  const safe = visible(transcript);
  const rows: Draft[] = [];
  let hasRole = false,
    collect = false,
    turn = 0,
    edit = false,
    hidden = safe.hidden,
    fence = "",
    pieces: string[] = [];
  const flush = () => {
    const text = pieces.join("\n").trim();
    if (collect && text) rows.push({ text, turn, origin: "lm", complete: true, edit });
    else if (text && hasRole) hidden++;
    pieces = [];
    edit = false;
  };
  for (const line of safe.text.replace(/\r\n?/g, "\n").split("\n")) {
    const plain = line.trim();
    if (!fence && /^---$/.test(plain)) {
      flush();
      collect = false;
      continue;
    }
    const role = marker.exec(plain);
    // Never expose a quoted role whose boundary is ambiguous inside a fence.
    if (role && fence) {
      hasRole = true;
      hidden++;
      break;
    }
    if (role) {
      flush();
      hasRole = true;
      // A speaker may introduce an attachment on the same line. Its contents
      // can contain additional speaker headings, so stop before parsing them.
      if (role[2] && outside.test(role[2])) {
        hidden++;
        break;
      }
      collect = assistant.test(role[1]);
      if (collect) turn++;
      if (role[2]) pieces.push(role[2]);
      continue;
    }
    const tick = /^(```|~~~)/.exec(plain)?.[1];
    if (tick) fence = !fence ? tick : fence === tick ? "" : fence;
    if (
      !fence &&
      collect &&
      /^(?:#{1,6}\s*)?(?:edited(?: by user)?|用户修改|用戶修改|編集済み|수정됨)(?:[:：](.*))?$/iu.test(plain)
    ) {
      flush();
      edit = true;
      const value = plain.replace(/^[^:：]*[:：]?\s*/u, "");
      if (value) pieces.push(value);
    } else pieces.push(line);
  }
  flush();
  const audit = { hidden, thoughts: safe.thoughts, tools: safe.tools };
  if (hasRole) return { kind: "lm", rows, ...audit };
  return {
    kind: "manual",
    ...audit,
    rows: safe.text ? [{ text: safe.text, origin: "manual", complete: true, turn: 1 }] : [],
  };
}
export function readOllama(data: ServiceObject[]): Parsed {
  const result = ollamaStream(data.map((v, i) => ({ line: i + 1, data: v })));
  if (["conflict", "error", "refused"].includes(result.status)) throw Error("stream");
  const tools = data.reduce((n, v) => {
    const m = v.message as ServiceObject | undefined;
    return (
      n +
      (Array.isArray(m?.tool_calls) ? m.tool_calls.length : Array.isArray(v.tool_calls) ? v.tool_calls.length : 0)
    );
  }, 0);
  const request = data.find((v) => typeof v.request_id === "string")?.request_id;
  return {
    kind: "ollama",
    thoughts: result.reasoning,
    tools,
    rows: [
      {
        turn: 1,
        origin: "ollama",
        text: result.text,
        complete: result.status === "complete",
        stop: result.status === "complete" ? undefined : tools ? "tool" : "interrupted",
        event: request ? JSON.stringify(["ollama", result.model, request]) : undefined,
      },
    ],
  };
}
