import type { LocalNode } from "./personal-json-document";
import type { History, HistoryEntry, HistorySlot, historyBudget } from "./portable-history";
import type { PortableContextData, PortableMessage, PortablePlan, PortableReply, PortableSide } from "./portable-types";

type Node = LocalNode | undefined;
const field = (node: Node, key: string) => (node?.kind === "object" ? node.children.get(key) : undefined);
function reject(): never {
  throw new Error("context");
}
function tag(node: Node) {
  if (!node || node.kind === "null") return;
  if (
    node.kind !== "string" ||
    !node.value ||
    node.value.trim() !== node.value ||
    node.value.length > 256 ||
    /[\p{Cc}\p{Cf}]/u.test(node.value)
  )
    reject();
  return node.value;
}
function count(node: Node, ms = false) {
  if (!node || node.kind === "null") return;
  const value = Number(node.token);
  if (
    node.kind !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    (ms ? value > 86400000 : !/^\d+$/.test(node.token) || !Number.isSafeInteger(value))
  )
    reject();
  return value;
}
function transcript(node: Node) {
  if (!node) return;
  if (node.kind !== "array" || node.children.size > 128) reject();
  const history: PortableMessage[] = [];
  for (const message of node.children.values()) {
    const role = tag(field(message, "role")),
      text = field(message, "content");
    if (
      message.kind !== "object" ||
      message.children.size !== 2 ||
      !text ||
      text.kind !== "string" ||
      !text.value.trim() ||
      (role !== "system" && role !== "developer" && role !== "assistant" && role !== "user")
    )
      reject();
    history.push({ role, content: text.value });
  }
  return history;
}
export function readContext(root: LocalNode, body: Node): PortableContextData | undefined {
  const meta = field(root, "studio"),
    usage = field(body, "usage");
  const supplied = tag(field(meta, "previousResponseId"));
  const native = field(body, "previous_response_id");
  const previous = tag(native);
  if (native && supplied && previous !== supplied) reject();
  const clock = tag(field(meta, "clock")),
    load = tag(field(meta, "load"));
  if (clock !== undefined && clock !== "request" && clock !== "dispatch" && clock !== "received") reject();
  if (load !== undefined && load !== "serial" && load !== "parallel") reject();
  const data: PortableContextData = {
    previous: previous ?? supplied,
    history: transcript(field(meta, "history")),
    input: count(field(usage, "input_tokens") ?? field(usage, "prompt_tokens") ?? field(body, "prompt_eval_count")),
    output: count(field(usage, "output_tokens") ?? field(usage, "completion_tokens") ?? field(body, "eval_count")),
    cached: count(
      field(field(usage, "input_tokens_details") ?? field(usage, "prompt_tokens_details"), "cached_tokens"),
    ),
    reasoning: count(
      field(field(usage, "output_tokens_details") ?? field(usage, "completion_tokens_details"), "reasoning_tokens"),
    ),
    elapsedMs: count(field(meta, "elapsedMs"), true),
    clock,
    load,
  };
  if ((data.cached ?? 0) > (data.input ?? Infinity) || (data.reasoning ?? 0) > (data.output ?? Infinity)) reject();
  return Object.values(data).some((v) => v !== undefined) ? data : undefined;
}

type PathFailure = "cycle" | "ambiguous" | "broken" | "inconsistent";
export type LocalPath = { issue?: PathFailure; messages: PortableMessage[]; linked: boolean; rounds: number[] };
const equal = (a: PortableMessage, b: PortableMessage | undefined) => a.role === b?.role && a.content === b.content;
const same = (a: PortableMessage[], b: PortableMessage[]) => a.length === b.length && a.every((m, i) => equal(m, b[i]));
// Index only confirmed receipts in this local worksheet. No provider lookups.
// Each reference expands into the frozen prompt and original assistant output.
export function contextIndex(plan: PortablePlan, entries: HistoryEntry[]) {
  const lookup = new Map<string, HistoryEntry[]>(),
    prompts = new Map(plan.tasks.map((t) => [t.id, t.prompt]));
  for (const entry of entries) {
    const key = entry.observation.reply.responseId;
    if (!key || (entry.duplicate && !entry.conflict)) continue;
    const list = lookup.get(key) ?? [];
    list.push(entry);
    lookup.set(key, list);
  }
  return function resolve(slot: HistorySlot, side: PortableSide): LocalPath {
    const current = slot.answer?.reply ?? slot.entries.at(-1)?.observation.reply;
    const linked = !!current?.context?.previous;
    const rounds: number[] = [];
    const fail = (issue: PathFailure) => ({ issue, linked, rounds, messages: [] });
    if (!current) return { linked: false, rounds, messages: [] };
    const chain: PortableReply[] = [current],
      seen = new Set<string>();
    if (current.responseId) seen.add(current.responseId);
    let key = current.context?.previous;
    while (key) {
      if (seen.has(key)) return fail("cycle");
      seen.add(key);
      const matches = lookup.get(key);
      if (!matches) return fail("broken");
      if (matches.length !== 1 || matches[0].conflict) return fail("ambiguous");
      const parent = matches[0].observation;
      if (parent.side !== side || parent.reply.state !== "complete" || !parent.reply.text.trim()) return fail("broken");
      chain.push(parent.reply);
      rounds.push(parent.reply.round);
      key = parent.reply.context?.previous;
    }
    const messages = [...(chain.at(-1)?.context?.history ?? [])];
    for (let i = chain.length - 1; i > 0; i--) {
      const parent = chain[i],
        prompt = prompts.get(parent.id);
      if (!prompt) return fail("broken");
      messages.push({ role: "user", content: prompt }, { role: "assistant", content: parent.text });
      const declared = chain[i - 1].context?.history;
      if (declared && !same(messages, declared)) return fail("inconsistent");
    }
    return { messages, linked, rounds };
  };
}

export function comparePaths(a: LocalPath, b: LocalPath) {
  const problem = a.issue ?? b.issue;
  if (problem) return { status: problem } as const;
  const end = Math.max(a.messages.length, b.messages.length);
  let index = 0;
  while (index < end && a.messages[index] && equal(a.messages[index], b.messages[index])) index++;
  if (index === end) return { status: "aligned" } as const;
  // If the first divergence is an assistant message, the user turn needs
  // replay too. Include the current task once per side. Missing context
  // must never be represented as a zero-cost repair.
  const tail = (path: LocalPath) => {
    const start = path.messages[index]?.role === "assistant" ? Math.max(0, index - 1) : index;
    return 1 + path.messages.slice(start).filter((m) => m.role === "user").length;
  };
  return { status: "different", first: index + 1, A: tail(a), B: tail(b) } as const;
}

type TaskHistory = History["tasks"][number];
export function waitRange(task: TaskHistory, side: PortableSide) {
  const latest = task.latest[side],
    target = latest.answer?.reply,
    stamp = target?.context;
  if (
    !target?.model ||
    !target.template ||
    target.mode === "unknown" ||
    !latest.backed ||
    latest.drift ||
    latest.path.issue ||
    stamp?.cached == null ||
    !stamp.load ||
    !stamp.clock ||
    stamp.clock === "received"
  )
    return;
  const ms: number[] = [];
  for (const round of task.rounds) {
    const slot = round[side],
      reply = slot.answer?.reply,
      c = reply?.context;
    if (
      !reply ||
      !slot.backed ||
      slot.drift ||
      slot.path.issue ||
      reply.model !== target.model ||
      reply.template !== target.template ||
      reply.mode !== target.mode ||
      c?.elapsedMs == null ||
      c.elapsedMs <= 0 ||
      c.load !== stamp.load ||
      c.clock !== stamp.clock ||
      c.cached !== stamp.cached ||
      !same(latest.path.messages, slot.path.messages)
    )
      continue;
    ms.push(c.elapsedMs);
  }
  if (ms.length < 2) return;
  return { min: Math.min(...ms), max: Math.max(...ms), count: ms.length, clock: stamp.clock, load: stamp.load };
}

export function savedWait(history: History, budget: ReturnType<typeof historyBudget>) {
  const requests = history.tasks.length * 2 - budget.total;
  const fallback = { requests };
  if (!requests) return fallback;
  let min = 0,
    max = 0;
  // Parallel durations overlap. Never add them, or mix queue-inclusive
  // durations with measurements starting at dispatch.
  for (const task of history.tasks) {
    for (const side of ["A", "B"] as const) {
      if (budget[side].includes(task.task.line)) continue;
      const range = waitRange(task, side);
      if (!range || range.load !== "serial" || range.clock !== "request") return fallback;
      min += range.min;
      max += range.max;
    }
  }
  return { requests, wait: { min, max } };
}
