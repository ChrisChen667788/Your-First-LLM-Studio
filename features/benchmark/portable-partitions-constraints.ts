import { compareDocuments, type FieldCheck } from "./personal-json-check";
import { readLocalDocument, type LocalNode } from "./personal-json-document";
import { parsePortableResponses } from "./portable-responses";

export type RequestExample = { request: string; reply: string };
type Kind = "missing" | "off" | "json" | "schema" | "unknown";
type Thought = "on" | "off" | "unknown";
type Channel = "mixed" | "answer" | "reason" | "none";
export class ConstraintError extends Error {
  constructor(
    readonly side: "A" | "B",
    readonly field: "request" | "reply",
  ) {
    super(field);
  }
}
type Node = LocalNode | undefined;
const child = (node: Node, k: string) => (node?.kind === "object" ? node.children.get(k) : undefined);
const str = (node: Node) => (node?.kind === "string" ? node.value : undefined);
const nonempty = (node: Node) => !!str(node)?.trim();
function constraint(key: string, node: LocalNode): Kind {
  if (
    node.kind === "null" ||
    (node.kind === "boolean" && node.value === "false") ||
    str(node) === "" ||
    (str(child(node, "type")) === "text" && key !== "format")
  )
    return "off";
  if (str(node) === "json" || str(child(node, "type")) === "json_object") return "json";
  if (node.kind !== "object" || !node.children.size) return "unknown";
  if (key === "format" || key === "guided_json" || key === "structured_outputs") return "schema";
  if (
    str(child(node, "type")) === "json_schema" &&
    (child(node, "json_schema")?.kind === "object" || child(node, "schema")?.kind === "object")
  )
    return "schema";
  return "unknown";
}
function thinking(node: LocalNode): Thought {
  const values = [
    child(node, "think"),
    child(child(node, "chat_template_kwargs"), "enable_thinking"),
    child(node, "reasoning_effort"),
    child(child(node, "reasoning"), "effort"),
  ].filter((v): v is LocalNode => !!v);
  if (values.length !== 1) return "unknown";
  const value = values[0];
  return value.kind === "boolean"
    ? value.value === "true"
      ? "on"
      : "off"
    : str(value) === "none"
      ? "off"
      : ["low", "medium", "high", "minimal", "xhigh"].includes(str(value) ?? "")
        ? "on"
        : "unknown";
}

function inspect(example: RequestExample, side: "A" | "B") {
  const root = readLocalDocument(example.request).root;
  if (root?.kind !== "object") throw new ConstraintError(side, "request");
  const body = child(root, "body") ?? root;
  if (body.kind !== "object") throw new ConstraintError(side, "request");
  const inputs = ["prompt", "messages", "input"].map((k) => child(body, k)).filter((v): v is LocalNode => !!v);
  if (inputs.length !== 1 || !(nonempty(inputs[0]) || (inputs[0].kind === "array" && inputs[0].children.size)))
    throw new ConstraintError(side, "request");
  const options = ["format", "response_format", "structured_outputs", "guided_json", "text.format"].flatMap((key) => {
    const node = key === "text.format" ? child(child(body, "text"), "format") : child(body, key);
    return node ? [{ key, node }] : [];
  });
  const kind: Kind = !options.length
    ? "missing"
    : options.length === 1
      ? constraint(options[0].key, options[0].node)
      : "unknown";
  const fail = () => new ConstraintError(side, "reply");
  const envelope = readLocalDocument(example.reply).root;
  if (envelope?.kind !== "object") throw fail();
  const actual = child(child(envelope, "response"), "body") ?? envelope;
  const parsed = (() => {
    try {
      return parsePortableResponses(example.reply);
    } catch {
      throw fail();
    }
  })();
  if (parsed.length !== 1 || parsed[0].choices.length !== 1) throw fail();
  const claim = str(child(root, "custom_id"));
  if (claim && parsed[0].info.id && claim !== parsed[0].info.id) throw fail();
  const choice = parsed[0].choices[0];
  const message = child(child(actual, "choices")?.children.get("0"), "message") ?? child(actual, "message") ?? actual;
  const reasoning =
    ["thinking", "reasoning", "reasoning_content"].some((k) => nonempty(child(message, k))) ||
    [...(child(actual, "output")?.children.values() ?? [])].some((v) => str(child(v, "type")) === "reasoning");
  // Never use a reasoning stream or a rejected/partial result as a business value.
  const original = choice.state === "complete" ? choice.text : "";
  const inline = /^\s*<think>/i.test(original);
  const answer = inline ? original.slice(original.toLowerCase().lastIndexOf("</think>") + 8) : original;
  const reason = reasoning || inline || choice.state === "reasoning";
  const channel: Channel = answer.trim() ? (reason ? "mixed" : "answer") : reason ? "reason" : "none";
  const output = answer.trim() ? readLocalDocument(answer).root : undefined;
  const model = str(child(body, "model"));
  const reported = str(child(actual, "model"));
  const meta = {
    kind,
    thinking: thinking(body),
    channel,
    output: output
      ? output.kind === "array"
        ? ("array" as const)
        : ("object" as const)
      : answer.trim()
        ? ("text" as const)
        : ("none" as const),
  };
  return {
    meta,
    root,
    body,
    options,
    output,
    answer,
    input: inputs[0],
    known: !!model?.trim() && (!reported || reported === model),
  };
}
function path(check: FieldCheck) {
  return check.expected?.path ?? check.observed?.path ?? "";
}
const meaningful = (check: FieldCheck) => !["match", "notation", "keys"].includes(check.issue);
function index(root: LocalNode) {
  const nodes = new Map<string, LocalNode>();
  function visit(n: LocalNode) {
    nodes.set(n.path, n);
    n.children.forEach(visit);
  }
  visit(root);
  return nodes;
}
function leaf(node: Node) {
  return !node ? undefined : node.token || node.kind;
}
export function compareConstraints(left: RequestExample, right: RequestExample) {
  const a = inspect(left, "A"),
    b = inspect(right, "B");
  const sameInput = !compareDocuments(a.input, b.input).some(meaningful) && a.input.path === b.input.path;
  const checks = compareDocuments(a.root, b.root);
  const paths = [...a.options, ...b.options].map((o) => o.node.path);
  const isOption = (item: FieldCheck) => {
    if (paths.some((p) => path(item) === p || path(item).startsWith(p + "/"))) return true;
    // A Responses request may add or remove the entire text wrapper. Do
    // not ignore adjacent settings such as verbosity inside that wrapper.
    if (item.issue !== "extra" && item.issue !== "missing") return false;
    const text = child(item.expected ? a.body : b.body, "text");
    return text?.path === path(item) && text.children.size === 1 && text.children.has("format");
  };
  const changed = checks.filter(meaningful);
  const constraintPaths = changed.filter(isOption).map(path);
  const otherPaths = changed.filter((row) => !isOption(row)).map(path);
  const order = checks.some((row) => row.issue === "keys" && isOption(row));
  const diagnosis: "input" | "multiple" | "same" | "limited" | "candidate" = !sameInput
    ? "input"
    : otherPaths.length
      ? "multiple"
      : !constraintPaths.length
        ? "same"
        : !a.known ||
            !b.known ||
            a.meta.kind === "unknown" ||
            b.meta.kind === "unknown" ||
            !a.answer.trim() ||
            !b.answer.trim()
          ? "limited"
          : "candidate";
  const changes = a.output && b.output ? compareDocuments(a.output, b.output) : undefined;
  const first = a.output ? index(a.output) : undefined,
    second = b.output ? index(b.output) : undefined;
  const differences = changes?.filter(meaningful).map((row) => {
    const l = row.expected ? first?.get(row.expected.path) : undefined;
    const r = row.observed ? second?.get(row.observed.path) : undefined;
    return { path: path(row), a: leaf(l), b: leaf(r), kindA: l?.kind, kindB: r?.kind };
  });
  return {
    A: a.meta,
    B: b.meta,
    sameInput,
    diagnosis,
    constraintPaths,
    otherPaths,
    order,
    differences: sameInput ? differences : undefined,
    outputOrder: sameInput && !!changes?.some((c) => c.issue === "keys"),
  };
}
