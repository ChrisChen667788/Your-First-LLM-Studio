import type { PersonalJsonRule } from "@/lib/agent/types";
import { at, inspectJson, object, type ContractIssue } from "./contract-json";

type Kind = "object" | "array" | "integer" | "number" | "string" | "boolean" | "null";
type Schema = {
  type: Kind | Kind[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  format?: "date";
  enum?: (number | boolean | string | null)[];
};
export type Contract = Schema & { type: "object" };

export function fieldContract(rule: PersonalJsonRule): Contract {
  return {
    type: "object",
    properties: Object.fromEntries(rule.fields.map(f => [f.key, { type: f.type }])),
    required: rule.fields.map(f => f.key),
    additionalProperties: rule.exactKeys !== true,
  };
}
const keys = {
  object: ["properties", "required", "additionalProperties"],
  array: ["items", "minItems", "maxItems", "uniqueItems"],
  integer: ["minimum", "maximum", "enum"],
  number: ["minimum", "maximum", "enum"],
  string: ["minLength", "maxLength", "format", "enum"],
  boolean: ["enum"],
  null: ["enum"],
};

function kindOf(value: unknown) {
  return value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
}
function isKind(value: unknown, type: Kind) {
  return type === "integer" ? Number.isSafeInteger(value) : kindOf(value) === type;
}

// The supported subset is intentionally small. A misspelled or inapplicable
// keyword must block replay instead of silently accepting more answers.
function inspectSchema(rule: unknown, path: string): ContractIssue | undefined {
  const invalid = (key: string): ContractIssue => ({ code: "invalid", path: at(path, key) });
  if (!object(rule)) return { code: "invalid", path };
  if (path === "" && rule.type !== "object") return { code: "root", path: "/type" };
  const types = Array.isArray(rule.type) ? rule.type : [rule.type];
  if ((Array.isArray(rule.type) && (types.length !== 2 || !types.includes("null") || types[0] === types[1])) ||
    types.some(t => typeof t !== "string" || !Object.hasOwn(keys, t))) return invalid("type");
  const kind: Kind = types.find(k => k !== "null") ?? "null";
  const bad = Object.keys(rule).find(k => k !== "type" && !keys[kind].includes(k));
  if (bad !== undefined) return { code: "keyword", path: at(path, bad) };
  if (rule.properties !== undefined) {
    if (!object(rule.properties)) return invalid("properties");
    for (const [key, child] of Object.entries(rule.properties)) {
      const problem = inspectSchema(child, at(at(path, "properties"), key));
      if (problem) return problem;
    }
  }
  if (rule.required !== undefined && (!Array.isArray(rule.required) ||
     new Set(rule.required).size !== rule.required.length ||
     rule.required.some(k => typeof k !== "string" || !object(rule.properties) || !Object.hasOwn(rule.properties, k))))
    return invalid("required");
  for (const k of ["additionalProperties", "uniqueItems"]) {
    if (rule[k] !== undefined && typeof rule[k] !== "boolean") return invalid(k);
  }
  if (rule.items !== undefined) {
    const problem = inspectSchema(rule.items, at(path, "items"));
    if (problem) return problem;
  }
  for (const [lo, hi] of [["minimum", "maximum"], ["minLength", "maxLength"], ["minItems", "maxItems"]]) {
    const min = rule[lo], max = rule[hi];
    for (const k of [lo, hi]) {
      const v = rule[k];
      if (v !== undefined && (typeof v !== "number" || (lo !== "minimum" && (!Number.isSafeInteger(v) || v < 0))))
        return invalid(k);
    }
    if (typeof min === "number" && typeof max === "number" && (min > max ||
      (kind === "integer" && Math.ceil(min) > Math.floor(max)))) return invalid(hi);
  }
  if (rule.format !== undefined && rule.format !== "date") return invalid("format");
  if (rule.enum !== undefined && (!Array.isArray(rule.enum) || !rule.enum.length ||
    new Set(rule.enum).size !== rule.enum.length ||
    rule.enum.some(v => !types.some(t => isKind(v, t)) || checkValue({ ...rule, enum: undefined } as Schema, v, path))))
    return invalid("enum");
}

type ContractResult = { schema: Contract; issue?: never } | { schema?: never; issue: ContractIssue };
export function readContract(source: string): ContractResult {
  const read = inspectJson(source);
  const issue = read.issue ?? inspectSchema(read.value, "");
  return issue ? { issue } : { schema: read.value as Contract };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (object(value)) return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}

function date(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function checkValue(s: Schema, value: unknown, path: string): ContractIssue | undefined {
  const kinds = Array.isArray(s.type) ? s.type : [s.type];
  if (!kinds.some(k => isKind(value, k))) return { code: "type", path };
  if (s.enum && !s.enum.some(v => v === value)) return { code: "enum", path };
  if (typeof value === "number" && (value < (s.minimum ?? -Infinity) || value > (s.maximum ?? Infinity)))
    return { code: "range", path };
  if (typeof value === "string") {
    const len = [...value].length;
    if (len < (s.minLength ?? 0) || len > (s.maxLength ?? Infinity)) return { code: "length", path };
    if (s.format === "date" && !date(value)) return { code: "date", path };
  }
  if (object(value)) {
    for (const name of s.required ?? []) {
      if (!Object.hasOwn(value, name)) return { code: "missing", path: at(path, name) };
    }
    for (const [key, child] of Object.entries(value)) {
      if (s.properties && Object.hasOwn(s.properties, key)) {
        const issue = checkValue(s.properties[key], child, at(path, key));
        if (issue) return issue;
      } else if (s.additionalProperties === false) return { code: "extra", path: at(path, key) };
    }
  }
  if (Array.isArray(value)) {
    if (value.length < (s.minItems ?? 0) || value.length > (s.maxItems ?? Infinity)) return { code: "size", path };
    const seen = new Set<string>();
    for (const [index, item] of value.entries()) {
      if (s.uniqueItems) {
        const id = canonical(item);
        if (seen.has(id)) return { code: "unique", path: at(path, index) };
        seen.add(id);
      }
      if (s.items) {
        const issue = checkValue(s.items, item, at(path, index));
        if (issue) return issue;
      }
    }
  }
}

export function validateAnswer(schema: Contract, value: unknown): ContractIssue | undefined {
  if (!object(value)) return { code: "root", path: "" };
  return checkValue(schema, value, "");
}
