import { readLms } from "./portable-service-lms";
import { lmStream } from "./portable-stream-lm";
import { bag, equivalent, type Bag } from "./recheck-trace-core";
import { check, id, objects, scope, type Document } from "./reconcile-adapter-core";
import type { Material, EvidenceRow } from "./reconcile-types";

export function isLog(v: Bag) {
  return (
    v.format === "fls.lms.v1" ||
    (bag(v.data) &&
      ["llm.prediction.input", "llm.prediction.output", "server.log"].includes(String(v.data.type)))
  );
}

export function lmLogs(doc: Document): Material {
  const rows: EvidenceRow[] = [];
  for (const d of doc.rows) {
    check(isLog(d));
    // Reuse the native allowlist, including its exact disconnect markers.
    // Never parse instructions or JSON-looking calls in input/output text.
    const event = readLms(JSON.stringify(d)).traces[0].observations[0].event;
    const source = event.startsWith("model-") ? "model" : "server";
    const stage =
      event === "client-disconnected" || event === "server-error"
        ? "interrupted"
        : event === "client-started" || event === "server-started"
          ? "request"
          : "unknown";
    const identity = d.format === "fls.lms.v1" ? scope(d) : {};
    rows.push({ ...identity, line: doc.line(d), stage, source, partial: true });
  }
  return { kind: "lmstudio", rows, partial: true };
}

export function isLm(v: Bag) {
  return (
    (typeof v.type === "string" &&
      /^(?:chat|tool_call|model_load|prompt_processing|message|reasoning)\./.test(v.type)) ||
    ("model_instance_id" in v && Array.isArray(v.output))
  );
}

function result(doc: Document, root: Bag): Material {
  const rows: EvidenceRow[] = [];
  let partial = !!root.error || root.truncated === true || root.status === "incomplete";
  for (const item of objects(root.output)) {
    if (item.type === "message" || item.type === "reasoning") continue;
    if (item.type === "invalid_tool_call") {
      partial = true;
      continue;
    }
    check(item.type === "tool_call");
    const tool = id(item.tool);
    check(tool);
    const base = { line: doc.line(item), ...scope(root, item), tool, callId: id(item.tool_call_id) };
    rows.push({ ...base, stage: "proposal" });
    if (typeof item.output === "string") rows.push({ ...base, stage: "reply" });
    else partial = true;
  }
  if (!rows.length) rows.push({ line: doc.line(root), stage: "unknown" });
  return { kind: "lmstudio", rows, partial };
}

// https://lmstudio.ai/docs/developer/rest/streaming-events
// The terminal snapshot repeats the tool calls. It never adds a second
// proposal or a second reply to the event positions already observed.
export function lmChat(doc: Document): Material {
  const first = doc.rows[0];
  if (doc.rows.length === 1 && Array.isArray(first.output)) return result(doc, first);
  if (doc.rows.length === 1 && first.type === "chat.end" && bag(first.result)) {
    const out = result(doc, first.result);
    for (const r of out.rows) r.line = doc.line(first);
    return { ...out, partial: true };
  }
  const frames = doc.rows.map((data) => ({ data, line: doc.line(data) }));
  const checked = lmStream(frames);
  const partial = !!doc.partial || (checked.status !== "complete" && checked.status !== "tool");
  const rows: EvidenceRow[] = [];
  let open: Bag | undefined, args: Bag | undefined;
  const header = first.type === "chat.start" ? first : {};
  let ended = false;
  for (const { data: d, line } of frames) {
    check(!ended && (isLm(d) || d.type === "error"));
    if (d.type === "chat.start") check(d === first);
    const source = "stream" as const;
    if (d.type === "chat.end") {
      ended = true;
      continue;
    }
    if (d.type === "tool_call.failure" || d.type === "error") {
      rows.push({ line, source, stage: "interrupted", partial: true, ...scope(header, d) });
      open = args = undefined;
      continue;
    }
    if (d.type !== "tool_call.start" && d.type !== "tool_call.arguments" && d.type !== "tool_call.success")
      continue;
    const tool = id(d.tool);
    check(tool);
    if (open) {
      check(open.tool === tool && d.type !== "tool_call.start");
      id(open.tool_call_id, d.tool_call_id);
    }
    const base = { line, source, tool, ...scope(header, open ?? {}, d), callId: id(d.tool_call_id) };
    if (d.type === "tool_call.success") {
      check(typeof d.output === "string" && bag(d.arguments) && (!args || equivalent(args, d.arguments)));
      rows.push({ ...base, stage: "reply" });
      open = args = undefined;
    } else {
      if (!open) {
        rows.push({ ...base, stage: "proposal" });
        open = d;
      }
      if (d.type === "tool_call.arguments") {
        check(!args && bag(d.arguments));
        args = d.arguments;
      }
    }
  }
  if (!rows.length) rows.push({ line: doc.line(first), source: "stream", stage: "unknown" });
  if (partial)
    for (const row of rows) {
      row.partial = true;
      if (checked.status === "conflict" && first.type === "chat.start") row.ambiguous = true;
    }
  return { kind: "lmstudio", rows, partial };
}
