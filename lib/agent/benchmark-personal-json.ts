import { isClippedAnswer } from "@/features/benchmark/answer-completeness";
import type { AgentBenchmarkSample, PersonalJsonCheck, PersonalJsonField, PersonalJsonRule, PersonalJsonValue } from "./types";
import type { BenchmarkEvaluationResult } from "./benchmark-evaluation";

export const PERSONAL_JSON_EVALUATOR_VERSION = "1.2";
const unsafeIntegerHint = "整数超出可精确比较范围。请将长编号写为带引号的字符串，并使用字符串规则比较。";

function unsafeInteger(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value);
}

// JSON.parse keeps only the last occurrence of a key. Count the outer object's
// members in the validated source to detect duplicates, including escaped keys.
export function countJsonMembers(source: string, includeNested = false) {
  let depth = 0;
  let members = 0;
  for (const [token] of source.matchAll(/"(?:\\.|[^"\\])*"|[{}:]|\[|\]/gu)) {
    if (token === "{" || token === "[") depth++;
    if (token === "}" || token === "]") depth--;
    if (token === ":" && (includeNested || depth === 1)) members++;
  }
  return members;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// JSON.parse folds duplicate keys. The number of distinct parsed members
// must match the member separators in the validated JSON source.
function countParsedMembers(object: Record<string, unknown>) {
  const remaining: unknown[] = [object];
  let count = 0;
  while (remaining.length) {
    const value = remaining.pop();
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof item === "object") remaining.push(item);
    } else if (record(value)) {
      for (const key of Object.keys(value)) {
        count++;
        if (value[key] && typeof value[key] === "object") remaining.push(value[key]);
      }
    }
  }
  return count;
}

function jsonType(value: unknown) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number" && !Number.isFinite(value)) return "number out of range";
  return typeof value;
}

function normalizeExpectedValue(value: unknown): PersonalJsonValue {
  if (unsafeInteger(value)) throw new Error(unsafeIntegerHint);
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(normalizeExpectedValue);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalizeExpectedValue(value[key])]));
  throw new Error("equals 需要有效的 JSON 值，数值须为有限值。");
}

// Read only after syntax and duplicate checks. Keep the unrounded spelling in
// a parallel tree. The original parse still decides types and object shape.
function numberTokens(source: string): Record<string, unknown> {
  if (!/\d[.eE]/.test(source)) return {};
  try {
    return JSON.parse(source, (_key: string, value: unknown, context?: { source?: string }) => {
      if (typeof value !== "number") return value;
      if (context?.source === undefined) throw new TypeError("JSON source unavailable");
      return context.source;
    });
  } catch {
    // Older browsers lack reviver context and deeply nested arrays can
    // exhaust the reviver stack. Quote only numbers outside JSON strings.
    return JSON.parse(source.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gu,
      token => token[0] === '"' ? token : '"' + token + '"'));
  }
}

// Compare a source decimal with a finite rule boundary without expanding
// exponents from the answer. After trimming zeroes a prefix sorts first.
function decimalOrder(a: string, b: string) {
  function parts(token: string) {
    const [mantissa, exponent = "0"] = token.replace(/^-/, "").split(/[eE]/);
    const digits = mantissa.replace(".", "").replace(/^0+/, "");
    const sign = !digits ? 0 : token.startsWith("-") ? -1 : 1;
    const order = Number(exponent) + digits.length - (mantissa.split(".")[1]?.length ?? 0);
    let end = digits.length;
    while (end && digits[end - 1] === "0") end--;
    return { sign, order, coefficient: digits.slice(0, end) };
  }
  const x = parts(a), y = parts(b);
  if (x.sign !== y.sign) return x.sign - y.sign;
  if (!x.sign) return 0;
  if (x.order !== y.order) return x.sign * (x.order < y.order ? -1 : 1);
  return x.coefficient === y.coefficient ? 0 : x.sign * (x.coefficient < y.coefficient ? -1 : 1);
}

type ValueDifference = { path: string; actual: unknown; expected: unknown; unsafe?: boolean; literal?: string };

function pointerSegment(key: string) {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}

function firstDifference(actual: unknown, expected: PersonalJsonValue, path: string, raw?: unknown): ValueDifference | undefined {
  if (typeof actual === "number" && typeof expected === "number" && (unsafeInteger(actual) || unsafeInteger(expected))) {
    return { path, actual, expected, unsafe: true };
  }
  if (typeof actual === "number" && typeof expected === "number" && typeof raw === "string" &&
      decimalOrder(raw, String(expected)) !== 0) return { path, actual, expected, literal: raw };
  if (actual === expected) return;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    for (let i = 0; i < Math.max(actual.length, expected.length); i++) {
      const child = path + "/" + i;
      if (i >= expected.length) return { path: child, actual: actual[i], expected: undefined };
      const difference = firstDifference(actual[i], expected[i], child, Array.isArray(raw) ? raw[i] : undefined);
      if (difference) return difference;
    }
    return;
  }
  if (record(expected) && record(actual)) {
    for (const key of Object.keys(expected)) {
      const child = path + "/" + pointerSegment(key);
      if (!Object.prototype.hasOwnProperty.call(actual, key)) return { path: child, expected: expected[key], actual: undefined };
      const difference = firstDifference(actual[key], expected[key], child, record(raw) ? raw[key] : undefined);
      if (difference) return difference;
    }
    const extra = Object.keys(actual).find((key) => !Object.prototype.hasOwnProperty.call(expected, key));
    if (extra === undefined) return;
    return { path: path + "/" + pointerSegment(extra), expected: undefined, actual: actual[extra] };
  }
  return { path, actual, expected };
}

const fieldTypes: readonly PersonalJsonField["type"][] = ["number", "string", "boolean", "null", "object", "array"];

export function normalizePersonalJsonRule(value: unknown): PersonalJsonRule {
  if (!record(value) || value.version !== 1 || !Array.isArray(value.fields) ||
      (value.exactKeys !== undefined && typeof value.exactKeys !== "boolean") ||
      Object.keys(value).some((k) => !["version", "fields", "exactKeys"].includes(k))) {
    throw new Error("JSON 规则需要 version: 1 和 fields 数组，可选 exactKeys 布尔值。");
  }
  const keys = new Set<string>();
  const fields = value.fields.map((raw: unknown): PersonalJsonField => {
    if (!record(raw) || Object.keys(raw).some((k) => !["key", "type", "equals", "amount"].includes(k)) ||
        typeof raw.key !== "string" || !raw.key.trim() || keys.has(raw.key) ||
        !fieldTypes.includes(raw.type as PersonalJsonField["type"])) {
      throw new Error("每个字段需要唯一的非空 key 和有效的 JSON type。");
    }
    keys.add(raw.key);
    const field: PersonalJsonField = { key: raw.key, type: raw.type as PersonalJsonField["type"] };
    if ("equals" in raw) {
      if (jsonType(raw.equals) !== field.type) throw new Error(field.key + " 的 equals 必须与 type 一致。");
      field.equals = normalizeExpectedValue(raw.equals);
    }
    if ("amount" in raw) {
      const amount = raw.amount;
      if (field.type !== "number" || "equals" in raw || !record(amount) ||
          Object.keys(amount).some((k) => !["expected", "tolerance"].includes(k)) ||
          typeof amount.expected !== "number" || !Number.isFinite(amount.expected) ||
          typeof amount.tolerance !== "number" || !Number.isFinite(amount.tolerance) || amount.tolerance < 0) {
        throw new Error(field.key + " 的 amount 需要数值字段、有限的 expected 和非负绝对 tolerance，且不能与 equals 同用。");
      }
      if (unsafeInteger(amount.expected) || unsafeInteger(amount.tolerance)) throw new Error(field.key + "：" + unsafeIntegerHint);
      field.amount = { expected: amount.expected, tolerance: amount.tolerance };
    }
    return field;
  });
  return { version: 1, ...(value.exactKeys === true && { exactKeys: true }), fields };
}

function preview(value: unknown, start = 0) {
  if (unsafeInteger(value)) return "integer exceeds safe precision";
  let text: string;
  try {
    text = typeof value === "number" && !Number.isFinite(value)
      ? String(value) : JSON.stringify(value) ?? "missing";
  } catch (error) {
    // A model can emit valid, deeply nested JSON that exceeds the serializer's call stack.
    if (!(error instanceof RangeError)) throw error;
    return Array.isArray(value) ? "[…]" : "{…}";
  }
  if (text.length <= 140) return text;
  return (start ? "…" : "") + text.slice(start, start + 138) + (start + 138 < text.length ? "…" : "");
}

function differencePreviewStart(diff?: ValueDifference) {
  if (typeof diff?.expected !== "string" || typeof diff.actual !== "string") return 0;
  const expected = JSON.stringify(diff.expected);
  const actual = JSON.stringify(diff.actual);
  let i = 0;
  while (i < expected.length && expected[i] === actual[i]) i++;
  return Math.max(0, i - 40);
}

// Compare decimal amounts in their common smallest unit, so a value exactly
// one cent away stays within a one-cent tolerance despite binary roundoff.
function amountMatches(actual: number, expected: number, tolerance: number, raw: unknown) {
  if (!Number.isFinite(actual)) return false;
  const literal = typeof raw === "string" ? raw : String(actual);
  if (tolerance === 0) return decimalOrder(literal, String(expected)) === 0;
  const decimals = [expected, tolerance].map((value) => {
    const [mantissa, exponent] = String(value).split("e");
    const fraction = mantissa.split(".")[1]?.length || 0;
    return { digits: BigInt(mantissa.replace(".", "")), power: Number(exponent || 0) - fraction };
  });
  const minPower = Math.min(...decimals.map((n) => n.power));
  const [e, t] = decimals.map((n) => n.digits * BigInt("1" + "0".repeat(n.power - minPower)));
  return decimalOrder(literal, (e - t) + "e" + minPower) >= 0 &&
    decimalOrder(literal, (e + t) + "e" + minPower) <= 0;
}

export function evaluatePersonalJson(output: string, rule: PersonalJsonRule, configId: string): BenchmarkEvaluationResult {
  return evaluateJsonVersion(output, rule, configId, PERSONAL_JSON_EVALUATOR_VERSION);
}

// Read-only compatibility for archived receipts. 1.1 compared JSON.parse
// numbers and printed their rounded value, including nested non-finite values.
// Never use this path to score a new answer.
export function replayPersonalJson11(output: string, rule: PersonalJsonRule, configId: string): BenchmarkEvaluationResult {
  return evaluateJsonVersion(output, rule, configId, "1.1");
}

function evaluateJsonVersion(output: string, rule: PersonalJsonRule, configId: string,
  evaluatorVersion: "1.1" | "1.2"): BenchmarkEvaluationResult {
  let object: Record<string, unknown> | undefined;
  let parseIssue = "invalid JSON";
  try {
    const parsed: unknown = JSON.parse(output);
    if (!record(parsed)) parseIssue = "top-level " + jsonType(parsed);
    else if (countJsonMembers(output, true) !== countParsedMembers(parsed)) parseIssue = "duplicate JSON key";
    else object = parsed;
  } catch {
    if (output.trim().startsWith("```")) parseIssue = "Markdown fence";
  }
  const tokens = object && evaluatorVersion === "1.2" ? numberTokens(output) : {};
  const checks: PersonalJsonCheck[] = [{
    kind: "parse", expected: "JSON object", actual: object ? "JSON object" : parseIssue, status: object ? "pass" : "fail",
  }];
  if (rule.exactKeys) {
    const expected = rule.fields.map((f) => f.key);
    const actual = Object.keys(object ?? {});
    checks.push({ kind: "keys", expected: preview(expected), actual: object ? preview(actual) : undefined,
      status: !object ? "unchecked" : expected.length === actual.length && expected.every((k) => actual.includes(k)) ? "pass" : "fail" });
  }
  for (const field of rule.fields) {
    const present = object && Object.prototype.hasOwnProperty.call(object, field.key);
    const value = present ? object![field.key] : undefined;
    const type = present ? jsonType(value) : "missing";
    const typeMatched = type === field.type;
    checks.push({ kind: "type", key: field.key, expected: field.type, actual: object ? type : undefined,
      status: !object ? "unchecked" : typeMatched ? "pass" : "fail" });
    if (field.amount || "equals" in field) {
      const amount = field.amount;
      const root = "/" + pointerSegment(field.key);
      const raw = tokens[field.key];
      const difference = !amount && typeMatched ? firstDifference(value, field.equals!, root, raw) : undefined;
      const unsafe = typeMatched && (amount
        ? [value, amount.expected, amount.tolerance].some(unsafeInteger)
        : difference?.unsafe === true);
      const matched = !unsafe && (amount ? amountMatches(value as number, amount.expected, amount.tolerance, raw) : !difference);
      const literal = amount && typeMatched && !unsafe && typeof raw === "string" ? raw : difference?.literal;
      const start = differencePreviewStart(difference);
      checks.push({ kind: amount ? "amount" : "value", key: field.key,
        ...(difference && difference.path !== root && { differencePath: difference.path }),
        ...(unsafe && { reason: "unsafe-integer" as const }),
        expected: amount ? preview(amount.expected) + " ± " + preview(amount.tolerance) : preview(difference ? difference.expected : field.equals, start),
        actual: literal ? (literal.length > 140 ? literal.slice(0, 138) + "…" : literal) :
          present ? preview(difference ? difference.actual : value, start) : undefined,
        status: !typeMatched || unsafe ? "unchecked" : matched ? "pass" : "fail" });
    }
  }
  const passed = checks.every((check) => check.status === "pass");
  const failed = checks.filter((c) => c.status === "fail").map((c) => (c.differencePath || c.key || c.kind) + ": " + c.actual + " → " + c.expected);
  if (!failed.length && checks.some((c) => c.reason === "unsafe-integer")) {
    return { score: null, passed: null, rationale: unsafeIntegerHint,
      evaluation: { evaluatorId: "personal-json", evaluatorVersion, configId, status: "manual-review", rationale: unsafeIntegerHint, checks } };
  }
  const rationale = passed ? "JSON checks passed." : failed.join(" · ");
  return { score: passed ? 100 : 0, passed, rationale,
    evaluation: { evaluatorId: "personal-json", evaluatorVersion, configId, status: "scored", rationale, checks } };
}

export const BENCHMARK_OUTPUT_LIMIT = 12000;

export function rescorePersonalAnswer(sample: Pick<AgentBenchmarkSample, "ok" | "outputText" | "outputTruncated" | "finishReason" | "runtimeEvidence">,
  rule: PersonalJsonRule, configId: string): BenchmarkEvaluationResult {
  const text = sample.outputText;
  if (!sample.ok || typeof text !== "string" || isClippedAnswer(sample) || (sample.outputTruncated === undefined && text.length >= BENCHMARK_OUTPUT_LIMIT)) {
    const rationale = !sample.ok ? "运行未成功，待复核。" : "缺少完整答卷，待复核。";
    return { score: null, passed: null, rationale,
      evaluation: { evaluatorId: "personal-json", evaluatorVersion: PERSONAL_JSON_EVALUATOR_VERSION, configId, status: "unavailable", rationale } };
  }
  return evaluatePersonalJson(text, rule, configId);
}
