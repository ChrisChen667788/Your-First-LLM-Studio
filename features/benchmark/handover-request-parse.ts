import {
  args,
  bag,
  identifier,
  name,
  readFrames,
  resultValue,
  type Bag,
  type Position,
} from "./recheck-trace-core";
import { failed } from "./recheck-trace-messages";
import { parseArguments } from "./tool-trace";
import {
  RequestError,
  type HandoverRequest,
  type RequestPoint,
  type RequestRole,
  type RequestProblem,
  type RequestProtocol,
} from "./handover-request-types";

function requireValue(x: unknown, reason: RequestProblem = "invalid"): asserts x {
  if (!x) throw new RequestError(reason);
}
function optionalId(...values: unknown[]): string | undefined {
  const ids = values.filter((v) => v != null).map(identifier);
  requireValue(new Set(ids).size <= 1);
  return ids[0];
}
const at = (o: Bag, k: string) => Object.hasOwn(o, k) && o[k] != null;
function select(root: Bag, role?: RequestRole): { body: Bag; kind: RequestRole } {
  const choices: Partial<Record<RequestRole, Bag>> = {};
  const add = (k: RequestRole, d: unknown) => {
    if (typeof d === "string") d = parseArguments(d);
    requireValue(bag(d) && !choices[k], "unsupported");
    choices[k] = d;
  };
  for (const k of ["request", "rawRequest", "renderedRequest", "rawPrompt", "renderedPrompt"]) {
    const v = root[k];
    if (!at(root, k)) continue;
    if ((k === "rawPrompt" || k === "renderedPrompt") && (Array.isArray(v) || looksWrapped(v)))
      add("request", { messages: v });
    else add("request", v);
  }
  if (at(root, "response") && (bag(root.response) || choices.request)) add("response", root.response);
  if (at(root, "host")) add("host", root.host);
  const response =
    at(root, "output") ||
    at(root, "choices") ||
    at(root, "done") ||
    root.object === "response" ||
    at(root, "message");
  const host =
    root.format === "studio.tool-messages.v1" || at(root, "calls") || at(root, "turns") || at(root, "simulated");
  const messages = at(root, "messages") || at(root, "input") || at(root, "previous_response_id");
  if (response) add("response", root);
  if (host) add("host", root);
  if (messages && !host && !(response && root.object === "response")) {
    if (
      !role &&
      !at(root, "input") &&
      !at(root, "previous_response_id") &&
      !["model", "stream", "tools", "tool_choice", "options"].some((k) => at(root, k))
    )
      throw new RequestError("choose");
    add("request", root);
  }
  const keys = Object.keys(choices) as RequestRole[];
  requireValue(keys.length, "unsupported");
  if (!role && keys.length > 1) throw new RequestError("choose");
  const kind = role ?? keys[0];
  if (!choices[kind]) throw new RequestError(keys[0] === "request" ? "unsupported" : keys[0]);
  return { kind, body: choices[kind]! };
}
function meta(d: Bag) {
  const { summary, redacted } = d;
  requireValue(summary === undefined || typeof summary === "boolean");
  requireValue(
    redacted === undefined ||
      (Array.isArray(redacted) &&
        redacted.length <= 64 &&
        new Set(redacted).size === redacted.length &&
        redacted.every(
          (x) =>
            typeof x === "string" &&
            x.length <= 512 &&
            (x === "" || x.startsWith("/")) &&
            !/~(?![01])|[\p{Cc}\p{Cf}]/u.test(x),
        )),
  );
  return { summary, redacted: redacted as string[] | undefined };
}
// Detect a rendered transcript trapped inside a text field. Its contents are
// diagnostic only, never added to the structured messages sent to a model.
function looksWrapped(s: unknown) {
  if (typeof s !== "string") return false;
  try {
    let v: unknown = s;
    for (let i = 0; i < 2 && typeof v === "string"; i++) v = JSON.parse(v);
    if (bag(v)) v = v.messages;
    return (
      Array.isArray(v) &&
      v.some(
        (item) =>
          bag(item) &&
          (item.role === "tool" ||
            item.role === "assistant" ||
            item.role === "user" ||
            item.type === "function_call_output"),
      )
    );
  } catch {
    return false;
  }
}
function protocol(root: Bag, d: Bag, rows: unknown[]): RequestProtocol {
  const marker = optionalId(root.protocol, d.protocol);
  if (marker) {
    requireValue(
      marker === "chat" || marker === "ollama" || marker === "responses" || marker === "lmstudio",
      "unsupported",
    );
    return marker;
  }
  if (
    at(d, "model_instance_id") ||
    at(d, "integrations") ||
    at(d, "system_prompt") ||
    rows.some((s) => bag(s) && s.type === "tool_call")
  )
    return "lmstudio";
  if (at(d, "input") || at(d, "output") || at(d, "previous_response_id")) return "responses";
  if (at(d, "options") || at(d, "think") || at(d, "done") || rows.some((s) => bag(s) && at(s, "tool_name")))
    return "ollama";
  return "chat";
}
function project(rows: unknown[], session: string | undefined, line: Position, api: RequestProtocol) {
  requireValue(rows.length <= 1024, "limit");
  const points: RequestPoint[] = [];
  let stringified = false;
  for (const [i, v] of rows.entries()) {
    requireValue(bag(v), "unsupported");
    const entry = { line: line(v), message: i + 1, session: optionalId(session, v.session_id) };
    const push = (p: RequestPoint) => {
      requireValue(points.length < 2048, "limit");
      points.push(p);
    };
    if (v.type === "function_call" || v.type === "function_call_output" || v.type === "tool_call") {
      requireValue((api === "responses" || api === "lmstudio") && !at(v, "role"), "unsupported");
      if (v.type === "function_call_output") {
        requireValue(Object.hasOwn(v, "output"));
        push({
          ...entry,
          role: "tool",
          result: {
            id: identifier(v.call_id),
            raw: v.output,
            failed: failed(v, resultValue(v.output)),
            ...meta(v),
          },
        });
      } else if (v.type === "function_call") {
        push({
          ...entry,
          role: "assistant",
          call: { id: identifier(v.call_id), item: optionalId(v.id), name: name(v.name), args: args(v.arguments) },
        });
      } else {
        const id = optionalId(v.tool_call_id);
        const tool = name(v.tool);
        push({ ...entry, role: "assistant", call: { id, name: tool, args: args(v.arguments) } });
        if (Object.hasOwn(v, "output"))
          push({
            ...entry,
            role: "tool",
            result: { id, name: tool, raw: v.output, failed: failed(v, resultValue(v.output)), ...meta(v) },
          });
      }
      continue;
    }
    if (v.type === "reasoning" && !at(v, "role") && api === "responses") continue;
    if (
      (v.type === "text" || v.type === "input_text") &&
      !at(v, "role") &&
      typeof (v.content ?? v.text) === "string"
    ) {
      const raw = v.content ?? v.text;
      push({ ...entry, role: "user", raw });
      stringified ||= looksWrapped(raw);
      continue;
    }
    requireValue(!at(v, "type") || v.type === "message", "unsupported");
    const role = v.role;
    requireValue(
      role === "system" || role === "developer" || role === "assistant" || role === "user" || role === "tool",
      "unsupported",
    );
    requireValue(!at(v, "function_call") && (!at(v, "tool_calls") || role === "assistant"), "unsupported");
    if (role === "tool") {
      requireValue(Object.hasOwn(v, "content") || at(v, "error"));
      const raw = Object.hasOwn(v, "content") ? v.content : v.error;
      const id = optionalId(v.tool_call_id),
        tool = optionalId(v.name, v.tool_name);
      push({
        ...entry,
        role,
        result: {
          id,
          name: tool === undefined ? undefined : name(tool),
          raw,
          failed: failed(v, resultValue(raw)),
          ...meta(v),
        },
      });
      continue;
    }
    const calls = v.tool_calls ?? [];
    requireValue(Array.isArray(calls), "unsupported");
    requireValue(calls.length <= 64, "limit");
    requireValue(!calls.length || role === "assistant", "unsupported");
    stringified ||=
      looksWrapped(v.content) ||
      (Array.isArray(v.content) && v.content.some((p) => bag(p) && looksWrapped(p.text)));
    if (!calls.length || v.content) push({ ...entry, role, raw: v.content });
    for (const tool of calls) {
      requireValue(
        bag(tool) && bag(tool.function) && (tool.type === undefined || tool.type === "function"),
        "unsupported",
      );
      push({
        ...entry,
        line: line(tool),
        role,
        call: { id: optionalId(tool.id), name: name(tool.function.name), args: args(tool.function.arguments) },
      });
    }
  }
  return { points, stringified };
}

export function parseHandoverRequest(raw: string, role?: RequestRole): HandoverRequest {
  try {
    requireValue(
      typeof raw === "string" && raw.length <= 131072 && new TextEncoder().encode(raw).length <= 131072,
      "limit",
    );
    const frames = readFrames(raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), {
      kind: "unknown",
      line: 1,
      calls: [],
      text: false,
    });
    requireValue(frames.single, "unsupported");
    const root = frames.list[0].data;
    const { kind, body } = select(root, role);
    // Ollama's native format parameter can be "json" or a JSON Schema;
    // distinguish it from this application's versioned wrapper names.
    for (const obj of new Set([root, body]))
      if (at(obj, "format")) {
        requireValue(
          obj.format === "json" ||
            bag(obj.format) ||
            obj.format === "studio.tool-messages.v1" ||
            obj.format === "studio.tool-request.v1",
          "unsupported",
        );
      }
    if (kind === "request")
      requireValue(
        body.format !== "studio.tool-messages.v1" && !at(body, "turns") && !at(body, "simulated"),
        "host",
      );
    const session = optionalId(root.session, root.session_id, body.session, body.session_id);
    const service = optionalId(root.service, body.service);
    const instance = optionalId(root.instance, body.instance);
    const requestId = optionalId(root.requestId, root.request_id, body.requestId, body.request_id);
    const responseId = optionalId(
      root.responseId,
      body.responseId,
      body.response_id,
      kind === "response" ? body.id : undefined,
    );
    const previousId = optionalId(
      root.previous_response_id,
      body.previous_response_id,
      kind === "response" && bag(root.request) ? root.request.previous_response_id : undefined,
    );
    const atMs = body.atMs ?? root.atMs;
    requireValue(
      atMs === undefined ||
        (typeof atMs === "number" &&
          Number.isSafeInteger(atMs) &&
          atMs >= 0 &&
          (!at(root, "atMs") || atMs === root.atMs)),
    );
    if (kind === "request")
      requireValue(
        !["choices", "output", "message", "done"].some((k) => at(body, k)) && body.object !== "response",
        "response",
      );
    if (kind === "response")
      requireValue(
        !at(body, "error") &&
          body.truncated !== true &&
          body.incomplete_details == null &&
          (body.status == null || body.status === "completed" || body.status === "complete") &&
          body.done !== false,
        "response",
      );
    let rows: unknown;
    if (kind === "response" && at(body, "output")) rows = body.output;
    else if (kind === "response" && at(body, "message")) rows = [body.message];
    else if (kind === "response" && Array.isArray(body.choices)) {
      requireValue(body.choices.length === 1 && bag(body.choices[0]), "unsupported");
      rows = [body.choices[0].message];
    } else {
      requireValue(!at(body, "messages") || !at(body, "input"), "choose");
      rows = body.messages ?? body.input;
      if (rows === undefined && previousId) rows = [];
      if (typeof rows === "string") {
        requireValue(body.input !== undefined || looksWrapped(rows), "unsupported");
        rows = [{ role: "user", content: rows }];
      }
    }
    requireValue(Array.isArray(rows) && (rows.length > 0 || !!previousId), "unsupported");
    const api = protocol(root, body, rows);
    const projected = project(rows, session, frames.position, api);
    return {
      role: kind,
      protocol: api,
      body,
      service,
      instance,
      requestId,
      responseId,
      previousId,
      session,
      atMs,
      messages: rows.length,
      ...projected,
    };
  } catch (e) {
    if (e instanceof RequestError) throw e;
    throw new RequestError("invalid");
  }
}
