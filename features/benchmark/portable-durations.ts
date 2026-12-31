// Private file projections. Keep integer tokens intact and never copy model names,
// user text, paths, protocol IDs or clock origins into the displayed report.
import { readLocalDocument, type LocalNode } from "./personal-json-document";
import { clockTag } from "./portable-timing";

export const durationLimit = { files: 8, bytes: 262144, rows: 96 };
export const nativeFields = ["total_duration", "load_duration", "prompt_eval_duration", "eval_duration"] as const;
type NativeField = (typeof nativeFields)[number];
type StageCheck = "missing" | "over" | "gap" | "equal";
type Issue = "bad" | "absent" | "progress" | "duplicate";
type Basis = "native" | "monotonic" | "request" | "dispatch";
type Stamp = { requestMs?: number; responseMs?: number; created?: number; completed?: number };
type Source = { file: number; line: number };
export type DurationRow = Source & {
  issue?: Issue;
  input?: number;
  band?: string;
  matches: number;
  stages?: Partial<Record<NativeField, { ns: string; ms: string }>>;
  status?: StageCheck;
  measured?: { basis: Basis; ms: string };
  estimateMs?: number;
  points?: Stamp;
};
export type DurationReport = {
  rows: DurationRow[];
  measured: number;
  estimated: number;
  paired: number;
  // An interval union is meaningful only with an explicitly shared timebase.
  coverage?: { ms: number; samples: number };
};
type Span = { domain: string; start: number; end: number };
type Node = LocalNode | undefined;
const field = (node: Node, key: string) => (node?.kind === "object" ? node.children.get(key) : undefined);
const text = (node: Node) => (node?.kind === "string" ? node.value : undefined);
function bad(): never {
  throw new Error("invalid duration");
}

function count(node: Node, integral = false) {
  if (!node || node.kind === "null") return;
  const n = Number(node.token);
  if (
    node.kind !== "number" ||
    !Number.isFinite(n) ||
    n < 0 ||
    n > Number.MAX_SAFE_INTEGER ||
    (integral && !/^\d+$/.test(node.token))
  )
    bad();
  return n;
}

function nativeTimes(body: Node, row: DurationRow) {
  const values: NonNullable<DurationRow["stages"]> = {};
  let total: bigint | undefined;
  let sum = BigInt(0);
  for (const key of nativeFields) {
    const node = field(body, key);
    if (!node || node.kind === "null") continue;
    if (node.kind !== "number" || !/^\d{1,19}$/.test(node.token) || BigInt(node.token) > BigInt("9223372036854775807"))
      bad();
    const ns = node.token;
    const padded = ns.padStart(7, "0");
    const decimal = padded.slice(-6).replace(/0+$/, "");
    values[key] = { ns, ms: padded.slice(0, -6) + (decimal ? "." + decimal : "") };
    if (key === "total_duration") total = BigInt(ns);
    else sum += BigInt(ns);
  }
  if (!Object.keys(values).length) return;
  row.stages = values;
  if (values.total_duration) row.measured = { basis: "native", ms: values.total_duration.ms };
  // Even a complete set is not proof of disjoint phases. No residual becomes queue time.
  row.status =
    total === undefined
      ? "missing"
      : sum > total
        ? "over"
        : Object.keys(values).length !== nativeFields.length
          ? "missing"
          : sum < total
            ? "gap"
            : "equal";
}

export function inputBand(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) return;
  if (n < 512) return "0–511";
  if (n < 2048) return "512–2047";
  if (n < 8192) return "2048–8191";
  return "8192+";
}

function project(root: LocalNode, pos: Source) {
  if (root.kind !== "object") bad();
  const reply = field(root, "reply") ?? root;
  const wrapper = field(reply, "response");
  const body = field(wrapper, "body") ?? (wrapper?.kind === "object" ? wrapper : reply);
  if (body.kind !== "object") bad();
  const studio = field(reply, "studio") ?? field(body, "studio") ?? field(root, "studio");
  const usage = field(body, "usage");
  const inputs = [field(body, "prompt_eval_count"), field(usage, "input_tokens"), field(usage, "prompt_tokens")]
    .map((n) => count(n, true))
    .filter((n) => n !== undefined);
  if (new Set(inputs).size > 1) bad();
  const input = inputs[0];
  const row: DurationRow = { ...pos, matches: 0, input, band: input === undefined ? undefined : inputBand(input) };
  const done = field(body, "done");
  if (done && done.kind !== "boolean") bad();
  if (done?.token === "false") {
    row.issue = "progress";
    return { row };
  }
  nativeTimes(body, row);

  const timing = field(root, "timing") ?? field(reply, "timing") ?? field(body, "timing");
  if (timing && timing.kind !== "object") bad();
  const requestMs = count(field(timing, "requestMs")),
    responseMs = count(field(timing, "responseMs"));
  const isResponses = text(field(body, "object")) === "response";
  // Responses timestamps are Unix seconds, not monotonic browser clock readings.
  const created = isResponses ? count(field(body, "created_at")) : undefined;
  const completed = isResponses ? count(field(body, "completed_at")) : undefined;
  if (requestMs !== undefined || responseMs !== undefined || created !== undefined || completed !== undefined)
    row.points = { requestMs, responseMs, created, completed };
  const host = text(field(timing, "host")),
    origin = text(field(timing, "origin"));
  let span: Span | undefined;
  if (requestMs !== undefined && responseMs !== undefined && text(field(timing, "clock")) === "monotonic") {
    if (responseMs < requestMs) bad();
    row.measured ??= { basis: "monotonic", ms: String(responseMs - requestMs) };
    if (clockTag(host) && clockTag(origin))
      span = { domain: JSON.stringify([host, origin]), start: requestMs, end: responseMs };
  }
  const clock = text(field(studio, "clock"));
  const elapsed = count(field(studio, "elapsedMs"));
  if (elapsed !== undefined && (clock === "request" || clock === "dispatch"))
    row.measured ??= { basis: clock, ms: String(elapsed) };
  row.estimateMs = count(field(timing, "estimatedMs"));
  if (!row.points && !row.measured && !row.stages && row.estimateMs === undefined) row.issue = "absent";
  const responseId = text(field(body, "id")),
    studioId = text(field(studio, "responseId"));
  if (responseId && studioId && responseId !== studioId) bad();
  return { row, span, id: responseId || studioId };
}

function union(spans: Span[]) {
  if (spans.length < 2 || new Set(spans.map((s) => s.domain)).size > 1) return;
  let end = 0,
    ms = 0;
  for (const item of spans.sort((a, b) => a.start - b.start)) {
    ms += Math.max(0, item.end - Math.max(end, item.start));
    end = Math.max(end, item.end);
  }
  return { ms, samples: spans.length };
}

// Every physical record is shown. Requests without time evidence remain in
// the input denominator, never a zero-duration performance sample.
export function durationReport(files: readonly string[]): DurationReport {
  if (files.length > durationLimit.files) throw new RangeError("size");
  const rows: DurationRow[] = [];
  const spans: Span[] = [];
  const ids = new Set<string>();
  const encoder = new TextEncoder();
  let bytes = 0;
  for (const [index, source] of files.entries()) {
    if (source.length > durationLimit.bytes || (bytes += encoder.encode(source).length) > durationLimit.bytes)
      throw new RangeError("size");
    const raw = source.replace(/^\uFEFF/, "");
    const document = readLocalDocument(raw);
    const lines =
      document.root && document.root.kind === "array"
        ? [...document.root.children.values()].map((node) => node)
        : document.root
          ? [document.root]
          : raw.split(/\r?\n/, durationLimit.rows + 2).map((s) => readLocalDocument(s).root);
    if (!document.root && raw.endsWith("\n")) lines.pop();
    if (rows.length + lines.length > durationLimit.rows) throw new RangeError("size");
    for (const [number, root] of lines.entries()) {
      const pos = { file: index + 1, line: number + 1 };
      try {
        if (!root) bad();
        const { row, id, span } = project(root, pos);
        if (id && !row.issue && ids.has(id)) {
          rows.push({ ...pos, matches: 0, issue: "duplicate" });
          continue;
        }
        if (id && !row.issue) ids.add(id);
        if (span) spans.push(span);
        rows.push(row);
      } catch {
        rows.push({ ...pos, matches: 0, issue: "bad" });
      }
    }
  }
  // Only compare the same timing basis in the same input range. A match
  // identifies candidates to inspect, never evidence of equal model settings.
  for (const row of rows) {
    if (!row.band || !row.measured) continue;
    row.matches = rows.filter(
      (other) => other !== row && other.band === row.band && other.measured?.basis === row.measured?.basis,
    ).length;
  }
  return {
    rows,
    measured: rows.filter((r) => r.measured).length,
    estimated: rows.filter((r) => r.estimateMs !== undefined).length,
    paired: rows.filter((r) => r.matches).length,
    coverage: union(spans),
  };
}
