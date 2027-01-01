import { readChatLog } from "@/features/benchmark/portable-conversation";
import { isRecord, type ServiceObject as Row } from "@/features/benchmark/portable-service-parser";
import {
  alias,
  clean,
  cut,
  hiddenChannel,
  key,
  records,
  requireExport,
  state,
  thought,
  turn,
  type ExportTurn,
} from "./excerpt-source-core";

function answer(v: Row) {
  let content = v.content,
    source = v;
  if (v.type === "multiStep") {
    // A prior tool step or partial assistant thought is not the delivered answer.
    const last = records(v.steps).at(-1);
    if (!last || last.type !== "contentBlock") return { text: "", reasoning: last?.type === "reasoning" };
    source = last;
    content = last.content;
  }
  const gen = isRecord(source.genInfo) ? source.genInfo : {};
  let reasoning = thought(v) || thought(source);
  const pieces: string[] = [];
  if (typeof content === "string") pieces.push(content);
  else if (Array.isArray(content)) {
    for (const part of records(content)) {
      if (part.type === "thinking" || part.type === "reasoning") reasoning = true;
      if (
        (part.type === "text" || part.type === "output_text") &&
        typeof part.text === "string" &&
        !hiddenChannel(part) &&
        !part.file &&
        !part.attachment &&
        !part.source &&
        (!part.role || part.role === "assistant")
      )
        pieces.push(part.text);
    }
  }
  return {
    text: hiddenChannel(v) || hiddenChannel(source) ? "" : pieces.join("\n"),
    reasoning,
    model: alias(gen.indexedModelIdentifier),
    truncated: cut(source),
  };
}

export function chatJSON(root: Row, data: Row[]) {
  const turns: ExportTurn[] = [];
  const titleModel = alias(root.model) ?? alias(root.titleModel);
  function append(item: Row, task: number, attempt: number) {
    const body = answer(item);
    turns.push(
      turn(
        {
          kind: "chat",
          task: String(task),
          attempt: String(attempt),
          titleModel,
          model: alias(item.model) ?? body.model,
          identity: key("chat", item.response_id ?? item.request_id ?? item.id),
          status: state(item),
          evidence: alias(item.evidence ?? item.sourceVersion),
          reasoningOnly: body.reasoning,
          truncated: cut(item) || body.truncated,
        },
        item.error || item.hidden || item.refusal ? "" : body.text,
      ),
    );
  }
  if (isRecord(root.history) || data.some((r) => Object.hasOwn(r, "parentId"))) {
    const graph = readChatLog(JSON.stringify(root));
    // Graph order need not be chronological. Assign only explicit user parents.
    const tasks = graph.messages.filter((m) => m.role === "user").map((m) => m.number);
    const counts = tasks.map(() => 0);
    for (const m of graph.messages) {
      if (m.role !== "assistant") continue;
      const index = tasks.indexOf(m.parent ?? -1);
      requireExport(index >= 0);
      append(m.source, index + 1, ++counts[index]);
    }
    return turns;
  }
  let task = 0,
    attempt = 0;
  for (const item of data) {
    const versions = item.versions === undefined ? [item] : records(item.versions);
    requireExport(versions.length > 0 && versions.length + turns.length <= 512);
    const role = item.role ?? versions[0].role;
    requireExport(
      typeof role === "string" && versions.every((v) => !Object.hasOwn(v, "role") || v.role === role),
    );
    if (role === "user" || role === "human") {
      task++;
      attempt = 0;
    }
    if (role === "assistant") {
      if (!task) task = 1;
      for (const v of versions) append(v, task, ++attempt);
    }
  }
  return turns;
}

const label =
  /^(?:#{1,6}\s+|\*\*)?(assistant|user|system|developer|human|tool|you|model|助手|助理|用户|用戶|系统|系統|工具|アシスタント|ユーザー|システム|사용자|어시스턴트|시스템)(?:\*\*)?(?:\s+\(([^()]{1,160})\))?\s*(?:(?:[:：](?:\*\*)?)\s*(.*))?$/iu;
const response = /^(?:assistant|助手|助理|アシスタント|어시스턴트)$/iu;
const user = /^(?:human|user|you|用户|用戶|ユーザー|사용자)$/iu;
const edit = /^(?:#{1,6}\s*)?(?:edited(?: by user)?|用户修改|用戶修改|編集済み|수정됨)(?:[:：](.*))?$/iu;
const hidden =
  /^(?:#{1,6}\s*)?(?:\*\*)?(?:attachments?|retrieved content|retrieval|sources?|documents?|thinking|tool(?: call| result)?|context|附件|检索|檢索|系统提示|系統提示|添付|첨부|検索結果|검색 결과|思考|工具结果|工具結果)(?:[:：]|\*\*|$)/iu;

export function chatText(raw: string): ExportTurn[] {
  let transcript = raw;
  if (/^---[ \t]*\r?\n/.test(transcript)) {
    const end = /\r?\n---[ \t]*(?:\r?\n|$)/.exec(transcript);
    requireExport(end);
    transcript = transcript.slice(end.index + end[0].length);
  }
  const safe = clean(transcript, true);
  const turns: ExportTurn[] = [];
  let task = 0,
    attempt = 0,
    speaker = false,
    collect = false,
    edited = false;
  let pieces: string[] = [],
    model: string | undefined,
    titleModel: string | undefined,
    fence = "";
  const flush = () => {
    if (collect) {
      turns.push(
        turn(
          {
            kind: "chat",
            task: String(task),
            attempt: String(++attempt),
            status: edited ? "edited" : "normal",
            reasoningOnly: pieces.some((p) => p.includes("\0")),
            model,
            titleModel,
          },
          pieces.join("\n").replaceAll("\0", ""),
        ),
      );
      requireExport(turns.length <= 512);
    }
    collect = false;
    edited = false;
    pieces = [];
  };
  for (const row of safe.text.replace(/\r\n?/gu, "\n").split("\n")) {
    const line = row.trim();
    const m = label.exec(line);
    if (m) {
      if (fence) {
        speaker = true;
        break;
      }
      flush();
      if (!speaker && /^model$/iu.test(m[1])) titleModel = alias(m[3]);
      else speaker = true;
      if (m[3] && hidden.test(m[3])) break;
      if (user.test(m[1])) {
        task++;
        attempt = 0;
      }
      if (response.test(m[1])) {
        collect = true;
        if (!task) task = 1;
        model = alias(m[2]);
        if (m[3]) pieces.push(m[3]);
      }
      continue;
    }
    const tick = /^(\x60{3}|~~~)/.exec(line)?.[1];
    if (tick) fence = !fence ? tick : fence === tick ? "" : fence;
    if (!fence && line === "---") {
      flush();
      continue;
    }
    if (!collect) continue;
    const changed = !fence && edit.exec(line);
    if (changed) {
      flush();
      collect = true;
      edited = true;
      if (changed[1]) pieces.push(changed[1]);
    } else pieces.push(row);
  }
  flush();
  if (speaker || titleModel || /^(?:exported from|model):/imu.test(transcript)) {
    const last = turns.at(-1);
    if (last && (fence || safe.blocked)) last.truncated = true;
    return turns;
  }
  return [turn({ kind: "plain", task: "1", attempt: "1" }, transcript)];
}
