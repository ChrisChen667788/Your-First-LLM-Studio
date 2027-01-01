import {
  isRecord,
  readObject,
  type ServiceObject as Obj,
} from "@/features/benchmark/portable-service-parser";
import { alias, clean, hiddenChannel, key, records, requireExport, state } from "./excerpt-source-core";
import { readExport } from "./excerpt-source";
import { turnOf, modelOf, type Picked, type Source } from "./excerpt-scope";
import { bookKey } from "./locate-memory";
import type { FairAttempt } from "./fair-workflow";

// File handles are not serialized, retained by a global index or used until a second explicit grant.
const opened = new WeakMap<Source, File>();
export function rememberFile(source: Source, file: File) {
  opened.set(source, file);
  return source;
}
export const originalFile = (p: Picked) => opened.get(p.source);
export const levels = ["draft", "sent", "received", "actual"] as const;
export type Level = (typeof levels)[number];
export const roles = ["user", "system", "developer", "assistant", "instructions", "tool", "unknown"] as const;
export const notes = [
  "original",
  "correction",
  "asked",
  "hint",
  "answer",
  "annotation",
  "unrelated",
  "subtotal",
  "edited",
  "other",
] as const;
export type Note = (typeof notes)[number];
export type Segment = {
  role: (typeof roles)[number];
  text: string;
  note: Note;
  hidden: boolean;
  omitted: boolean;
  boundary: number;
  group?: string;
};
export type Budget = {
  output?: number;
  source: "explicit" | "default" | "unknown";
  loaded?: number;
  nominal?: number;
  input?: number;
  reserve?: number;
  reasoning?: number;
  visible?: number;
  shared?: boolean;
  temperature?: number;
};
export type Trace = {
  request: string;
  reply?: string;
  identity?: string;
  model?: string;
  task: string;
  branch: string;
  ordinal?: number;
  layers: Partial<Record<Level, Segment[]>>;
  budget: Budget;
  state: FairAttempt["status"];
  startMs?: number;
  endMs?: number;
  deliveredMs?: number;
  answer: string;
  edited: boolean;
  adopted: boolean;
  version?: string;
  parent?: string;
  domain: string;
  method: "first" | "fixed" | "best" | "unknown";
  conflict: boolean;
  interrupted: boolean;
  missing: boolean;
};
const obj = (data: unknown): Obj => (isRecord(data) ? data : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");
const number = (v: unknown, min = 0) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min ? v : undefined;
const id = (v: unknown) => alias(v) ?? (number(v) !== undefined ? String(v) : undefined);
function blocks(payload: unknown): Segment[] {
  const items: Segment[] = [];
  const add = (role: unknown, element: unknown, boundary: number, meta: Obj = {}) => {
    const v = obj(element),
      type = v.type;
    const protectedRole =
      ["thinking", "reasoning", "analysis"].includes(String(role)) || type === "reasoning_content";
    const text =
      typeof element === "string"
        ? element
        : !type || ["input_text", "text", "output_text"].includes(String(type))
          ? str(v.text ?? v.content)
          : "";
    const shown = clean(text);
    const opaque =
      protectedRole ||
      hiddenChannel(meta) ||
      hiddenChannel(v) ||
      !!v.file ||
      !!meta.file ||
      !!v.attachment ||
      !!meta.attachment ||
      !text ||
      !shown.text ||
      shown.thoughts ||
      shown.blocked ||
      meta.masked === true ||
      v.masked === true;
    const tag = v.note ?? meta.note;
    const note = notes.find((x) => x === tag) ?? (meta.edited === true ? "edited" : "other");
    items.push({
      role: roles.find((r) => r === role) ?? "unknown",
      text: opaque ? "" : text,
      hidden: opaque,
      omitted: !!(
        v.truncated ||
        meta.truncated ||
        v.omitted ||
        meta.omitted ||
        /(?:…|\[\s*(?:truncated|omitted|snip|省略|略)\s*\]|\.{3}\s*$)/imu.test(text)
      ),
      boundary,
      note,
      group: id(v.group ?? meta.group),
    });
    requireExport(items.length <= 256);
  };
  const p = obj(payload);
  if (hiddenChannel(p) || p.masked === true) {
    add("unknown", "", 0, p);
    return items;
  }
  if (p.instructions !== undefined) add("instructions", p.instructions, -1);
  if (p.system !== undefined) add("system", p.system, -2);
  const input =
    typeof payload === "string" || Array.isArray(payload)
      ? payload
      : (p.messages ?? p.input ?? p.prompt ?? p.text);
  if (typeof input === "string") add(p.role ?? (p.input !== undefined ? "user" : "unknown"), input, 0, p);
  else if (Array.isArray(input))
    input.forEach((msg, i) => {
      const v = obj(msg);
      if (Array.isArray(v.content) && v.content.length) v.content.forEach((part) => add(v.role, part, i, v));
      else add(v.role, v.type && v.type !== "message" ? msg : (v.content ?? msg), i, v);
    });
  return items;
}
function budget(r: Obj): Budget {
  const req = obj(r.sent ?? r.request ?? r),
    effective = obj(r.effective),
    usage = obj(r.usage ?? obj(r.response).usage);
  const explicit = number(
    req.max_output_tokens ?? req.max_completion_tokens ?? req.max_tokens ?? obj(req.options).num_predict,
    1,
  );
  const output = number(effective.output ?? effective.max_tokens, 1) ?? explicit;
  const temperature = effective.temperature ?? req.temperature ?? obj(req.options).temperature;
  return {
    output,
    source:
      output === undefined
        ? "unknown"
        : effective.source === "default"
          ? "default"
          : explicit === output
            ? "explicit"
            : "unknown",
    temperature:
      typeof temperature === "number" && Number.isFinite(temperature) && temperature >= 0
        ? temperature
        : undefined,
    loaded: number(effective.loadedContext, 1),
    nominal: number(r.context_limit, 1),
    reserve: number(effective.reserve),
    input: number(usage.input_tokens ?? usage.prompt_tokens ?? r.prompt_eval_count),
    reasoning: number(usage.reasoning_tokens ?? obj(usage.output_tokens_details).reasoning_tokens),
    visible: number(usage.visible_tokens),
    shared: typeof effective.shared === "boolean" ? effective.shared : undefined,
  };
}
function row(r: Obj, index: number, overrides: Partial<Trace> = {}): Trace {
  const response = obj(r.response);
  const layers: Trace["layers"] = {};
  for (const k of levels) {
    const input =
      r[k] ??
      (k === "sent"
        ? (r.request ??
          r.body ??
          (r.input !== undefined || r.messages !== undefined || r.prompt !== undefined ? r : undefined))
        : undefined);
    const segments = blocks(input);
    if (segments.length) layers[k] = segments;
  }
  const domain = JSON.stringify([
    id(r.instance ?? r.instance_id),
    id(r.boot ?? r.boot_id),
    id(r.run_id ?? r.evalId),
  ]);
  const reply = id(r.response_id ?? response.id ?? r.reply_id);
  const request = id(r.request_id ?? r.requestId ?? obj(r.request).id ?? r.custom_id);
  const raw = str(r.answer ?? response.output_text ?? response.output ?? obj(response.message).content);
  const answer =
    r.error ||
    response.error ||
    hiddenChannel(r) ||
    hiddenChannel(response) ||
    hiddenChannel(obj(response.message))
      ? ""
      : clean(raw).text;
  const status = r.status ?? response.status;
  const interrupted =
    !!r.interrupted ||
    !!response.interrupted ||
    !!obj(r.usage ?? response.usage).interrupted ||
    ["timeout", "interrupted", "cancelled", "aborted", "incomplete"].includes(String(status));
  return {
    domain,
    request: JSON.stringify([domain, request ?? reply ?? ["row", index]]),
    branch: id(r.branch) ?? "0",
    reply,
    model: alias(r.model ?? response.model ?? obj(r.request).model),
    task: id(r.task ?? r.task_id) ?? "1",
    ordinal: number(r.ordinal ?? r.sequence, 1),
    startMs: number(r.startMs),
    endMs: number(r.endMs),
    deliveredMs: number(r.deliveredMs),
    answer,
    layers,
    budget: budget(r),
    edited: r.edited === true || state(r) === "edited",
    adopted: r.adopted === true,
    missing: r.missing === true,
    version: id(r.evidence ?? r.sourceVersion),
    interrupted,
    parent: id(r.previous_response_id ?? obj(r.request).previous_response_id),
    state:
      status === "rejected" || r.rejected === true
        ? "rejected"
        : status === "late"
          ? "late"
          : interrupted || state(r) === "failed" || state(response) === "failed"
            ? "failed"
            : answer
              ? "success"
              : "unknown",
    method: r.method === "first" || r.method === "fixed" || r.method === "best" ? r.method : "unknown",
    conflict: false,
    ...overrides,
  };
}
function expand(r: Obj, n: number) {
  const response = obj(r.response),
    choices = r.choices ?? response.choices;
  if (!Array.isArray(choices)) return [row(r, n)];
  requireExport(choices.length > 0 && choices.length <= 64);
  const branches = new Set<number>();
  return records(choices).map((o, j) => {
    const i = number(o.index);
    requireExport(i === undefined ? choices.length === 1 && o.index === undefined : !branches.has(i));
    branches.add(i ?? 0);
    const branch = String(number(o.index) ?? j);
    const rid = id(response.id ?? r.response_id ?? r.id);
    const failed =
      o.finish_reason === "error" || !!o.error || !!obj(o.message).error || !!obj(o.message).refusal;
    const answer =
      failed || hiddenChannel(o) || hiddenChannel(obj(o.message))
        ? ""
        : clean(str(obj(o.message).content ?? o.text)).text;
    const trace = row({ ...r, response_id: rid, answer }, n, {
      branch,
      identity: key("completion", rid, branch),
    });
    if (failed || ["length", "content_filter"].includes(String(o.finish_reason))) {
      trace.interrupted = true;
      trace.state = "failed";
    }
    return trace;
  });
}
const messageRole = (m: Obj) => m.role ?? (Array.isArray(m.versions) ? obj(m.versions[0]).role : undefined);
function chat(root: Obj, items: Obj[]) {
  const out: Trace[] = [];
  const history: Obj[] = [];
  let task = 0,
    total = 0;
  for (const m of items) {
    const role = messageRole(m);
    requireExport(typeof role === "string");
    if (role === "user" || role === "human") task++;
    if (role !== "assistant") {
      const variants = m.versions === undefined ? [m] : records(m.versions);
      const selected = number(m.currentlySelected) ?? (variants.length === 1 ? 0 : -1);
      history.push(variants[selected] ? { ...variants[selected], role } : { role, hidden: true });
      continue;
    }
    // A conversation is a draft, never proof of what the service received.
    const version = m.versions === undefined ? [m] : records(m.versions);
    for (const [position, v] of version.entries()) {
      const old = out.length;
      total += JSON.stringify(history).length;
      requireExport(total <= 4 * 1048576);
      requireExport(!v.role || v.role === role);
      const reply = id(v.response_id ?? v.request_id ?? v.id);
      const turn = readExport(JSON.stringify({ messages: [{ ...v, role: "assistant" }] })).turns[0];
      const scoped = {
        ...v,
        instance: v.instance ?? root.instance,
        boot: v.boot ?? root.boot,
        response_id: reply,
        branch: v.branch ?? (v.request_id !== undefined && version.length > 1 ? String(position) : undefined),
        task: v.task ?? String(task || 1),
        answer: turn.text,
        draft: v.draft ?? history,
      };
      out.push(
        row(scoped, old, { identity: turn.identity, model: turn.model, edited: turn.status === "edited" }),
      );
    }
    // Do not treat alternative replies as conversation ancestors.
    if (version.length === 1 && messageRole(items[items.indexOf(m) + 1] ?? {}) === "user")
      history.push({ ...version[0], role });
    requireExport(out.length <= 256);
  }
  return out;
}
function decode(raw: string): Trace[] {
  const t = raw.trim();
  if (!/^[\[{]/u.test(t)) return [row({ draft: t }, 0)];
  if (t.startsWith("[")) return records(readObject('{"data":' + t + "}").data).flatMap(expand);
  let r: Obj;
  try {
    r = readObject(t);
  } catch {
    const rows = t.split(/\r?\n/).filter((s) => s.trim());
    requireExport(rows.length <= 256);
    return rows.flatMap((v, i) => expand(readObject(v, i + 1), i));
  }
  if (Array.isArray(r.records)) return records(r.records).flatMap(expand);
  const result = obj(r.results);
  if (Array.isArray(result.results)) {
    const turns = readExport(t).turns;
    return records(result.results).map((v, i) => {
      const run = id(r.evalId ?? v.evaluationId),
        cell = turns[i];
      const prompt = obj(v.prompt);
      return row(
        {
          ...v,
          run_id: run,
          request_id: v.id,
          answer: cell.text,
          task: cell.task,
          draft: prompt.raw ?? v.prompt,
        },
        i,
        {
          reply: id(v.id),
          identity: cell.identity,
          model: cell.model,
          conflict: !run || !cell.identity,
          state: cell.status === "failed" ? "failed" : "success",
        },
      );
    });
  }
  if (
    Array.isArray(r.messages) &&
    r.request === undefined &&
    r.actual === undefined &&
    r.request_id === undefined &&
    r.response_id === undefined &&
    r.response === undefined &&
    r.messages.some((m) => messageRole(obj(m)) === "assistant")
  ) {
    const items = records(r.messages);
    requireExport(!r.history && !items.some((m) => Object.hasOwn(m, "parentId")));
    return chat(r, items);
  }
  if (Array.isArray(r.turns))
    return records(r.turns)
      .filter((v) => v.kind !== "check")
      .map((v, i) =>
        row(
          {
            task: String(i + 1),
            response_id: v.id,
            draft: { messages: [{ role: "user", content: v.prompt }] },
            answer: v.response,
            model: v.resolvedModel,
          },
          i,
          { identity: key("studio", v.id) },
        ),
      );
  return expand(r, 0);
}
export function readTrace(raw: string) {
  requireExport(
    raw.trim().length > 0 &&
      raw.length <= 1048576 &&
      new TextEncoder().encode(raw).length <= 1048576 &&
      !raw.includes("\0"),
  );
  const decoded = decode(raw);
  requireExport(decoded.length > 0 && decoded.length <= 256);
  const unique = new Map<string, Trace>();
  for (const trace of decoded) {
    requireExport(
      Object.keys(trace.layers).length > 0 ||
        trace.parent ||
        trace.state === "failed" ||
        trace.state === "rejected",
    );
    const k = JSON.stringify([trace.request, trace.branch]);
    const old = unique.get(k);
    if (!old) unique.set(k, trace);
    else if (JSON.stringify(old) !== JSON.stringify(trace)) {
      old.conflict = true;
      trace.conflict = true;
      unique.set(k + ":" + unique.size, trace);
    }
  }
  return [...unique.values()];
}
export async function readTraceFile(file: File, expected?: Source) {
  requireExport(file.size > 0 && file.size <= 1048576);
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  if (expected) requireExport((await bookKey(text)) === expected.hash);
  return readTrace(text.replace(/^\uFEFF/u, ""));
}
export function binding(trace: Trace, p: Picked) {
  const t = turnOf(p);
  const idParts = t.identity ? (JSON.parse(t.identity) as string[]) : [];
  const raw = idParts[1] || p.alias.trim();
  if (raw && trace.parent === raw) return "conflict";
  if (trace.conflict || (trace.model && modelOf(p) && trace.model !== modelOf(p))) return "conflict";
  if (trace.answer && p.pieces.answer && !trace.answer.includes(p.pieces.answer.text)) return "conflict";
  if (t.kind === "result") return trace.identity && trace.identity === t.identity ? "exact" : "conflict";
  if (trace.identity && t.identity) return trace.identity === t.identity ? "exact" : "conflict";
  if (raw && trace.reply) return trace.reply === raw ? "exact" : "conflict";
  return "manual";
}
// Only follow explicit, unique references in this instance; do not flatten sibling branches.
export function ancestry(rows: Trace[], leaf: Trace) {
  const chain: Trace[] = [];
  let active = leaf;
  const seen = new Set([leaf]);
  while (active.parent) {
    const hits = rows.filter((r) => r.domain === leaf.domain && r.reply === active.parent);
    if (hits.length !== 1 || seen.has(hits[0])) return { chain, missing: true };
    active = hits[0];
    chain.unshift(active);
    seen.add(active);
  }
  return { chain, missing: false };
}
