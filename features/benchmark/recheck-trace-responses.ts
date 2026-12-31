import type { RecheckTrace } from "./recheck-types";
import {
  args,
  bag,
  body,
  consistent,
  identifier,
  name,
  Problem,
  requireTrace,
  visible,
  type Frame,
  type Bag,
  type Position,
} from "./recheck-trace-core";

// Output slots may interleave. Item ID identifies a streamed output item,
// call_id is the ID a host must use to return its result. Never substitute one.
type Slot = {
  id: string;
  type: string;
  line: number;
  end?: number;
  first?: number;
  tool?: string;
  call?: string;
  chunks: string;
  settled?: string;
  message?: string;
};
function complete(data: Bag, required = false) {
  requireTrace(data.error == null && data.status !== "failed", "upstream");
  requireTrace(
    ((data.status == null && !required) || data.status === "completed") &&
      data.incomplete_details == null &&
      data.truncated !== true,
    "incomplete",
  );
}
function message(d: Bag) {
  requireTrace(d.role === "assistant" && Array.isArray(d.content), "unsupported");
  return body(d.content, "output_text");
}
function kind(v: unknown) {
  requireTrace(v === "function_call" || v === "message" || v === "reasoning", "unsupported");
  return v;
}
function verifySlot(s: Slot, item: Bag) {
  requireTrace(item.id === s.id && item.type === s.type, "mixed");
  if (s.type === "function_call") {
    requireTrace(item.call_id === s.call && item.name === s.tool, "mixed");
    requireTrace(typeof item.arguments === "string", "arguments");
    if (s.settled !== undefined) requireTrace(item.arguments === s.settled, "mixed");
    if (s.chunks) requireTrace(item.arguments === s.chunks, "mixed");
    s.settled = item.arguments;
  } else if (s.type === "message") {
    const text = message(item);
    requireTrace((s.message === undefined || text === s.message) && (!s.chunks || text === s.chunks), "mixed");
    s.message = text;
  }
}
function project(trace: RecheckTrace, root: Bag, position: Position, slots?: Map<number, Slot>) {
  requireTrace(
    root.object === "response" &&
      !["choices", "messages", "message", "done"].some((key) => Object.hasOwn(root, key)),
    "mixed",
  );
  complete(root, true);
  consistent(trace, root.model);
  const output = root.output;
  requireTrace(Array.isArray(output), "unsupported");
  requireTrace(output.length <= 1024, "large");
  if (slots) requireTrace(output.length === slots.size, "incomplete");
  const calls = new Set<string>(),
    seen = new Set<string>();
  for (const [i, item] of output.entries()) {
    requireTrace(bag(item), "unsupported");
    const slot = slots?.get(i);
    trace.line = position(item);
    complete(item);
    if (slots) {
      requireTrace(slot?.end, "incomplete");
      verifySlot(slot, item);
    }
    if (item.id != null) {
      const id = identifier(item.id);
      requireTrace(!seen.has(id), "duplicate");
      seen.add(id);
    }
    switch (kind(item.type)) {
      case "message": {
        const text = visible(message(item));
        trace.text ||= !!text;
        trace.final = text;
        break;
      }
      case "function_call": {
        const id = identifier(item.call_id);
        requireTrace(!calls.has(id), "ambiguous");
        calls.add(id);
        requireTrace(calls.size <= 32, "large");
        requireTrace(typeof item.arguments === "string", "arguments");
        trace.calls.push({
          id,
          name: name(item.name),
          args: args(item.arguments),
          state: "missing",
          line: slot?.line ?? trace.line,
          message: i + 1,
          argsLine: slot?.first ?? trace.line,
          endLine: slot?.end ?? trace.line,
        });
        trace.final = undefined;
        break;
      }
    }
  }
  // Custom function_call output never proves the host executed it. A message
  // in this same response cannot serve as the follow-up after a tool result.
  if (trace.calls.length) trace.final = undefined;
  requireTrace(trace.calls.length || trace.text, "incomplete");
}

export function responses(trace: RecheckTrace, frames: Frame[], position: Position) {
  if (frames.length === 1 && frames[0].data.object === "response") return project(trace, frames[0].data, position);
  const slots = new Map<number, Slot>(),
    ids = new Set<string>();
  let id: string | undefined,
    seq: number | undefined,
    ended = false,
    created = false;
  function checkIdentity(value: unknown) {
    const v = identifier(value);
    requireTrace(!id || id === v, "mixed");
    id = v;
  }
  for (const [index, { data: d, line }] of frames.entries()) {
    trace.line = line;
    requireTrace(!ended, "duplicate");
    const type = d.type;
    requireTrace(typeof type === "string" && !("choices" in d || "message" in d || "done" in d), "mixed");
    if (type === "error" || type === "response.failed" || d.error != null) throw new Problem("upstream");
    if (type === "response.incomplete" || type === "response.cancelled") throw new Problem("incomplete");
    if (d.response_id != null) checkIdentity(d.response_id);
    consistent(trace, d.model);
    if (seq !== undefined || d.sequence_number !== undefined) {
      const n = d.sequence_number;
      requireTrace(typeof n === "number" && Number.isSafeInteger(n) && n >= 0, "invalid");
      requireTrace(seq === undefined ? index === 0 : n === seq + 1, "incomplete");
      seq = n;
    }
    if (["response.created", "response.in_progress", "response.completed", "response.queued"].includes(type)) {
      const r = d.response;
      requireTrace(bag(r) && r.object === "response", "unsupported");
      requireTrace(r.error == null && r.status !== "failed", "upstream");
      checkIdentity(r.id);
      consistent(trace, r.model);
      if (type === "response.created") {
        requireTrace(!created && index === 0, "duplicate");
        created = true;
      }
      if (type === "response.completed") {
        requireTrace(slots.size > 0, "incomplete");
        project(trace, r, position, slots);
        ended = true;
      }
      continue;
    }
    requireTrace(type.startsWith("response."), "mixed");
    const key = d.output_index;
    requireTrace(typeof key === "number" && Number.isSafeInteger(key) && key >= 0 && key < 1024, "invalid");
    if (type === "response.output_item.added") {
      const item = d.item;
      requireTrace(bag(item), "unsupported");
      const value = identifier(item.id);
      requireTrace(!slots.has(key) && !ids.has(value), "duplicate");
      ids.add(value);
      const entry: Slot = { id: value, type: kind(item.type), line, chunks: "" };
      if (item.type === "function_call") {
        entry.tool = name(item.name);
        entry.call = identifier(item.call_id);
        requireTrace(item.arguments == null || typeof item.arguments === "string", "arguments");
        entry.chunks = item.arguments ?? "";
        if (entry.chunks.trimEnd().endsWith("}")) entry.first = line;
      }
      slots.set(key, entry);
      continue;
    }
    const slot = slots.get(key);
    requireTrace(slot && !slot.end, "incomplete");
    if (type === "response.output_item.done") {
      requireTrace(bag(d.item), "invalid");
      complete(d.item);
      verifySlot(slot, d.item);
      slot.end = line;
      slot.first ??= line;
      continue;
    }
    requireTrace(d.item_id === slot.id, "mixed");
    if (slot.type === "function_call") {
      requireTrace(slot.settled === undefined, "duplicate");
      if (type === "response.function_call_arguments.delta") {
        requireTrace(typeof d.delta === "string", "arguments");
        slot.chunks += d.delta;
        if (d.delta.trim()) slot.first = d.delta.trimEnd().endsWith("}") ? line : undefined;
      } else if (type === "response.function_call_arguments.done") {
        requireTrace(typeof d.arguments === "string", "arguments");
        requireTrace(
          (!slot.chunks || d.arguments === slot.chunks) && (d.name == null || d.name === slot.tool),
          "mixed",
        );
        slot.settled = d.arguments;
        slot.first ??= line;
      } else throw new Problem("mixed");
    } else if (slot.type === "message") {
      if (type === "response.output_text.delta") {
        requireTrace(slot.message === undefined, "duplicate");
        requireTrace(typeof d.delta === "string", "unsupported");
        slot.chunks += d.delta;
      } else if (type === "response.output_text.done") {
        requireTrace(slot.message === undefined, "duplicate");
        requireTrace(typeof d.text === "string" && (!slot.chunks || slot.chunks === d.text), "mixed");
        slot.message = d.text;
      } else
        requireTrace(
          type === "response.content_part.added" ||
            type === "response.content_part.done" ||
            type === "response.output_text.annotation.added",
          "unsupported",
        );
    } else requireTrace(type.startsWith("response.reasoning_"), "unsupported");
  }
  requireTrace(ended, "incomplete");
}
