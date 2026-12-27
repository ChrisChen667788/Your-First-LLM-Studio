import type { ToolTrace, TraceProblem } from "./tool-trace-types";

export type ToolExpectation = { name: string; count: number; args: Record<string, unknown>; exact: boolean };
export type ToolDiff = { missing: number; extra: number; type: number; value: number; length: number };
export type ToolCallCheck = { index: number; nameMatch: boolean; duplicate: boolean; passed: boolean; diff: ToolDiff };
export type ToolCheck =
  | { eligible: false; passed: null; problem: TraceProblem | "expectation" }
  | { eligible: true; passed: boolean; countMatch: boolean; duplicates: number; calls: ToolCallCheck[]; diff: ToolDiff };

const namePattern = /^[a-zA-Z0-9._-]{1,128}$/;
const invalidText = /[\uD800-\uDFFF]/u;

function record(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === null || proto === Object.prototype;
}

// Sort object members only. A signature is scoped to this comparison and must
// never become part of a UI result, diagnostic log or downloaded report.
function signature(args: unknown): string | undefined {
  if (!record(args)) return;
  let remaining = 128 * 1024;
  function visit(value: unknown, depth: number): string | undefined {
    if (depth > 32 || --remaining < 0) return;
    if (typeof value === "string") {
      remaining -= value.length;
      return remaining < 0 || invalidText.test(value) ? undefined : JSON.stringify(value);
    }
    if (value === null || typeof value === "boolean") return String(value);
    if (typeof value === "number") {
      if (Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return String(value);
      return;
    }
    const parts: string[] = [];
    if (Array.isArray(value)) {
      for (const child of value) {
        const scalar = visit(child, depth + 1);
        if (scalar === undefined) return;
        parts.push(scalar);
      }
      return "[" + parts.join(",") + "]";
    }
    if (record(value)) {
      for (const key of Object.keys(value).sort()) {
        remaining -= key.length;
        if (remaining < 0 || invalidText.test(key)) return;
        const child = visit(value[key], depth + 1);
        if (child === undefined) return;
        parts.push(JSON.stringify(key) + ":" + child);
      }
      return "{" + parts.join(",") + "}";
    }
  }
  return visit(args, 0);
}

const empty = (): ToolDiff => ({ missing: 0, extra: 0, type: 0, value: 0, length: 0 });
const kinds: (keyof ToolDiff)[] = ["missing", "extra", "type", "value", "length"];

function compare(expected: unknown, actual: unknown, exact: boolean, counts: ToolDiff) {
  if (expected === actual) return;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length) counts.length++;
    for (let i = 0; i < Math.min(expected.length, actual.length); i++)
      compare(expected[i], actual[i], exact, counts);
  } else if (record(expected) && record(actual)) {
    for (const key of Object.keys(expected)) {
      if (!Object.hasOwn(actual, key)) counts.missing++;
      else compare(expected[key], actual[key], exact, counts);
    }
    if (exact) {
      for (const key of Object.keys(actual)) if (!Object.hasOwn(expected, key)) counts.extra++;
    }
  } else if (typeof expected !== typeof actual || expected === null || actual === null ||
      Array.isArray(expected) !== Array.isArray(actual)) {
    counts.type++;
  } else {
    counts.value++;
  }
}

// A trace only represents a proposed invocation. Call correctness and total
// cardinality are independent. Requested identical repeats remain eligible.
export function checkToolTrace(trace: ToolTrace, expected: ToolExpectation): ToolCheck {
  if (!trace.ok) return { eligible: false, passed: null, problem: trace.problem };
  const none = expected.count === 0;
  if (!Number.isSafeInteger(expected.count) || expected.count < 0 || expected.count > 32 ||
    (!none && (typeof expected.name !== "string" || !namePattern.test(expected.name) ||
      typeof expected.exact !== "boolean" || signature(expected.args) === undefined))) {
    return { eligible: false, passed: null, problem: "expectation" };
  }
  if (trace.calls.length > 32) return { eligible: false, passed: null, problem: "large" };
  const seen = new Set<string>();
  const calls: ToolCallCheck[] = [];
  const diff = empty();
  for (const [index, call] of trace.calls.entries()) {
    const body = signature(call.args);
    if (body === undefined || typeof call.name !== "string" || !namePattern.test(call.name))
      return { eligible: false, passed: null, problem: "arguments" };
    const id = call.name + ":" + body;
    const duplicate = seen.has(id);
    seen.add(id);
    const nameMatch = none || call.name === expected.name;
    const delta = empty();
    if (!none) compare(expected.args, call.args, expected.exact, delta);
    for (const key of kinds) diff[key] += delta[key];
    calls.push({ index, nameMatch, duplicate, passed: !none && nameMatch && !kinds.some(k => delta[k]), diff: delta });
  }
  const countMatch = calls.length === expected.count;
  return {
    eligible: true, countMatch, passed: countMatch && calls.every(c => c.passed),
    duplicates: calls.length - seen.size, calls, diff,
  };
}
