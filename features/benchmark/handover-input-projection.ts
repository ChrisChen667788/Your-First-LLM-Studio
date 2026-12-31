import type { InputFile, InputMessage } from "./handover-input-file";
import type { RecheckCall } from "./recheck-types";
import { equivalent, resultValue } from "./recheck-trace-core";
import { unionMs } from "./recheck-time";

export type TargetState = "kept" | "cut" | "partial" | "changed" | "missing" | "unknown";
type Retention = "kept" | "cut" | "partial";
export type ClippedMessage = { message: number; state: "cut" | "partial" };
type Retained = Map<number, Retention>;

export function renderedMessages({ rendered: r }: InputFile) {
  if (!r?.version || !r.text || !r.segments) return;
  const text = r.text;
  return r.segments.map(({ role, name, callId, start, end }) => ({
    role,
    name,
    callId,
    content: text.slice(start, end),
  }));
}

// A result can be duplicated in an explicit history and a resumed branch.
// Never pick the first row when two candidates disagree or have no ID.
export function findTarget(rows: InputMessage[] | undefined, target?: RecheckCall, spans?: Retained): TargetState {
  if (!rows || !target || !["returned", "failed"].includes(target.state) || target.result === undefined)
    return "unknown";
  const tools = rows.map((row, i) => ({ row, index: i + 1 })).filter(({ row }) => row.role === "tool");
  const hits = tools.filter(({ row }) => (target.id ? row.callId === target.id : row.name === target.name));
  if (!hits.length) {
    if (tools.some(({ row }) => (target.id ? !row.callId : !row.name))) return "unknown";
    return "missing";
  }
  if (!target.id && (hits.length !== 1 || hits.some(({ row }) => row.callId))) return "unknown";
  if (hits.some(({ row }) => row.name && row.name !== target.name)) return "unknown";
  const first = hits[0].row.content;
  if (hits.some(({ row }) => row.content !== first)) return "unknown";
  if (spans) {
    const states = hits.map((h) => spans.get(h.index));
    if (!states.includes("kept")) {
      if (states.includes(undefined)) return "unknown";
      return states.includes("partial") ? "partial" : "cut";
    }
  }
  return equivalent(resultValue(first), target.result) ? "kept" : "changed";
}

// Only compare neighboring projections. The caller must retain the gap
// between the client and a rendered result when the server log is absent.
type RoleMessage = Pick<InputMessage, "role" | "callId"> & { content?: unknown };
export type MessageDelta = { added: number; removed: number; different: number | null };
export function messageDelta(before: RoleMessage[], after: InputMessage[]): MessageDelta {
  // Matching by role cannot prove where an edit took place. Within each role
  // match equal text first, then count unmatched substitutions without picking
  // a winning index among parallel requests.
  const key = (m: RoleMessage) => JSON.stringify([m.role, m.role === "tool" ? m.callId : null]);
  const groups = new Map<string, { size: number; text: Map<string, number> }>();
  let comparable = true;
  for (const message of before) {
    const k = key(message);
    const group = groups.get(k) ?? { size: 0, text: new Map<string, number>() };
    group.size++;
    const t = message.content;
    if (typeof t === "string") group.text.set(t, (group.text.get(t) ?? 0) + 1);
    else comparable = false;
    groups.set(k, group);
  }
  let matched = 0,
    unchanged = 0;
  for (const row of after) {
    const group = groups.get(key(row));
    if (!group) continue;
    if (group.size > 0) {
      group.size--;
      matched++;
    }
    const count = group.text.get(row.content) ?? 0;
    if (count > 0) {
      group.text.set(row.content, count - 1);
      unchanged++;
    }
  }
  return {
    added: after.length - matched,
    removed: before.length - matched,
    different: comparable ? matched - unchanged : null,
  };
}

export function projectTokens(doc: InputFile, rows: InputMessage[] | undefined, targetId?: string) {
  const e = doc.effective;
  if (
    !e?.tokenizer ||
    !rows ||
    !e.renderedIds?.length ||
    !e.kept ||
    !e.inputIds ||
    !e.spans ||
    e.spans.length !== rows.length ||
    !rows.length
  )
    return;
  const spans = new Map<number, Retention>(),
    clipped: ClippedMessage[] = [];
  const grouped = new Map<
    string,
    { key: string; positions: Array<{ message: number; tokens: number }>; conflict: boolean }
  >();
  for (const { message, start, end } of e.spans) {
    let retained = 0;
    for (const range of e.kept) retained += Math.max(0, Math.min(end, range.end) - Math.max(start, range.start));
    const state = retained === end - start ? "kept" : retained === 0 ? "cut" : "partial";
    spans.set(message, state);
    if (state !== "kept") {
      clipped.push({ message, state });
      continue;
    }
    const row = rows[message - 1];
    if (row.role !== "tool" || !row.callId || row.callId !== targetId) continue;
    // Equal labels and a shared reference alone never establish a duplicate.
    const key = JSON.stringify([row.name, row.content, e.renderedIds.slice(start, end)]);
    const group = grouped.get(row.callId) ?? { key, positions: [], conflict: false };
    if (group.key !== key) group.conflict = true;
    group.positions.push({ message, tokens: end - start });
    grouped.set(row.callId, group);
  }
  const duplicates = [...grouped.values()].flatMap((g) => (g.conflict ? [] : g.positions.slice(1)));
  const duplicateTokens = duplicates.length ? duplicates.reduce((n, d) => n + d.tokens, 0) : null;
  const positions = new Set(duplicates.map((d) => d.message));
  const waits = doc.waits?.filter((w) => positions.has(w.message)) ?? [];
  const covered = new Set(waits.map((w) => w.message));
  const waitMs =
    waits.length && covered.size === positions.size && waits.every((w) => w.clock === waits[0].clock)
      ? unionMs(waits.map((w) => ({ start: w.startMs, end: w.endMs })))
      : null;
  return { spans, clipped, duplicateTokens, waitMs };
}
