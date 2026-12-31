import { parseArguments } from "./tool-trace";
import { isRecord } from "./portable-service-parser";
import type { ReviewPair, RecheckTrace, ReviewSource } from "./recheck-types";

type Choice = "auto" | "none" | "required" | "named" | "unknown";
type Constraint = "required" | "type" | "enum" | "extra" | "property" | "strict" | "items";
type Row = { path: string; field: Constraint; value: string };
export type Declaration = { name: string; checks: Row[] };
export type RequestProfile = { choice: Choice; target?: string; tools: Declaration[] };
export type Profiles = Partial<Record<"A" | "B", RequestProfile>>;
export type Change = { name: string; field: Constraint | "choice" | "tool"; path: string };
export type Alias = { from: string; to: string };
const namePattern = /^[A-Za-z0-9_.-]{1,128}$/;
const name = (v: unknown): v is string => typeof v === "string" && namePattern.test(v);
const types = ["object", "string", "boolean", "integer", "number", "array", "null"];
function requireValid(v: unknown): asserts v {
  if (!v) throw Error("profile");
}
const sort = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pathPart = (s: string) => s.replaceAll("~", "~0").replaceAll("/", "~1");
function harmless(v: unknown, depth = 0) {
  requireValid(depth <= 24);
  if (Array.isArray(v)) for (const item of v) harmless(item, depth + 1);
  if (isRecord(v))
    for (const [k, value] of Object.entries(v)) {
      const label = k.toLowerCase().replace(/[_ .-]/g, "");
      requireValid(
        !/^(?:\$ref|\$dynamicref|proto|constructor|prototype|auth|headers?|authorization|cookie|password|secret|credentials?|accesstoken|refreshtoken|apikey|token|endpoint|baseurl|url|executor|execute|callback|handler|command|script|webhook|serverurl|mcpserver)$/.test(
          label,
        ),
      );
      harmless(value, depth + 1);
    }
}
function constraints(schema: unknown, checks: Row[], path = "", depth = 0) {
  requireValid(depth <= 12 && checks.length < 2048 && isRecord(schema));
  const put = (field: Constraint, v: unknown) => checks.push({ field, path, value: JSON.stringify(v) });
  requireValid(
    Object.keys(schema).every((k) =>
      ["type", "properties", "required", "additionalProperties", "enum", "items", "description", "title"].includes(
        k,
      ),
    ),
  );
  if (schema.type !== undefined) {
    const declared = Array.isArray(schema.type) ? schema.type : [schema.type];
    requireValid(
      declared.length > 0 &&
        declared.every((t) => types.includes(t)) &&
        new Set(declared).size === declared.length,
    );
    put("type", [...declared].sort());
  }
  if (schema.enum !== undefined) {
    requireValid(
      Array.isArray(schema.enum) &&
        schema.enum.length > 0 &&
        schema.enum.every((x) => x === null || ["number", "string", "boolean"].includes(typeof x)),
    );
    const values = schema.enum.map((x) => JSON.stringify(x));
    requireValid(new Set(values).size === values.length);
    put("enum", values.sort());
  }
  if (schema.required !== undefined) {
    const keys = schema.required;
    requireValid(
      Array.isArray(keys) &&
        keys.every(
          (k) => typeof k === "string" && isRecord(schema.properties) && Object.hasOwn(schema.properties, k),
        ) &&
        new Set(keys).size === keys.length,
    );
    if (keys.length) put("required", [...keys].sort());
  }
  if (schema.additionalProperties !== undefined) {
    requireValid(typeof schema.additionalProperties === "boolean");
    if (!schema.additionalProperties) put("extra", false);
  }
  if (schema.properties !== undefined) {
    requireValid(isRecord(schema.properties));
    for (const k of Object.keys(schema.properties).sort()) {
      requireValid(k.length > 0 && k.length <= 128 && !/[\p{Cc}\p{Cf}]/u.test(k));
      const sub = path + "/" + pathPart(k);
      checks.push({ path: sub, field: "property", value: "true" });
      constraints(schema.properties[k], checks, sub, depth + 1);
    }
  }
  if (schema.items !== undefined) {
    put("items", true);
    constraints(schema.items, checks, path + "/~items", depth + 1);
  }
}
export function readProfile(raw: string): RequestProfile {
  const obj = parseArguments(raw);
  requireValid(obj && Array.isArray(obj.tools) && obj.tools.length <= 64);
  harmless(obj);
  const seen = new Set<string>();
  const tools = obj.tools
    .map((tool) => {
      requireValid(isRecord(tool) && tool.type === "function");
      const fn = Object.hasOwn(tool, "function") ? tool.function : tool;
      requireValid(isRecord(fn) && name(fn.name) && !seen.has(fn.name));
      if (fn !== tool) requireValid(Object.keys(tool).every((k) => ["type", "function", "strict"].includes(k)));
      requireValid(
        Object.keys(fn).every((k) => ["type", "name", "parameters", "description", "strict"].includes(k)),
      );
      seen.add(fn.name);
      const checks: Row[] = [];
      if (fn.strict !== undefined && tool.strict !== undefined) requireValid(fn.strict === tool.strict);
      const strict = Object.hasOwn(fn, "strict") ? fn.strict : tool.strict;
      if (strict !== undefined) {
        requireValid(typeof strict === "boolean");
        checks.push({ path: "", field: "strict", value: String(strict) });
      }
      if (fn.parameters !== undefined) constraints(fn.parameters, checks);
      return { name: fn.name, checks };
    })
    .sort((a, b) => sort(a.name, b.name));
  const action = obj.tool_choice;
  if (action === undefined) return { tools, choice: "unknown" };
  if (action === "required") requireValid(tools.length > 0);
  if (action === "auto" || action === "none" || action === "required") return { tools, choice: action };
  requireValid(isRecord(action) && action.type === "function");
  const fn = action.function ?? action;
  requireValid(isRecord(fn) && name(fn.name) && seen.has(fn.name));
  requireValid(Object.keys(action).every((k) => k === "type" || k === (fn === action ? "name" : "function")));
  if (fn !== action) requireValid(Object.keys(fn).every((k) => k === "name"));
  return { tools, choice: "named", target: fn.name };
}
export function embeddedProfile(raw: string): RequestProfile | null | undefined {
  const obj = parseArguments(raw);
  if (!obj || !("tools" in obj || "tool_choice" in obj)) return;
  try {
    return readProfile(raw);
  } catch {
    return null;
  }
}
// A request profile describes the first assistant decision. Continuation
// turns may have different tools. Never infer a decision from a broken stream.
export function policyIssue(trace: RecheckTrace, profile?: RequestProfile | null): ReviewSource["policyIssue"] {
  if (trace.problem || !profile || new Set(trace.calls.map((c) => c.session)).size > 1) return;
  const first = trace.calls[0];
  if (!first) {
    if (!trace.text) return;
    if (profile.choice === "required" || profile.choice === "named") return profile.choice;
    return;
  }
  if (profile.choice === "none") return "disabled";
  const initial = trace.kind === "messages" ? trace.calls.filter((c) => c.message === first.message) : trace.calls;
  if (profile.choice === "named" && initial.some((c) => c.name !== profile.target)) return "named";
  if (initial.some((c) => !profile.tools.some((t) => t.name === c.name))) return "undeclared";
}
export function aliasesFor(a: RequestProfile, b: RequestProfile): Alias[] {
  const norm = (s: string) => s.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const matches = (p: RequestProfile, s: string) => p.tools.filter((t) => norm(t.name) === s);
  return a.tools.flatMap(({ name: to }) => {
    const s = norm(to),
      other = matches(b, s);
    return s && matches(a, s).length === 1 && other.length === 1 && other[0].name !== to
      ? [{ from: other[0].name, to }]
      : [];
  });
}
const translate = (n: string, links: Alias[]) => links.find((l) => l.from === n)?.to ?? n;
export function configComparison(profiles: Profiles, approved: Alias[]) {
  const { A: a, B: b } = profiles;
  const changes: Change[] = [];
  if (!a || !b) return { valid: false, changes, proposed: [], links: [] };
  const proposed = aliasesFor(a, b);
  const links = proposed.filter((p) => approved.some((v) => v.from === p.from && v.to === p.to));
  if (a.choice !== b.choice || a.target !== (b.target ? translate(b.target, links) : undefined))
    changes.push({ field: "choice", name: "", path: "" });
  const right = new Map(b.tools.map((t) => [translate(t.name, links), t]));
  const left = new Map(a.tools.map((t) => [t.name, t]));
  for (const name of new Set([...left.keys(), ...right.keys()])) {
    const l = left.get(name),
      r = right.get(name);
    if (!l || !r) {
      changes.push({ name, path: "", field: "tool" });
      continue;
    }
    const index = (tool: Declaration) =>
      new Map(tool.checks.map((row) => [JSON.stringify([row.path, row.field]), row]));
    const x = index(l),
      y = index(r);
    for (const key of new Set([...x.keys(), ...y.keys()])) {
      if (x.get(key)?.value === y.get(key)?.value) continue;
      const { field, path } = (x.get(key) ?? y.get(key))!;
      changes.push({ name, field, path });
    }
  }
  return {
    changes,
    proposed,
    links,
    valid: a.choice !== "unknown" && b.choice !== "unknown" && changes.length === 0,
  };
}
export function translated(pair: ReviewPair, links: Alias[]): ReviewPair {
  const b = pair.B;
  if (!b || !links.length) return pair;
  const names = new Set(b.trace.calls.map((call) => call.name));
  if (links.some((l) => names.has(l.to))) return pair;
  return {
    ...pair,
    B: {
      ...b,
      trace: { ...b.trace, calls: b.trace.calls.map((c) => ({ ...c, name: translate(c.name, links) })) },
    },
  };
}
