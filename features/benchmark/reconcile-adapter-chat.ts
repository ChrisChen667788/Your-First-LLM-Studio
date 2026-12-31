import { parseRecheck } from "./recheck-trace";
import { bag, type Bag } from "./recheck-trace-core";
import { check, id, objects, scope, type Document } from "./reconcile-adapter-core";
import type { EvidenceRow, Material } from "./reconcile-types";

const roles = ["assistant", "user", "developer", "system", "tool"];
const responseItem = (v: Bag) => v.type === "function_call" || v.type === "function_call_output";
const chatMessage = (v: Bag) => roles.includes(String(v.role)) || responseItem(v);

export function isChat(v: Bag) {
  return (
    chatMessage(v) ||
    Array.isArray(v.messages) ||
    Array.isArray(v.choices) ||
    (bag(v.message) && (chatMessage(v.message) || Array.isArray(v.message.tool_calls))) ||
    v.object === "response" ||
    (Array.isArray(v.input) && v.input.some((i) => bag(i) && responseItem(i))) ||
    (typeof v.type === "string" && v.type.startsWith("response."))
  );
}

function ollama(v: Bag) {
  return (
    v.protocol === "ollama" ||
    (bag(v.message) && typeof v.done === "boolean") ||
    (Array.isArray(v.messages) &&
      ("options" in v ||
        "think" in v ||
        "keep_alive" in v ||
        v.messages.some(
          (m) =>
            bag(m) &&
            ((m.role === "tool" && "tool_name" in m) ||
              (Array.isArray(m.tool_calls) &&
                m.tool_calls.some((c) => bag(c) && bag(c.function) && "index" in c.function))),
        )))
  );
}

function stream(text: string, doc: Document): Material {
  const trace = parseRecheck(text);
  const first = doc.rows[0];
  if (trace.problem) {
    check(trace.problem === "incomplete" || trace.problem === "upstream");
    return {
      kind: "chat",
      partial: true,
      rows: [{ stage: "interrupted", line: trace.line, source: "stream", partial: true }],
    };
  }
  const rows: EvidenceRow[] = trace.calls.map((c) => ({
    line: c.line,
    stage: "proposal",
    source: "stream",
    tool: c.name,
    callId: c.id,
    ...scope(first),
  }));
  if (!rows.length) rows.push({ line: doc.line(first), stage: "unknown", source: "stream" });
  return { kind: "chat", rows };
}

export function chat(text: string, doc: Document): Material {
  const first = doc.rows[0];
  if (
    doc.form === "stream" ||
    first.object === "chat.completion.chunk" ||
    (typeof first.type === "string" && first.type.startsWith("response."))
  )
    return stream(text, doc);
  const rows: EvidenceRow[] = [];
  const native = doc.rows.some(ollama);
  let partial = false;
  for (const root of doc.rows) {
    check(
      isChat(root) &&
        !["script", "command", "curl", "path", "file", "$ref", "url", "exec", "requestFile"].some(
          (k) => k in root,
        ),
    );
    check(
      root.format == null ||
        root.format === "json" ||
        bag(root.format) ||
        root.format === "studio.tool-messages.v1" ||
        root.format === "studio.tool-request.v1",
    );
    const keys = ["messages", "choices", "message", "input", "output"].filter(
      (k) => root[k] != null && !responseItem(root),
    );
    check(keys.length <= 1);
    const key = keys[0];
    const messages =
      key === "choices"
        ? objects(root.choices, 64).map((c) => {
            check(bag(c.message));
            return c.message;
          })
        : key === "message"
          ? objects([root.message])
          : key
            ? objects(root[key])
            : [root];
    const at = (v: Bag) => (doc.form === "jsonl" ? doc.line(root) : doc.line(v));
    const before = rows.length;
    // An Ollama debug request transmits previous messages. Its envelope
    // request ID belongs to this send, not to the historical tool calls.
    const history = native && key === "messages";
    const envelope = history ? { ...root, request_id: undefined, requestId: undefined } : root;
    for (const m of messages) {
      check(rows.length <= 2048);
      const source = doc.form;
      const base = { line: at(m), source, ...scope(envelope, m) };
      if (responseItem(m)) {
        check(m.role == null);
        const callId = id(m.call_id);
        if (m.type === "function_call_output") {
          check(Object.hasOwn(m, "output"));
          rows.push({ ...base, stage: "reply", callId });
        } else {
          const tool = id(m.name);
          check(tool);
          const pending = m.status === "in_progress" || m.status === "incomplete";
          rows.push({ ...base, stage: pending ? "unknown" : "proposal", tool, callId, partial: pending });
        }
      } else if (m.role === "tool") {
        check(m.tool_calls == null && (Object.hasOwn(m, "content") || m.error != null));
        rows.push({
          ...base,
          stage: "reply",
          callId: id(m.tool_call_id, m.callId),
          tool: id(m.name, m.tool_name),
        });
      } else if (m.role === "assistant" || (m.role == null && (key === "choices" || key === "message"))) {
        for (const c of objects(m.tool_calls ?? [], 64)) {
          check((c.type === "function" || c.type == null) && bag(c.function));
          const tool = id(c.function.name);
          check(tool);
          rows.push({
            ...scope(envelope, m, c),
            source,
            line: at(c),
            stage: "proposal",
            callId: id(c.id, c.call_id, c.callId),
            tool,
          });
        }
      } else {
        check(
          m.tool_calls == null &&
            (roles.includes(String(m.role)) || m.type === "message" || m.type === "reasoning"),
        );
      }
    }
    if (rows.length === before && key && (key !== "message" || !native)) {
      rows.push({
        line: doc.line(root),
        stage: key === "messages" || key === "input" ? "request" : "unknown",
        ...scope(root),
      });
    }
    if (root.truncated === true || root.status === "incomplete" || root.error != null) partial = true;
  }
  if (native && doc.rows.some((r) => r.done === false) && doc.rows.at(-1)?.done !== true) partial = true;
  partial ||= rows.some((r) => r.partial);
  if (partial) for (const r of rows) r.partial = true;
  if (!rows.length) rows.push({ line: doc.line(first), stage: partial ? "interrupted" : "unknown" });
  return { kind: native ? "ollama" : "chat", rows, partial };
}
