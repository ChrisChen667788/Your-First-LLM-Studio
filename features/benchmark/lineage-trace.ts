import { readObject } from "./portable-service-parser";
import { bag, equivalent, identifier, type Bag } from "./recheck-trace-core";

type TraceScope = { requestDigest: string; instance: string; callId: string };
type Phase = "dispatch" | "blocked" | "other";
type SpanRow = {
  position: number;
  phase: Phase;
  parent?: number;
  links: number[];
  missingParent: boolean;
  missingLinks: number;
  cycle: boolean;
  gap: boolean;
};
export type TraceReport = {
  bound: boolean;
  incomplete: boolean;
  conflicts: number;
  // Positions use file order, not a private trace ID or an untrusted span name.
  collisions: string[][];
  spans: SpanRow[];
  dispatch: number;
  blocked: number;
};

function valid(value: unknown): asserts value {
  if (!value) throw Error("trace");
}
function list(value: unknown, optional = false) {
  if (optional && value === undefined) return [];
  valid(Array.isArray(value) && value.length <= 512 && value.every(bag));
  return value;
}
function hex(value: unknown, length: number) {
  valid(typeof value === "string" && value.length === length && /^[a-f\d]+$/i.test(value) && !/^0+$/.test(value));
  return value.toLowerCase();
}
function address(item: Bag) {
  return hex(item.traceId, 32) + "/" + hex(item.spanId, 16);
}
function counter(value: unknown) {
  if (value === undefined) return 0;
  valid(typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffffff);
  return value;
}
function metadata(item: Bag) {
  const found = new Map<string, string>();
  for (const { key, value } of list(item.attributes, true)) {
    if (
      typeof key !== "string" ||
      !["studio.request_digest", "studio.instance", "studio.call_id", "studio.phase", "studio.event_id"].includes(
        key,
      )
    )
      continue;
    valid(!found.has(key) && bag(value) && Object.keys(value).length === 1);
    found.set(key, identifier(value.stringValue));
  }
  return found;
}
function group<T>(map: Map<string, T[]>, id: string, item: T) {
  const entries = map.get(id);
  if (entries) entries.push(item);
  else map.set(id, [item]);
}
function flatten(raw: string, scope: TraceScope) {
  valid(raw.length <= 131072 && new TextEncoder().encode(raw).length <= 131072);
  const doc = readObject(raw.replace(/^\uFEFF/, ""));
  const scoped = /^[a-f0-9]{64}$/.test(scope.requestDigest) && !!scope.instance && !!scope.callId;
  const spans = [];
  for (const resource of list(doc.resourceSpans)) {
    for (const section of list(resource.scopeSpans)) {
      for (const span of list(section.spans)) {
        valid(spans.length < 512);
        const attr = metadata(span);
        const matched =
          scoped &&
          attr.get("studio.request_digest") === scope.requestDigest &&
          attr.get("studio.instance") === scope.instance &&
          attr.get("studio.call_id") === scope.callId;
        const key = address(span);
        const parent =
          span.parentSpanId === undefined || span.parentSpanId === ""
            ? undefined
            : key.slice(0, 33) + hex(span.parentSpanId, 16);
        const links = list(span.links, true).map(address);
        spans.push({ span, key, parent, links, matched, attr, position: spans.length + 1 });
      }
    }
  }
  valid(spans.length);
  return spans;
}
type Span = ReturnType<typeof flatten>[number];

// Follow only the specified parent pointer. Links are directional references,
// never parents. Close cycles explicitly rather than inventing a root.
function order(rows: SpanRow[]) {
  const byPosition = new Map(rows.map((r) => [r.position, r]));
  const visited = new Set<number>();
  const ordered: SpanRow[] = [];
  for (const item of rows) {
    const path: SpanRow[] = [];
    let next: SpanRow | undefined = item;
    while (next && !visited.has(next.position)) {
      visited.add(next.position);
      path.push(next);
      next = next.parent ? byPosition.get(next.parent) : undefined;
    }
    if (next && path.includes(next)) for (const row of path.slice(path.indexOf(next))) row.cycle = true;
    ordered.push(...path.reverse());
  }
  return ordered;
}

export function readLineageTrace(raw: string, scope: TraceScope): TraceReport {
  const grouped = new Map<string, Span[]>();
  const events = new Map<string, { at: string; body: Bag }[]>();
  const collisions: string[][] = [];
  let bound = false;
  const selected = new Map<string, Span>();
  for (const span of flatten(raw, scope)) group(grouped, span.key, span);
  for (const copies of grouped.values()) {
    if (!copies.some((c) => c.matched)) continue;
    bound = true;
    const item = copies[0];
    if (copies.some((c) => !equivalent(item.span, c.span))) {
      collisions.push(copies.map((c) => String(c.position)));
      continue;
    }
    selected.set(item.key, item);
  }
  const rows: SpanRow[] = [];
  for (const { position, span, parent, links, attr } of selected.values()) {
    const resolved = links.flatMap((link) => selected.get(link)?.position ?? []);
    const parentPosition = parent ? selected.get(parent)?.position : undefined;
    const phase = attr.get("studio.phase");
    const id = attr.get("studio.event_id");
    if (id) group(events, id, { at: String(position), body: span });
    let gap = (counter(span.flags) & 1) === 0;
    for (const key of ["droppedAttributesCount", "droppedEventsCount", "droppedLinksCount"])
      if (counter(span[key])) gap = true;
    for (const [i, event] of list(span.events, true).entries()) {
      if (counter(event.droppedAttributesCount)) gap = true;
      const eventId = metadata(event).get("studio.event_id");
      if (eventId) group(events, eventId, { at: position + "." + String(i + 1), body: event });
    }
    rows.push({
      position,
      phase: phase === "dispatch" || phase === "blocked" ? phase : "other",
      parent: parentPosition,
      links: resolved,
      missingParent: !!parent && !parentPosition,
      missingLinks: links.length - resolved.length,
      cycle: false,
      gap,
    });
  }
  for (const entries of events.values())
    if (entries.some((item) => !equivalent(item.body, entries[0].body))) collisions.push(entries.map((e) => e.at));
  const spans = order(rows);
  const dispatch = rows.filter((r) => r.phase === "dispatch").length;
  const blocked = rows.filter((r) => r.phase === "blocked").length;
  const incomplete =
    !bound ||
    !!collisions.length ||
    (!dispatch && !blocked) ||
    rows.some((row) => row.gap || row.cycle || row.missingLinks || row.missingParent);
  return { bound, incomplete, conflicts: collisions.length, collisions, spans, dispatch, blocked };
}
