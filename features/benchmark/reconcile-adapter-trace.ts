import { bag, equivalent, type Bag } from "./recheck-trace-core";
import { check, hex, id, objects, scope, type Document } from "./reconcile-adapter-core";
import type { EvidenceRow, Material } from "./reconcile-types";

const keys = new Set([
  "service.name",
  "service.instance.id",
  "gen_ai.operation.name",
  "gen_ai.tool.name",
  "gen_ai.tool.call.id",
  "gen_ai.request.id",
  "gateway.request.id",
  "evaluation.id",
]);
function attributes(v: Bag) {
  const out = new Map<string, string>();
  for (const { key, value } of objects(v.attributes ?? [], 512)) {
    if (typeof key !== "string" || !keys.has(key)) continue;
    check(!out.has(key) && bag(value) && Object.keys(value).length === 1);
    const name = id(value.stringValue);
    check(name);
    out.set(key, name);
  }
  return out;
}
function count(v: unknown) {
  if (v === undefined) return 0;
  check(typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 0xffffffff);
  return v;
}
function knownSchema(v: Bag) {
  return (
    v.schemaUrl == null ||
    v.schemaUrl === "" ||
    (typeof v.schemaUrl === "string" && /^https:\/\/opentelemetry\.io\/schemas\/1\.\d+\.\d+$/.test(v.schemaUrl))
  );
}

// A standard OTLP/JSON span offers a *candidate*. Only lineage-trace's
// original digest + instance + invocation check can bind a Studio trace.
export function otlp(doc: Document): Material {
  const rows: EvidenceRow[] = [];
  const addresses = new Map<string, { span: Bag; row: EvidenceRow }>();
  const parents = new Map<EvidenceRow, string>();
  const calls = new Map<string, EvidenceRow>();
  let resourceIndex = 0;
  for (const root of doc.rows) {
    for (const resource of objects(root.resourceSpans, 512)) {
      resourceIndex++;
      const info = resource.resource ?? {};
      check(bag(info));
      const names = attributes(info);
      const service = names.get("service.name"),
        instance = names.get("service.instance.id");
      for (const [n, section] of objects(resource.scopeSpans, 512).entries()) {
        const unsupported = !knownSchema(resource) || !knownSchema(section) || root.version != null;
        for (const span of objects(section.spans, 512)) {
          check(rows.length < 2048);
          const traceId = hex(span.traceId),
            address = traceId + "/" + hex(span.spanId, 16);
          const attrs = attributes(span);
          const tool = attrs.get("gen_ai.operation.name") === "execute_tool";
          const sampled = (count(span.flags) & 1) === 1;
          const lost =
            [
              span.droppedAttributesCount,
              span.droppedEventsCount,
              span.droppedLinksCount,
              info.droppedAttributesCount,
            ]
              .map(count)
              .some(Boolean) ||
            objects(span.events ?? [], 512).some((e) => count(e.droppedAttributesCount) > 0);
          const requestId = attrs.get("gen_ai.request.id");
          const row: EvidenceRow = {
            line: doc.form === "jsonl" ? doc.line(root) : doc.line(span),
            resourceIndex,
            scopeIndex: n + 1,
            service,
            instance,
            traceId,
            requestId,
            stage: !tool && requestId ? "request" : "trace",
            tool: tool ? attrs.get("gen_ai.tool.name") : undefined,
            callId: tool ? attrs.get("gen_ai.tool.call.id") : undefined,
            gatewayId: attrs.get("gateway.request.id"),
            runId: attrs.get("evaluation.id"),
            partial: unsupported || !sampled || lost || !service,
            ambiguous: unsupported,
          };
          if (tool && (!row.tool || !row.callId)) row.partial = true;
          const same = addresses.get(address);
          if (same) {
            if (
              same.row.service === service &&
              same.row.instance === instance &&
              same.row.ambiguous === row.ambiguous &&
              equivalent(same.span, span)
            )
              continue;
            same.row.ambiguous = row.ambiguous = true;
          } else addresses.set(address, { row, span });
          if (span.parentSpanId != null && span.parentSpanId !== "")
            parents.set(row, traceId + "/" + hex(span.parentSpanId, 16));
          if (row.callId) {
            const key = JSON.stringify([service, row.callId]);
            const previous = calls.get(key);
            if (previous) previous.ambiguous = row.ambiguous = true;
            else calls.set(key, row);
          }
          rows.push(row);
        }
      }
    }
  }
  check(rows.length);
  for (const [row, parent] of parents) if (!addresses.has(parent)) row.partial = true;
  return { kind: "otlp", rows, partial: rows.some((r) => r.partial || r.ambiguous) };
}

const events = new Set([
  "received",
  "started",
  "added",
  "finished",
  "completed",
  "aborted",
  "cancelled",
  "disconnected",
  "interrupted",
]);
function eventOf(row: Bag) {
  const value = row.event ?? row.type;
  return typeof value === "string" ? value.replace(/^vllm\./, "").replace(/^request[._]/, "") : "";
}

export function isVllm(row: Bag) {
  return (
    (typeof row.name === "string" && row.name.startsWith("vllm.") && typeof row.message === "string") ||
    (events.has(eventOf(row)) &&
      (row.service === "vllm" ||
        row.source === "vllm" ||
        (typeof row.type === "string" && row.type.startsWith("vllm.")) ||
        row.gateway_request_id != null ||
        row.gatewayId != null ||
        row.gatewayRequestId != null))
  );
}

// Native JSON-formatted vLLM logger output, or explicit gateway/service
// export fields. There is no universal translation between these IDs.
export function vllm(doc: Document): Material {
  const rows: EvidenceRow[] = [];
  const bindings = new Map<string, Set<string>>();
  const address = (row: EvidenceRow) => JSON.stringify([row.service, row.instance, row.requestId]);
  for (const source of doc.rows) {
    check(isVllm(source));
    const meta = scope(source);
    const gatewayId = id(source.gateway_request_id, source.gatewayId, source.gatewayRequestId);
    const native =
      typeof source.message === "string" && typeof source.name === "string" && source.name.startsWith("vllm.")
        ? /^(Added request|Aborted request\(s\)) ([\w.,:-]+)\.$/.exec(source.message)
        : null;
    const event = native ? (native[1] === "Added request" ? "added" : "aborted") : eventOf(source);
    const stage = ["aborted", "cancelled", "disconnected", "interrupted"].includes(event)
      ? "interrupted"
      : events.has(event)
        ? "request"
        : "unknown";
    for (const key of native ? native[2].split(",") : [undefined]) {
      check(rows.length < 2048);
      const requestId = id(meta.requestId, key);
      const row: EvidenceRow = {
        line: doc.line(source),
        ...meta,
        requestId,
        gatewayId,
        stage,
        source: "server",
        partial: stage === "unknown" || !requestId || !gatewayId || !meta.service,
      };
      rows.push(row);
      if (requestId && gatewayId && row.service) {
        const key = address(row),
          ids = bindings.get(key) ?? new Set<string>();
        ids.add(gatewayId);
        bindings.set(key, ids);
      }
    }
  }
  for (const row of rows) {
    // Contradictory mappings spoil this service request only. Never fill
    // a missing gateway field on a nearby event from the file's timeline.
    if ((bindings.get(address(row))?.size ?? 0) > 1) row.ambiguous = true;
  }
  return { kind: "vllm", rows, partial: rows.some((r) => r.partial || r.ambiguous) };
}

export function compatible(a: EvidenceRow, b: EvidenceRow): boolean {
  if (a.ambiguous || b.ambiguous || [a, b].some((r) => r.origin === "cached" || r.origin === "mock"))
    return false;
  for (const key of ["traceId", "instance", "service", "runId", "tool", "callId", "operationId"] as const)
    if (a[key] && b[key] && a[key] !== b[key]) return false;
  const [candidate, call] = a.stage === "proposal" ? [b, a] : [a, b];
  if (call.stage !== "proposal") return false;
  const sameTrace = !!candidate.traceId && candidate.traceId === call.traceId;
  const sameService = !!candidate.service && candidate.service === call.service;
  if (call.testIndex != null && !sameTrace) return false;
  if (candidate.stage === "trace") {
    if (candidate.requestId && call.requestId && candidate.requestId !== call.requestId) return false;
    return (
      (sameService || sameTrace) &&
      !!call.callId &&
      call.callId === candidate.callId &&
      !!call.tool &&
      call.tool === candidate.tool
    );
  }
  return (
    (candidate.stage === "request" || candidate.stage === "interrupted") &&
    sameService &&
    !!candidate.requestId &&
    !!candidate.gatewayId &&
    candidate.gatewayId === call.requestId
  );
}
