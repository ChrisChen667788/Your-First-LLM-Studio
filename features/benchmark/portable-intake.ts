import { readLocalDocument } from "./personal-json-document";
import type { PortablePlan, PortableSide } from "./portable-types";
import type { ScoredReply } from "./portable-review";
import { reviewReturn, type Scope, type ScopeReturn } from "./portable-scope";
import { parsePortableResponses } from "./portable-responses";
import { batchBytes, batchLines } from "./personal-json-batch";

export type IntakeEntry = { line: number; prompt?: string; reply: string; manual?: boolean; paired?: boolean };
export type IntakeProps = {
  plan: PortablePlan;
  active: Scope;
  rows: ScoredReply[];
  accept: (side: PortableSide, stage: import("./portable-types").PortableStage) => boolean;
};
export const limits = { files: 8, bytes: batchBytes, lines: batchLines, perImport: 12 };
export function compact(text: string) {
  // Remove whitespace outside strings only. Preserve numeric spelling and
  // escaped keys so duplicate fields cannot disappear in JSON.parse/stringify.
  return text.replace(/"(?:\\.|[^"\\])*"|[\t\n\r ]+/g, (s) => (s[0] === '"' ? s : ""));
}
export function prepareIntake(
  plan: PortablePlan,
  active: Scope,
  rows: ScoredReply[],
  side: PortableSide,
  entries: IntakeEntry[],
): ScopeReturn {
  if (!entries.length || entries.length > limits.perImport) return { issue: "size", line: 1 };
  const packets: string[] = [],
    manual = new Set<number>();
  for (const [i, entry] of entries.entries()) {
    const line = i + 1,
      task = plan.tasks.find((t) => t.line === entry.line);
    if (!task || !active[side].includes(task.line)) return { issue: "outside", line };
    const body = readLocalDocument(entry.reply).root;
    if (!body || body.kind !== "object") return { issue: "file", line };
    const get = (k: string) => body.children.get(k);
    if (get("scope") && get("scope")?.value !== active.scope) return { issue: "scope", line };
    if (get("side") && get("side")?.value !== side) return { issue: "outside", line };
    if (["batch", "batch_id"].some((k) => get(k) && get(k)?.value !== plan.batch)) return { issue: "scope", line };
    if (get("prompt") && (get("prompt")?.kind !== "string" || get("prompt")?.value !== task.prompt))
      return { issue: "prompt", line };
    if (get("round") && get("round")?.token !== String(active.round)) return { issue: "round", line };
    if (entry.prompt === undefined || entry.manual) manual.add(line);
    const head = JSON.stringify({ scope: active.scope, side, custom_id: task.id, prompt: entry.prompt ?? null });
    packets.push(head.slice(0, -1) + ',"reply":' + compact(entry.reply) + "}");
  }
  const result = reviewReturn(plan, active, rows, packets.join("\n"), manual);
  if ("stage" in result)
    for (const [index, r] of result.stage.replies.entries()) {
      if (entries[index].paired && entries[index].prompt !== undefined && r.association === "manual")
        r.association = "paired";
    }
  return result;
}

export type Material = "plain" | "raw" | "request" | "pair";
export type Problem =
  | "invalid"
  | "batch"
  | "endpoint"
  | "ambiguous"
  | "request"
  | "reply"
  | "error"
  | "scope"
  | "prompt"
  | "duplicate"
  | "unbound";
export type PairRow = {
  key: string;
  id?: string;
  question?: number;
  prompt?: string;
  reply?: string;
  inputShape?: string;
  display?: string;
  problem?: Problem;
  source: string[];
  failures: number;
  copies: number;
  manual: boolean;
  endpoint?: string;
};
export type MaterialFile = { text: string; lines: string[]; bytes: number; index: number };
export type IntakeProblem = "size" | "lines" | "files" | "encoding" | "read";
export class IntakeError extends Error {
  constructor(readonly problem: IntakeProblem) {
    super(problem);
  }
}
export function inspectFiles(files: readonly Blob[]) {
  if (!files.length || files.length > limits.files) throw new IntakeError("files");
  if (files.some((f) => f.size > limits.bytes)) throw new IntakeError("size");
  return files.reduce((total, f) => total + f.size, 0);
}
export async function readMaterial(files: readonly Blob[], current: () => boolean, single = false) {
  inspectFiles(files);
  if (single && files.length !== 1) throw new IntakeError("files");
  const parts: MaterialFile[] = [];
  for (const [index, file] of files.entries()) {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    for (let off = 0; off < file.size; off += 16384) {
      if (!current()) return;
      const block = await file.slice(off, off + 16384).arrayBuffer();
      if (!current()) return;
      try {
        text += decoder.decode(block, { stream: off + 16384 < file.size });
      } catch {
        throw new IntakeError("encoding");
      }
    }
    const lines = text.replace(/(?:\r\n|\r|\n)$/, "").split(/\r\n?|\n/);
    if (lines.length > limits.lines) throw new IntakeError("lines");
    parts.push({ text, lines, bytes: file.size, index: index + 1 });
  }
  return current() ? parts : undefined;
}
type EventRow = {
  ref: string;
  id?: string;
  bad?: Problem;
  kind?: "ask" | "ok" | "failed";
  prompt?: string;
  reply?: string;
  endpoint?: string;
  manual?: boolean;
  signature?: string;
  inputShape?: string;
  display?: string;
  wrongBatch?: boolean;
  channel?: "chat" | "responses";
};
const allowed = ["/v1/chat/completions", "/v1/responses"];
const validId = (v: unknown): v is string =>
  typeof v === "string" && !!v && v.trim() === v && v.length <= 256 && !/[\p{Cc}\p{Cf}]/u.test(v);
type RecordValue = Record<string, unknown>;
const object = (o: unknown): o is RecordValue => !!o && typeof o === "object" && !Array.isArray(o);
function extractMessages(input: unknown) {
  if (
    !Array.isArray(input) ||
    !input.length ||
    !input.every(
      (m) =>
        object(m) &&
        ["user", "assistant", "system", "developer"].includes(String(m.role)) &&
        typeof m.content === "string",
    )
  )
    return;
  const last = input.at(-1);
  if (last.role === "user") return last.content as string;
}
function unpack(
  raw: string,
  ref: string,
  plan: PortablePlan,
  scope: Scope,
  side: PortableSide,
  loose: boolean,
): EventRow {
  const root = readLocalDocument(raw).root;
  if (!root || root.kind !== "object") return { ref, bad: "invalid" };
  const data = JSON.parse(raw) as RecordValue;
  const id = data.custom_id ?? data.request_id;
  const base: EventRow = { ref, id: validId(id) ? id : undefined };
  const problem = (bad: Problem) => ({ ...base, bad });
  if (
    ["batch", "batch_id"].some((k) => Object.hasOwn(data, k) && data[k] !== plan.batch) ||
    ("scope" in data && data.scope !== scope.scope)
  )
    return { ...problem("batch"), wrongBatch: true };
  if (
    ("side" in data && data.side !== side) ||
    ("round" in data && root.children.get("round")?.token !== String(scope.round))
  )
    return problem("scope");
  if (
    id === "studio-example-only" ||
    ("request_id" in data && "custom_id" in data && data.request_id !== data.custom_id)
  )
    return problem("invalid");
  if ((!loose || "custom_id" in data || "request_id" in data) && !base.id) return problem("invalid");
  const url = data.url;
  if (
    ("url" in data && (typeof url !== "string" || !allowed.includes(url))) ||
    ("method" in data && data.method !== "POST")
  )
    return problem("endpoint");
  const nested = root.children.get("reply");
  const packet = nested?.kind === "object";
  if (nested && !packet) return problem("invalid");
  if (packet && !("prompt" in data)) return problem("prompt");
  if (data.status === "error" || data.status === "failed" || data.error != null) {
    return { ...base, kind: "failed", prompt: typeof data.prompt === "string" ? data.prompt : undefined };
  }
  const asResponse = packet || ["response", "error", "output", "message", "choices", "done"].some((k) => k in data);
  const body = object(data.body) ? data.body : data;
  const endpoint = typeof url === "string" ? url : undefined;
  if (!asResponse) {
    if (endpoint && !object(data.body)) return problem("invalid");
    const isChat = endpoint === allowed[0],
      isResponse = endpoint === allowed[1];
    if ((isChat && "input" in body) || (isResponse && "messages" in body) || ("messages" in body && "input" in body))
      return problem("endpoint");
    const input = body.messages ?? body.input;
    const prompt =
      typeof input === "string" && !isChat
        ? input
        : (extractMessages(input) ?? (!endpoint && input === undefined ? body.prompt : undefined));
    if (typeof prompt !== "string" || !prompt) return problem("invalid");
    if ("prompt" in data && data.prompt !== prompt) return problem("prompt");
    return {
      ...base,
      kind: "ask",
      prompt,
      signature: compact(raw),
      inputShape: JSON.stringify([
        body.messages,
        body.input,
        body.instructions,
        body.tools,
        body.previous_response_id,
        body.system,
      ]),
      endpoint,
      manual:
        !!body.instructions ||
        !!body.tools ||
        !!body.previous_response_id ||
        (Array.isArray(input) && input.length !== 1),
    };
  }
  const reply = packet ? raw.slice(nested.start, nested.end) : raw;
  if ("prompt" in data && typeof data.prompt !== "string") return problem("prompt");
  try {
    if (packet && ["error", "response", "status_code", "output", "choices", "message"].some((k) => k in data))
      return problem("invalid");
    const parsed = parsePortableResponses(reply);
    if (parsed.length !== 1 || parsed[0].choices.length !== 1) return problem("ambiguous");
    const state = parsed[0].choices[0].state;
    const container = packet ? data.reply : data;
    const response = object(container) && object(container.response) ? container.response.body : container;
    const channel = object(response)
      ? response.object === "response"
        ? "responses"
        : Array.isArray(response.choices)
          ? "chat"
          : undefined
      : undefined;
    if (parsed[0].info.id && base.id && parsed[0].info.id !== base.id) return problem("ambiguous");
    if (state === "invalid") return problem("invalid");
    return {
      ...base,
      id: base.id ?? parsed[0].info.id,
      kind: state === "error" ? "failed" : "ok",
      display: parsed[0].choices[0].text,
      reply,
      prompt: typeof data.prompt === "string" ? data.prompt : undefined,
      channel,
      endpoint,
      manual: !("scope" in data && "side" in data),
    };
  } catch {
    return problem("invalid");
  }
}
function groupRows(plan: PortablePlan, scope: Scope, side: PortableSide, mode: Material, records: EventRow[]) {
  const first = records[0],
    id = first.id;
  const question = plan.tasks.find((t) => t.id === id)?.line;
  const asks = records.filter((r) => r.kind === "ask"),
    answers = records.filter((r) => r.kind === "ok"),
    failures = records.filter((r) => r.kind === "failed");
  const item: PairRow = {
    key: id ? "id:" + id : "local:" + first.ref,
    source: records.map((r) => r.ref),
    id,
    question,
    failures: failures.length,
    copies: 0,
    manual: true,
  };
  const reject = (problem: Problem) => ({ ...item, problem });
  const bad = records.find((r) => r.bad)?.bad;
  if (bad) return reject(bad);
  if (question && !scope[side].includes(question)) return reject("scope");
  if (new Set(asks.map((r) => r.signature)).size > 1) return reject("ambiguous");
  const prompts = new Set(records.map((r) => r.prompt).filter((p) => p !== undefined));
  if (prompts.size > 1) return reject("ambiguous");
  item.prompt = [...prompts][0];
  item.endpoint = asks[0]?.endpoint;
  item.inputShape = asks[0]?.inputShape;
  if (question && item.prompt !== undefined && plan.tasks.find((t) => t.line === question)?.prompt !== item.prompt)
    return reject("prompt");
  if (!answers.length) return reject(failures.length ? "error" : "reply");
  const ok = answers[0];
  if (new Set(answers.map((a) => compact(a.reply!))).size > 1) return reject("ambiguous");
  item.copies = answers.length - 1 + Math.max(asks.length - 1, 0);
  if (!asks.length && item.prompt === undefined && mode === "pair") return reject("request");
  if (item.endpoint && ok.channel !== (item.endpoint === allowed[0] ? "chat" : "responses")) return reject("endpoint");
  if (ok.endpoint && ok.endpoint !== item.endpoint) return reject("endpoint");
  item.reply = ok.reply;
  item.display = ok.display;
  item.manual = !!asks[0]?.manual || !id || !question || item.prompt === undefined || !!ok.manual;
  if (id && !question && item.prompt === undefined) return reject("unbound");
  return item;
}
export async function pairMaterial(
  plan: PortablePlan,
  scope: Scope,
  side: PortableSide,
  files: MaterialFile[],
  mode: Material,
  current = () => true,
) {
  if (
    !files.length ||
    files.length > limits.files ||
    files.some((f) => f.bytes > limits.bytes || f.lines.length > limits.lines)
  )
    throw new IntakeError("size");
  if (mode === "plain" || mode === "raw") {
    const text = files[0].text;
    if (files.length !== 1 || !text.trim()) throw new IntakeError("files");
    if (mode === "plain") {
      const root = readLocalDocument(text).root;
      if (
        root?.kind === "object" &&
        ["custom_id", "response", "choices", "done", "studio", "reply", "scope", "batch_id", "request_id"].some((k) =>
          root.children.has(k),
        )
      )
        return [groupRows(plan, scope, side, "raw", [unpack(text, "1.1", plan, scope, side, true)])];
      return [
        {
          key: "local:1.1",
          source: ["1.1"],
          reply: JSON.stringify({ output: text, status: "complete" }),
          display: text,
          failures: 0,
          copies: 0,
          manual: true,
        } as PairRow,
      ];
    }
    return [groupRows(plan, scope, side, mode, [unpack(text, "1.1", plan, scope, side, true)])];
  }
  const groups = new Map<string, EventRow[]>();
  const isolated: PairRow[] = [];
  for (const f of files) {
    const events: EventRow[] = [];
    for (const [index, raw] of f.lines.entries()) {
      if (!current()) return;
      if (index % 16 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (!current()) return;
      }
      events.push(unpack(raw, f.index + "." + (index + 1), plan, scope, side, false));
    }
    if (events.some((e) => e.wrongBatch)) {
      isolated.push({
        key: "batch:" + f.index,
        source: events.map((e) => e.ref),
        problem: "batch",
        failures: 0,
        copies: 0,
        manual: true,
      });
      continue;
    }
    for (const event of events) {
      const key = event.id ? "task:" + event.id : "line:" + event.ref;
      const group = groups.get(key) ?? [];
      group.push(event);
      groups.set(key, group);
    }
  }
  return [...isolated, ...Array.from(groups.values(), (group) => groupRows(plan, scope, side, mode, group))];
}
