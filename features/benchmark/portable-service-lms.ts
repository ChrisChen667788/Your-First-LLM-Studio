import {
  checkSize,
  readObject,
  ServiceFault,
  serviceRows,
  isRecord,
  type ServiceObject,
} from "./portable-service-parser";

const events = [
  "client-started",
  "client-received",
  "client-disconnected",
  "server-started",
  "server-finished",
  "server-error",
  "model-input",
  "model-output",
  "server-log",
] as const;
export type ServiceEvent = (typeof events)[number];
type Gap = "requestId" | "instanceId" | "client-terminal" | "server-terminal" | "unique-events";
export type LmsTrace = {
  observations: { line: number; event: ServiceEvent }[];
  missing: Gap[];
};
export type LmsView = {
  traces: LmsTrace[];
  ignored: number;
  server: number;
  model: number;
  client: number;
  pending: number;
};

// lms log stream --source server|model --json emits {timestamp,data}.
// Native logs do not document request/instance identity. Even terminal text
// is only a single server observation; never scan user prompts or model output.
function native(row: ServiceObject): ServiceEvent | undefined {
  const d = row.data;
  if (!isRecord(d) || typeof row.timestamp !== "number" || !Number.isFinite(row.timestamp)) return;
  if (d.type === "server.log" && typeof d.content === "string") {
    const text = d.content.trim().replace(/^(?:\[[^\r\n\]]{1,100}\][ \t]*){1,4}/, "");
    if (
      /^Client disconnected\. Stopping generation\.\.\.(?: \(If the model is busy processing the prompt, it will finish first\.\))?$/.test(
        text,
      )
    )
      return "client-disconnected";
    if (/^Finished streaming response\.?$/.test(text)) return "server-finished";
    return "server-log";
  }
  if (d.type === "llm.prediction.input" && typeof d.input === "string") return "model-input";
  if (d.type === "llm.prediction.output" && typeof d.output === "string") return "model-output";
}

// Only this explicit, metadata-only side format declares a binding. Neither
// timestamps nor display names are identity keys. IDs stay in a temporary Map.
function id(value: unknown, line: number): string | undefined {
  if (value === null || value === undefined || value === "") return;
  if (typeof value !== "string" || !/^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new ServiceFault("format", line);
  return value;
}

function gaps(trace: LmsTrace) {
  if (trace.missing.length) return;
  const kinds = trace.observations.map((item) => item.event);
  const clients = kinds.filter((e) => e === "client-received" || e === "client-disconnected");
  const servers = kinds.filter((e) => e === "server-finished" || e === "server-error");
  if (!clients.length) trace.missing.push("client-terminal");
  if (!servers.length) trace.missing.push("server-terminal");
  // Contradictions or reused IDs keep both observations without a verdict.
  if (new Set(kinds).size < kinds.length || clients.length > 1 || servers.length > 1)
    trace.missing.push("unique-events");
}

export function readLms(raw: string): LmsView {
  checkSize(raw);
  const view: LmsView = { traces: [], ignored: 0, server: 0, model: 0, client: 0, pending: 0 };
  const groups = new Map<string, LmsTrace>();
  const lines = raw.replace(/^\uFEFF/, "").split(/\r\n?|\n/, serviceRows + 2);
  if (lines.length > serviceRows + 1 || (lines.length > serviceRows && lines[serviceRows].trim()))
    throw new ServiceFault("length");
  for (const [i, src] of lines.entries()) {
    if (!src.trim()) continue;
    const line = i + 1;
    const data = readObject(src, line);
    let event: ServiceEvent | undefined;
    let instance: string | undefined, request: string | undefined;
    const normalized = data.format !== undefined;
    if (normalized) {
      if (
        data.format !== "fls.lms.v1" ||
        Object.keys(data).some((k) => !["format", "event", "instanceId", "requestId"].includes(k))
      )
        throw new ServiceFault("format", line);
      event = events.find((k) => k === data.event);
      if (!event) throw new ServiceFault("format", line);
      request = id(data.requestId, line);
      instance = id(data.instanceId, line);
    } else {
      event = native(data);
      if (!event) {
        view.ignored++;
        continue;
      }
    }
    if (event.startsWith("model-")) view.model++;
    else if (normalized && event.startsWith("client-")) view.client++;
    else view.server++;
    const key = instance && request ? JSON.stringify([instance, request]) : undefined;
    let trace = key ? groups.get(key) : undefined;
    if (!trace) {
      trace = { observations: [], missing: [] };
      if (!instance) trace.missing.push("instanceId");
      if (!request) trace.missing.push("requestId");
      view.traces.push(trace);
      if (key) groups.set(key, trace);
    }
    trace.observations.push({ line, event });
  }
  if (!view.traces.length) throw new ServiceFault("format");
  for (const trace of view.traces) {
    gaps(trace);
    if (trace.missing.length) view.pending++;
  }
  return view;
}

export function missingServiceEvents(view: LmsView) {
  const counts: Partial<Record<Gap, number>> = {};
  for (const trace of view.traces) for (const key of trace.missing) counts[key] = (counts[key] ?? 0) + 1;
  return JSON.stringify(counts, null, 2);
}
