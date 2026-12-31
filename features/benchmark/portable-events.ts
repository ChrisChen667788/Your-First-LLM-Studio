import { personalJsonLimit, readLocalDocument, type LocalNode } from "./personal-json-document";
import type { PortableReply, ReplyState } from "./portable-types";

export type ResponseProblem = "empty" | "size" | "lines" | "json" | "key" | "shape" | "meta" | "encoding" | "read";
export class ResponseError extends Error {
  constructor(
    readonly issue: ResponseProblem,
    readonly line?: number,
  ) {
    super(issue);
  }
}

type Node = LocalNode | undefined;
const get = (node: Node, key: string) => (node?.kind === "object" ? node.children.get(key) : undefined);
const str = (n: Node) => (n?.kind === "string" ? n.value : undefined);
const number = (n: Node) =>
  n?.kind === "number" && /^(?:0|[1-9]\d{0,8})$/.test(n.token) ? Number(n.token) : undefined;
const has = (node: Node) => !!node && node.kind !== "null";
const isError = (node: Node) => has(get(node, "error")) || str(get(node, "status")) === "failed";
export type EventIssue =
  | "refusal"
  | "pending"
  | "partial"
  | "cancelled"
  | "failure"
  | "identity"
  | "sequence"
  | "gap"
  | "duplicate"
  | "order"
  | "difference"
  | "noEnd"
  | "unmatched"
  | "content"
  | "unverified";
export type EventChoice = {
  state: ReplyState;
  text: string;
  eventIssue?: EventIssue;
  differenceAt?: number;
  parts?: { index: number; length: number }[];
  outputIndex?: number;
};
type Meta = Omit<PortableReply, "text" | "state">;
type ReadMeta = (root: LocalNode, body: Node, line: number) => Meta;
type Final = (text: string) => ReplyState;
type Event = { line: number; root: LocalNode; type: string; response?: LocalNode; owner?: string; item?: string };
type EventResult = {
  info: Meta;
  choices: EventChoice[];
  chunks?: { line: number; text: string }[];
  eventLine?: number;
  lastLine?: number;
};
const hold = (state: ReplyState, eventIssue: EventIssue): EventChoice => ({ state, eventIssue, text: "" });

function statusOf(node: LocalNode, required: boolean): EventChoice | undefined {
  const status = str(get(node, "status"));
  if (isError(node)) return hold("error", "failure");
  if (status === "cancelled" || status === "canceled") return hold("interrupted", "cancelled");
  if (status === "incomplete" || has(get(node, "incomplete_details")) || get(node, "truncated")?.value === "true") {
    return hold(
      str(get(get(node, "incomplete_details"), "reason")) === "max_output_tokens" ||
        get(node, "truncated")?.value === "true"
        ? "truncated"
        : "interrupted",
      "partial",
    );
  }
  if ((required || get(node, "status")) && status !== "completed") return hold("interrupted", "pending");
}

// Keep only spans and assistant text. Never retain tool arguments, refusal
// text, hidden reasoning, or a provider's flattened shortcut.
export function responseChoices(body: LocalNode, line: number, finalText: Final): EventChoice[] {
  const output = get(body, "output");
  if (
    str(get(body, "object")) !== "response" ||
    ["choices", "done", "message", "response"].some((key) => get(body, key))
  )
    throw new ResponseError("shape", line);
  const stopped = statusOf(body, true);
  if (stopped) return [stopped];
  if (output?.kind !== "array") throw new ResponseError("shape", line);
  const choices: EventChoice[] = [];
  let reasoning = false,
    tool = false,
    invalid = false;
  for (const [slot, item] of output.children) {
    const type = str(get(item, "type"));
    if (type === "reasoning") {
      reasoning = true;
      continue;
    }
    if (type !== "message") {
      if (type?.endsWith("_call") || type === "mcp_approval_request") tool = true;
      else invalid = true;
      continue;
    }
    if (str(get(item, "role")) !== "assistant") {
      invalid = true;
      continue;
    }
    if (choices.length === 32) throw new ResponseError("shape", line);
    const blocked = statusOf(item, false);
    const content = get(item, "content");
    if (blocked || content?.kind !== "array") {
      choices.push(blocked ?? hold("invalid", "content"));
      continue;
    }
    let problem: EventChoice | undefined;
    const parts: NonNullable<EventChoice["parts"]> = [];
    let text = "";
    for (const [index, part] of content.children) {
      const kind = str(get(part, "type"));
      const value = str(get(part, "text"));
      if (kind === "refusal") {
        problem = hold("empty", "refusal");
        break;
      }
      if (kind !== "output_text" || value === undefined) {
        problem = hold("invalid", "content");
        break;
      }
      text += value;
      parts.push({ index: Number(index), length: value.length });
    }
    choices.push(problem ?? { state: finalText(text), text, parts, outputIndex: Number(slot) });
  }
  if (choices.length) return choices;
  return [{ state: invalid ? "invalid" : tool ? "tool" : reasoning ? "reasoning" : "empty", text: "" }];
}

function identifier(n: Node, line: number) {
  if (n === undefined) return;
  const id = str(n);
  if (!id || id.trim() !== id || id.length > 256 || /[\p{Cc}\p{Cf}]/u.test(id)) throw new ResponseError("meta", line);
  return id;
}
function readEvents(input: string) {
  const events: Event[] = [];
  let data: string[] = [],
    header = "",
    line = 0,
    ended = false;
  function flush() {
    if (!data.length) {
      header = "";
      return;
    }
    const payload = data.join("\n");
    data = [];
    const hint = header;
    header = "";
    if (payload === "[DONE]") {
      ended = true;
      return;
    }
    if (ended) throw new ResponseError("shape", line);
    const doc = readLocalDocument(payload);
    if (!doc.root)
      throw new ResponseError(doc.issue === "duplicate" ? "key" : doc.issue === "limit" ? "size" : "json", line);
    const root = doc.root;
    const type = str(get(root, "type"));
    if (!type || (!type.startsWith("response.") && type !== "error") || (hint && hint !== "message" && hint !== type))
      throw new ResponseError("shape", line);
    const response = get(root, "response");
    if (response && response.kind !== "object") throw new ResponseError("shape", line);
    const owner = identifier(get(root, "response_id"), line);
    const nested = identifier(get(response, "id"), line);
    const item = identifier(get(root, "item_id"), line);
    const nestedItem = identifier(get(get(root, "item"), "id"), line);
    if ((owner && nested && owner !== nested) || (item && nestedItem && item !== nestedItem))
      throw new ResponseError("meta", line);
    events.push({ root, line, type, response, owner: owner ?? nested, item: item ?? nestedItem });
  }
  for (const [i, s] of input.split("\n").entries()) {
    if (!s.trim()) {
      flush();
      continue;
    }
    if (/^(:|id:|retry:)/.test(s)) continue;
    if (s.startsWith("event:")) {
      if (data.length || header) throw new ResponseError("shape", i + 1);
      header = s.slice(6).trim();
      continue;
    }
    if (!s.startsWith("data:")) throw new ResponseError("shape", i + 1);
    if (!data.length) line = i + 1;
    data.push(s.slice(5).replace(/^ /, ""));
  }
  flush();
  if (!events.length || header) throw new ResponseError("shape", line || 1);
  return events;
}

function firstDifference(a: string, b: string) {
  const left = Array.from(a),
    right = Array.from(b);
  const offset = left.findIndex((char, i) => char !== right[i]);
  return offset === -1 ? left.length + 1 : offset + 1;
}

function assemble(events: Event[], readMeta: ReadMeta, finalText: Final, orphan: boolean): EventResult {
  const first = events[0],
    last = events[events.length - 1];
  const response = last.response ?? events.find((e) => e.response)?.response;
  const envelope =
    events.find((e) => get(e.root, "studio") || get(e.root, "custom_id"))?.root ?? response ?? first.root;
  const info = readMeta(envelope, response, first.line);
  if (info.responseId && first.owner && info.responseId !== first.owner) throw new ResponseError("meta", first.line);
  info.responseId = first.owner;
  const seen = new Set<number>();
  let prior = -1;
  const parts = new Map<string, string>();
  const finished = new Map<string, string>();
  const chunks: { line: number; text: string }[] = [];
  const problem = (event: Event, issue: EventIssue, state: ReplyState = "interrupted"): EventResult => ({
    info,
    choices: [hold(state, issue)],
    eventLine: event.line,
    lastLine: last.line,
  });
  if (orphan) return problem(first, "identity");
  for (const e of events) {
    const { root, type } = e;
    if (e.response || get(root, "custom_id") || get(root, "studio")) {
      const check = readMeta(root, e.response, e.line);
      if (check.responseId && info.responseId && check.responseId !== info.responseId)
        throw new ResponseError("meta", e.line);
      if (check.runId && info.runId && check.runId !== info.runId) throw new ResponseError("meta", e.line);
      if (get(get(root, "studio"), "round") && check.round !== info.round) throw new ResponseError("meta", e.line);
      if (check.id && info.id && check.id !== info.id) throw new ResponseError("meta", e.line);
      if (check.id && !info.id) info.id = check.id;
      if (check.model && info.model && check.model !== info.model) throw new ResponseError("meta", e.line);
    }
    const seq = number(get(root, "sequence_number"));
    if (seq === undefined) return problem(e, "sequence");
    if (seen.has(seq)) return problem(e, "duplicate");
    if (seq < prior) return problem(e, "order");
    if ((prior < 0 && seq > 1) || (prior >= 0 && seq !== prior + 1)) return problem(e, "gap");
    prior = seq;
    seen.add(seq);
    if (type === "response.failed" || type === "error" || isError(root) || isError(e.response))
      return problem(e, "failure", "error");
    if (type === "response.cancelled" || type === "response.canceled") return problem(e, "cancelled");
    if (type === "response.incomplete")
      return problem(e, "partial", e.response ? statusOf(e.response, true)?.state : "interrupted");
    if (type === "response.completed" && e !== last) return problem(e, "order");
    if (type !== "response.output_text.delta" && type !== "response.output_text.done") continue;
    const output = number(get(root, "output_index")),
      index = number(get(root, "content_index"));
    const done = type.endsWith(".done");
    const value = str(get(root, done ? "text" : "delta"));
    if (output === undefined || index === undefined || value === undefined) return problem(e, "content", "invalid");
    const key = output + ":" + index;
    if (finished.has(key)) return problem(e, "order");
    if (done) finished.set(key, value);
    else {
      const part = (parts.get(key) ?? "") + value;
      if (part.length > personalJsonLimit) throw new ResponseError("size", e.line);
      parts.set(key, part);
      chunks.push({ line: e.line, text: value });
    }
  }
  if (last.type !== "response.completed" || !last.response) return { ...problem(last, "noEnd"), chunks };
  const terminal = last.response;
  const choices = responseChoices(terminal, last.line, finalText);
  const output = get(terminal, "output");
  if (choices.some((c) => c.state === "complete")) {
    for (const event of events) {
      if (!event.type.startsWith("response.output_text.")) continue;
      const slot = number(get(event.root, "output_index"));
      const item = output?.children.get(String(slot));
      const finalId = identifier(get(item, "id"), last.line);
      if (!item || str(get(item, "role")) !== "assistant" || (event.item && event.item !== finalId))
        return problem(event, "unmatched");
      const index = number(get(event.root, "content_index"));
      if (index === undefined || !get(item, "content")?.children.has(String(index))) return problem(event, "unmatched");
    }
  }
  for (const choice of choices) {
    if (choice.state !== "complete") continue;
    if (!choice.parts?.length) {
      choice.state = "interrupted";
      choice.eventIssue = "unverified";
      continue;
    }
    let offset = 0;
    for (const p of choice.parts) {
      const expected = choice.text.slice(offset, offset + p.length);
      const key = choice.outputIndex + ":" + p.index;
      const received = parts.get(key);
      if (received === undefined && p.length > 0) {
        choice.state = "interrupted";
        choice.eventIssue = "unverified";
        break;
      }
      const mismatch = [received, finished.get(key)].find((v) => v !== undefined && v !== expected);
      if (mismatch !== undefined) {
        choice.state = "interrupted";
        choice.eventIssue = "difference";
        choice.differenceAt = Array.from(choice.text.slice(0, offset)).length + firstDifference(mismatch, expected);
        break;
      }
      offset += p.length;
    }
  }
  return { info, choices, chunks, lastLine: last.line, eventLine: last.line };
}

export function parseEventStream(input: string, readMeta: ReadMeta, finalText: Final) {
  const events = readEvents(input);
  // Standard delta events may omit response_id. Bind a message only if an
  // explicit item ID occurs under exactly one response, including its final
  // output list. Adjacency and the SSE id header are never identity proof.
  const owners = new Map<string, Set<string>>();
  const claim = (item: string | undefined, owner: string | undefined) => {
    if (!item || !owner) return;
    const set = owners.get(item) ?? new Set<string>();
    set.add(owner);
    owners.set(item, set);
  };
  for (const event of events) {
    claim(event.item, event.owner);
    for (const item of get(event.response, "output")?.children.values() ?? [])
      claim(identifier(get(item, "id"), event.line), event.owner);
  }
  const groups = new Map<string, Event[]>();
  const detached: Event[] = [];
  for (const event of events) {
    const ids = event.item ? owners.get(event.item) : undefined;
    if (!event.owner && ids?.size === 1) event.owner = [...ids][0];
    if (!event.owner) {
      detached.push(event);
      continue;
    }
    const bucket = groups.get(event.owner) ?? [];
    bucket.push(event);
    groups.set(event.owner, bucket);
  }
  // An orphan could belong to any group. Never score a transport with
  // unassignable frames, even if its terminal message happens to parse.
  if (!groups.size) return [assemble(detached, readMeta, finalText, true)];
  return [...groups.values()].map((group) => assemble(group, readMeta, finalText, !!detached.length));
}
