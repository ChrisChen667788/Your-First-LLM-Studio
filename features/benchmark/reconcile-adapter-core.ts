import { readObject } from "./portable-service-parser";
import { bag, readFrames, sourcePositions, type Bag, type Position } from "./recheck-trace-core";
import type { EvidenceRow } from "./reconcile-types";

export function check(value: unknown): asserts value {
  if (!value) throw new Error("format");
}

export function objects(value: unknown, limit = 2048): Bag[] {
  check(Array.isArray(value) && value.length <= limit && value.every(bag));
  return value;
}

// Identity fields stay in this in-memory projection. Never coerce numbers,
// truncate an ID or accept two disagreeing spellings of the same field.
export function id(...values: unknown[]) {
  const present = values.filter((v) => v !== undefined && v !== null);
  const first = present[0];
  if (first === undefined) return;
  check(typeof first === "string" && /^[\p{L}\p{N}_.:-]{1,256}$/u.test(first));
  check(!/^(?:sk-|gh[pousr]_|xox[baprs]-|Bearer:)/i.test(first) && present.every((v) => v === first));
  return first;
}

export function hex(value: unknown, length = 32) {
  check(
    typeof value === "string" && value.length === length && /^[\da-f]+$/i.test(value) && !/^0+$/.test(value),
  );
  return value.toLowerCase();
}

export function scope(...parts: Bag[]) {
  const read = (...keys: string[]) => id(...parts.flatMap((part) => keys.map((key) => part[key])));
  const trace = read("traceId", "trace_id");
  const origin: EvidenceRow["origin"] = parts.some(
    (v) => v.mock === true || v.simulated === true || v.origin === "mock",
  )
    ? "mock"
    : parts.some((v) => v.cached === true || v.origin === "cached")
      ? "cached"
      : parts.some((v) => v.origin === "live")
        ? "live"
        : undefined;
  return {
    service: read("service", "serviceName", "service_name"),
    instance: read("instance", "instanceId", "instance_id"),
    requestId: read("requestId", "request_id"),
    operationId: read("operationId", "operation_id"),
    traceId: trace ? hex(trace) : undefined,
    origin,
  };
}

export type Document = {
  rows: Bag[];
  line: Position;
  form: "object" | "array" | "jsonl" | "stream";
  partial?: boolean;
};

function single(text: string): Document {
  const array = text.trimStart().startsWith("[");
  const raw = array ? '{"items":' + text + "}" : text;
  const root = readObject(raw);
  check(!array || Object.keys(root).length === 1);
  return {
    rows: array ? objects(root.items) : [root],
    form: array ? "array" : "object",
    line: sourcePositions(raw, root),
  };
}

export function documentOf(text: string, allowShortLog = false): Document {
  const start = text.trimStart();
  if (/^(?:event:|data:|id:|retry:|:)/.test(start)) {
    // Retain complete SSE events if a log copy ended while writing the
    // next header or JSON payload. Never salvage a complete invalid frame.
    const tail =
      text
        .trimEnd()
        .split(/\n[ \t]*\n/)
        .at(-1) ?? "";
    const partial =
      allowShortLog &&
      tail.length < text.trimEnd().length &&
      /^(?:event:[ \t]*[\w.]+(?:\n[ \t]*data:[ \t]*(?:\{.*)?)?|data:[ \t]*(?:\{.*)?)$/.test(tail) &&
      !/[}\]]$/.test(tail);
    const input = partial ? text.slice(0, text.lastIndexOf(tail)) : text;
    const frames = readFrames(input, { kind: "unknown", line: 1, calls: [], text: false });
    const lines = new WeakMap(frames.list.map(({ data, line }) => [data, line]));
    return { rows: frames.list.map((f) => f.data), form: "stream", line: (r) => lines.get(r) ?? 1, partial };
  }
  if (start.startsWith("[")) return single(text);
  try {
    JSON.parse(text);
  } catch {
    const rows: Bag[] = [];
    const lines = new WeakMap<Bag, number>();
    const parts = text.trimEnd().split("\n", 8194);
    check(parts.length <= 8192);
    for (const [i, part] of parts.entries()) {
      if (!part.trim()) continue;
      // Only a final, visibly unfinished log line can be omitted. The caller
      // must additionally verify the complete records are native logs.
      if (
        allowShortLog &&
        rows.length &&
        i === parts.length - 1 &&
        /^\s*\{/.test(part) &&
        !part.endsWith("}")
      ) {
        return { rows, form: "jsonl", line: (r) => lines.get(r) ?? 1, partial: true };
      }
      const row = readObject(part, i + 1);
      check(rows.length < 2048);
      rows.push(row);
      lines.set(row, i + 1);
    }
    check(rows.length);
    return { rows, form: "jsonl", line: (r) => lines.get(r) ?? 1 };
  }
  return single(text);
}
