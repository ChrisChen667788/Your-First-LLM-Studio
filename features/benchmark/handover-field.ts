import { bag, equivalent, resultValue } from "./recheck-trace-core";
import { canTransferRules } from "./recheck-review";
import { readRules } from "./recheck-rules-parse";
import type { RecheckCall, ReviewSource } from "./recheck-types";
import { parseArguments } from "./tool-trace";

const names = ["string", "number", "boolean", "null", "array", "object"] as const;
export type FieldType = (typeof names)[number];
export type FieldMap = { from: string; to: string; type?: FieldType };
export type FieldInput = {
  source: ReviewSource;
  call: RecheckCall;
  // Actual payload (e.g. the exact role:tool content string), not the
  // serialized message wrapper. Missing raw bytes only permit structural checks.
  original?: unknown;
  target?: { raw: unknown; summary?: boolean; redacted?: readonly string[] };
  rules?: string;
};
export type FieldStatus =
  "missing" | "invalid" | "bytes" | "equivalent" | "encoded" | "summary" | "changed" | "redacted";
export type FieldState = "none" | "matched" | "changed" | "type" | "absent" | "invalid" | "redacted" | "unknown";
type Shape = { outer: FieldType; inner: FieldType; layers: number };
export type FieldComparison = {
  status: FieldStatus;
  field: FieldState;
  left?: Shape;
  right?: Shape;
  fromType?: FieldType;
  toType?: FieldType;
  removed: number;
};

function kind(v: unknown): FieldType {
  return v === null ? "null" : Array.isArray(v) ? "array" : (typeof v as FieldType);
}
function pointer(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length <= 512 &&
    (v === "" || v.startsWith("/")) &&
    !/~(?![01])|[\p{Cc}\p{Cf}\uD800-\uDFFF]/u.test(v)
  );
}
const parts = (v: string) =>
  v
    .split("/")
    .slice(1)
    .map((k) => k.replace(/~1/g, "/").replace(/~0/g, "~"));
const escapePart = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1");
function safePath(path: string) {
  // Paths may be moved to a new review. Do not transport credentials, file
  // locations or literal endpoints under the guise of a selector.
  const expanded = parts(path);
  return (
    !expanded.some((k) => /^(?:__proto__|constructor|prototype)$/i.test(k) || /[\\?#]/.test(k)) &&
    canTransferRules(JSON.stringify({ result: "/" + expanded.join("/") }))
  );
}
export function isFieldMap(v: unknown): v is FieldMap {
  return (
    bag(v) &&
    Object.keys(v).every((k) => k === "from" || k === "to" || k === "type") &&
    Object.hasOwn(v, "from") &&
    Object.hasOwn(v, "to") &&
    pointer(v.from) &&
    pointer(v.to) &&
    (v.type === undefined || names.some((n) => n === v.type)) &&
    safePath(v.from) &&
    safePath(v.to)
  );
}
function at(v: unknown, path: string) {
  for (const key of parts(path)) {
    if (Array.isArray(v)) {
      if (!/^(0|[1-9]\d*)$/.test(key) || !Object.hasOwn(v, key)) return;
      v = v[Number(key)];
    } else if (bag(v) && Object.hasOwn(v, key)) v = v[key];
    else return;
  }
  return v;
}
function valid(v: unknown, depth = 0): boolean {
  if (depth > 32) return false;
  if (v === null || typeof v === "boolean") return true;
  if (typeof v === "string") return v.length <= 131072 && !/[\uD800-\uDFFF]/u.test(v);
  if (typeof v === "number") return Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v));
  if (Array.isArray(v)) return v.every((i) => valid(i, depth + 1));
  return bag(v) && Object.keys(v).every((k) => valid(k) && valid(v[k], depth + 1));
}

// The first JSON object/array in a text payload is the conventional tool
// envelope. Further encodings are diagnostic only. Never silently unwrap them.
function inspect(raw: unknown) {
  if (!valid(raw)) return;
  let v = raw,
    layers = 0;
  while (typeof v === "string" && /^\s*[[{"]/.test(v)) {
    if (layers >= 8) return;
    const decoded = parseArguments('{"payload":' + v + "}");
    if (!decoded || Object.keys(decoded).length !== 1 || !Object.hasOwn(decoded, "payload")) return;
    v = decoded.payload;
    layers++;
  }
  const shape: Shape = { outer: kind(raw), inner: kind(v), layers };
  const encoded = layers > 1 || (layers === 1 && typeof v === "string");
  return { shape, encoded, value: encoded ? raw : v };
}

// Count only fields present on the left and actually absent on the right.
// A declared path cannot explain an unrelated deletion or a changed value.
function removals(a: unknown, b: unknown, declared: readonly string[]) {
  const paths = new Set(declared);
  let removed = 0,
    other = false;
  function walk(before: unknown, after: unknown, path: string) {
    if (before === after) return;
    if (after === undefined && paths.has(path)) {
      removed++;
      return;
    }
    if ((bag(before) && bag(after)) || (Array.isArray(before) && Array.isArray(after))) {
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const left = Object.hasOwn(before, key) ? (before as Record<string, unknown>)[key] : undefined;
        const right = Object.hasOwn(after, key) ? (after as Record<string, unknown>)[key] : undefined;
        walk(left, right, path + "/" + escapePart(key));
      }
    } else other = true;
  }
  walk(a, b, "");
  return { removed, other };
}

export function compareFields(input: FieldInput, map?: FieldMap): FieldComparison {
  const { call, original, target, source } = input;
  const out: FieldComparison = { status: "missing", field: map ? "unknown" : "none", removed: 0 };
  if (map && !isFieldMap(map)) out.field = "invalid";
  if (source.trace.problem || !["returned", "failed"].includes(call.state) || call.result === undefined)
    return out;
  const raw = original === undefined ? call.result : original;
  const left = inspect(raw);
  if (!left || (original !== undefined && !equivalent(resultValue(original), call.result))) {
    out.status = "invalid";
    return out;
  }
  out.left = left.shape;
  if (!target || target.raw === undefined) return out;
  const right = inspect(target.raw);
  const declared = target.redacted ?? [];
  if (
    !right ||
    !Array.isArray(declared) ||
    declared.length > 64 ||
    new Set(declared).size !== declared.length ||
    !declared.every(pointer) ||
    (target.summary !== undefined && typeof target.summary !== "boolean")
  ) {
    out.status = "invalid";
    return out;
  }
  out.right = right.shape;
  const encoded = left.encoded || right.encoded;
  const same = equivalent(left.value, right.value);
  const removal = declared.length && !same && !encoded ? removals(left.value, right.value, declared) : undefined;
  out.removed = removal?.removed ?? 0;
  out.status = target.summary
    ? "summary"
    : encoded
      ? "encoded"
      : original !== undefined && typeof original === "string" && original === target.raw
        ? "bytes"
        : same
          ? "equivalent"
          : removal?.removed && !removal.other
            ? "redacted"
            : "changed";
  if (!map || out.field === "invalid" || encoded) return out;
  const src = at(left.value, map.from),
    dst = at(right.value, map.to);
  if (src !== undefined) out.fromType = kind(src);
  if (dst !== undefined) out.toType = kind(dst);
  if (src === undefined) return out;
  if (dst === undefined) {
    const redaction = declared.some(
      (path) => (map.to === path || map.to.startsWith(path + "/")) && at(right.value, path) === undefined,
    );
    out.field = redaction ? "redacted" : "absent";
  } else if (out.fromType !== out.toType || (map.type && map.type !== out.fromType)) out.field = "type";
  else out.field = equivalent(src, dst) ? "matched" : "changed";
  return out;
}

// Only make suggestions for this tool. The receiving step may have an
// entirely different schema, so the source pointer is the initial default.
export function ruleFields(input: FieldInput): FieldMap[] {
  const rules = input.rules ? readRules(input.rules).value : undefined;
  if (!rules || input.source.trace.problem) return [];
  const result: FieldMap[] = [];
  for (const link of rules.links) {
    if (rules.steps[link.from - 1]?.name !== input.call.name) continue;
    const from = link.result;
    const value = at(input.call.result, from);
    const expected =
      link.to === "final"
        ? rules.final?.fields.find((f) => "/" + escapePart(f.key) === link.argument)?.type
        : undefined;
    const type = expected ?? (value === undefined ? undefined : kind(value));
    const item: FieldMap = type ? { from, to: from, type } : { from, to: from };
    if (isFieldMap(item) && !result.some((prev) => prev.from === from && prev.type === type)) result.push(item);
  }
  return result;
}
