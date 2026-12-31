import { parseToolTrace } from "./tool-trace";
import type { RecheckCall, RecheckTrace } from "./recheck-types";
import {
  bag,
  body,
  consistent,
  equivalent,
  identifier,
  Problem,
  requireTrace,
  resultValue,
  visible,
  type Bag,
  type Frame,
  type Position,
} from "./recheck-trace-core";

export function failed(data: Bag, output: unknown) {
  return (
    data.is_error === true ||
    data.isError === true ||
    data.error != null ||
    data.status === "error" ||
    data.status === "failed" ||
    (bag(output) &&
      (output.error != null ||
        output.ok === false ||
        output.success === false ||
        output.isError === true ||
        output.is_error === true))
  );
}
function receive(trace: RecheckTrace, row: Bag, message: number, after: number, session?: string) {
  const id = row.tool_call_id == null ? undefined : identifier(row.tool_call_id);
  const tool = row.tool_name ?? row.name;
  if (tool !== undefined) identifier(tool);
  requireTrace(row.tool_name == null || row.name == null || row.tool_name === row.name, "mixed");
  const same = trace.calls.filter((c) => c.session === session && c.message > after);
  // An explicit ID always wins. A miss must not fall back to another pending
  // call just because it has the same name. Without an ID require a unique
  // candidate within this session.
  const candidates = id
    ? same.filter((c) => c.id === id)
    : same.filter((c) => c.state === "missing" && (!tool || c.name === tool));
  if (candidates.length !== 1) {
    for (const item of candidates) item.state = "ambiguous";
    trace.unmatched = (trace.unmatched ?? 0) + 1;
    return;
  }
  const c = candidates[0];
  const conflict = () => {
    c.state = "conflict";
    delete c.result;
    delete c.resultMessage;
    delete c.resultLine;
  };
  if (tool && tool !== c.name) return conflict();
  if (c.state === "conflict" || c.state === "ambiguous") return;
  if (row.content === undefined && row.error == null) {
    trace.unmatched = (trace.unmatched ?? 0) + 1;
    return;
  }
  const value = resultValue(row.content === undefined ? row.error : row.content);
  const state = failed(row, value) ? "failed" : "returned";
  if (c.state !== "missing") {
    if (state !== c.state || !equivalent(value, c.result)) return conflict();
    c.duplicates = (c.duplicates ?? 0) + 1;
    return;
  }
  // A response before the first return is not a follow-up. A duplicate
  // delivery after the final answer must not invalidate that answer.
  trace.final = undefined;
  c.state = state;
  c.result = value;
  c.resultLine = trace.line;
  c.resultMessage = message;
}

function extractCalls(trace: RecheckTrace, row: Bag, message: number, position: Position, session?: string) {
  const parsed = parseToolTrace(JSON.stringify({ message: row, done: true }));
  if (!parsed.ok) throw new Problem(parsed.problem);
  const originals = Array.isArray(row.tool_calls) ? row.tool_calls : [];
  for (const [i, v] of parsed.calls.entries()) {
    const entry = originals[i],
      id = entry.id == null ? undefined : identifier(entry.id);
    requireTrace(!id || !trace.calls.some((c) => c.session === session && c.id === id), "ambiguous");
    requireTrace(trace.calls.length < 32, "large");
    const argsLine = bag(entry.function?.arguments)
      ? position(entry.function.arguments)
      : position(entry.function);
    const call: RecheckCall = {
      ...v,
      id,
      session,
      message,
      line: position(entry),
      state: "missing",
      argsLine,
      endLine: argsLine,
    };
    trace.calls.push(call);
  }
  return parsed.calls.length;
}
export function transcript(trace: RecheckTrace, frames: Frame[], position: Position) {
  const root = frames[0].data;
  const envelope = Array.isArray(root.messages);
  requireTrace(!envelope || frames.length === 1, "mixed");
  requireTrace(!envelope || root.role == null, "mixed");
  if (envelope) consistent(trace, root.model);
  const fallback = envelope && root.session_id != null ? identifier(root.session_id) : undefined;
  const rows = envelope ? (root.messages as unknown[]) : frames.map((f) => f.data);
  requireTrace(rows.length <= 1024, "large");
  const questions = new Map<string | undefined, number>();
  let active: string | undefined;
  for (const [i, row] of rows.entries()) {
    requireTrace(bag(row), "unsupported");
    trace.line = envelope ? position(row) : frames[i].line;
    requireTrace(!("choices" in row || "done" in row || "messages" in row || "output" in row), "mixed");
    const session = row.session_id == null ? fallback : identifier(row.session_id);
    if (fallback) requireTrace(session === fallback, "mixed");
    if (active !== session) trace.final = undefined;
    active = session;
    // An unscoped user message may start a new task in any session. Never
    // attach its replies to a previous question solely by name or call ID.
    const after = Math.max(questions.get(session) ?? 0, questions.get(undefined) ?? 0);
    if (row.role === "tool") {
      receive(trace, row, i + 1, after, session);
      continue;
    }
    trace.final = undefined;
    if (row.role === "system" || row.role === "user" || row.role === "developer") {
      requireTrace(row.tool_calls == null, "mixed");
      if (row.role === "user") questions.set(session, i + 1);
      continue;
    }
    requireTrace(row.role === "assistant", "unsupported");
    requireTrace(row.error == null, "upstream");
    requireTrace(row.status == null || row.status === "completed" || row.status === "complete", "incomplete");
    requireTrace(
      row.finish_reason == null || row.finish_reason === "stop" || row.finish_reason === "tool_calls",
      "incomplete",
    );
    consistent(trace, row.model);
    const text = visible(body(row.content));
    if (text) trace.text = true;
    if (!text && row.tool_calls == null && row.function_call == null) continue;
    const count = extractCalls(trace, row, i + 1, position, session);
    requireTrace(row.finish_reason !== "tool_calls" || count > 0, "incomplete");
    // This projection has one final answer. Keep each session’s calls and
    // returns, but only bind a final answer covering this entire task.
    if (!count && trace.calls.every((c) => c.session === session && c.message > after)) trace.final = text;
  }
  requireTrace(trace.calls.length || trace.text, "incomplete");
  if (
    trace.unmatched ||
    trace.calls.some((c) => c.state === "missing" || c.state === "ambiguous" || c.state === "conflict")
  )
    trace.final = undefined;
}
