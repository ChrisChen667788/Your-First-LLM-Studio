import { BENCHMARK_OUTPUT_LIMIT, normalizePersonalJsonRule } from "@/lib/agent/benchmark-personal-json";
import { readObject, isRecord } from "./portable-service-parser";
import { callPlanLimit } from "./reply-tool-plan";
import { checkToolTrace } from "./tool-expectation";

export const limit = BENCHMARK_OUTPUT_LIMIT;
export const exampleRules = JSON.stringify(
  {
    steps: [
      { name: "lookup", arguments: { sku: "0032" } },
      { name: "reserve", arguments: { order: "0012" } },
    ],
    forbid: ["cancel"],
    links: [{ from: 1, result: "/order", to: 2, argument: "/order" }],
    final: { version: 1, fields: [{ key: "order", type: "string", equals: "0012" }] },
  },
  null,
  2,
);
export type Step = {
  name: string;
  args: Record<string, unknown>;
  exact: boolean;
  optional: boolean;
  count: number;
  batch: number;
  group?: string;
};
export type Link = { from: number; to: number | "final"; result: string; argument: string };
export type Rules = {
  steps: Step[];
  forbid: string[];
  links: Link[];
  final?: ReturnType<typeof normalizePersonalJsonRule>;
};
export type DraftIssue = "format" | "step" | "dependency" | "final" | "draft" | "forbid" | "limit";
function need(condition: unknown, issue: DraftIssue): asserts condition {
  if (!condition) throw issue;
}
const shape = (v: Record<string, unknown>, fields: string[]) => Object.keys(v).every((k) => fields.includes(k));
const name = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9._-]{1,128}$/.test(v);
const pointer = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length <= 512 &&
  (v === "" || v.startsWith("/")) &&
  !/~(?![01])|[\p{Cc}\p{Cf}]/u.test(v);
function decode(text: string): Rules {
  need(text.length <= limit, "limit");
  const doc = readObject(text);
  need(!Object.hasOwn(doc, "draft"), "draft");
  need(shape(doc, ["steps", "links", "forbid", "final"]) && Array.isArray(doc.steps), "format");
  const steps: Step[] = [],
    groups = new Set<string>();
  let total = 0,
    batch = 0;
  for (const raw of doc.steps) {
    need(
      isRecord(raw) && shape(raw, ["name", "arguments", "optional", "count", "exact", "group"]) && name(raw.name),
      "step",
    );
    const { name: tool, arguments: args = {}, optional = false, count = 1, exact = true, group } = raw;
    need(
      isRecord(args) &&
        typeof exact === "boolean" &&
        typeof optional === "boolean" &&
        typeof count === "number" &&
        Number.isInteger(count) &&
        count > 0 &&
        (group === undefined || name(group)),
      "step",
    );
    total += count;
    need(total <= callPlanLimit, "limit");
    need(
      checkToolTrace({ ok: true, kind: "chat", text: false, calls: [] }, { name: tool, count, args, exact })
        .eligible,
      "step",
    );
    if (!group || group !== steps.at(-1)?.group) {
      if (group) {
        need(!groups.has(group), "dependency");
        groups.add(group);
      }
      batch++;
    }
    // Without an occurrence ID there is no stable way to skip an optional call
    // while matching another call of the very same name in a later batch.
    need(!steps.some((s) => s.name === tool && (s.optional || optional)), "step");
    steps.push({ name: tool, args, optional, count, exact, batch, group });
  }
  const { forbid = [], links = [] } = doc;
  need(
    Array.isArray(forbid) &&
      forbid.length <= callPlanLimit &&
      forbid.every(name) &&
      new Set(forbid).size === forbid.length &&
      !steps.some((s) => forbid.includes(s.name)),
    "forbid",
  );
  need(Array.isArray(links) && links.length <= callPlanLimit, "dependency");
  const mapped: Link[] = [];
  for (const raw of links) {
    need(isRecord(raw) && shape(raw, ["from", "to", "result", "argument"]), "dependency");
    const { from, to, result, argument } = raw;
    need(
      typeof from === "number" &&
        Number.isInteger(from) &&
        steps[from - 1]?.count === 1 &&
        !steps[from - 1].optional &&
        pointer(result) &&
        pointer(argument),
      "dependency",
    );
    need(
      to === "final" ||
        (typeof to === "number" &&
          Number.isInteger(to) &&
          steps[to - 1]?.count === 1 &&
          !steps[to - 1].optional &&
          steps[to - 1].batch > steps[from - 1].batch),
      "dependency",
    );
    mapped.push({ from, to, result, argument });
  }
  let final: Rules["final"];
  if (doc.final !== undefined) {
    try {
      final = normalizePersonalJsonRule(doc.final);
    } catch {
      throw "final";
    }
    need(final.fields.length > 0, "final");
  }
  return { steps, forbid, links: mapped, final };
}
export function readRules(raw: string): { value: Rules; issue?: never } | { issue: DraftIssue; value?: never } {
  try {
    return { value: decode(raw) };
  } catch (error) {
    return { issue: typeof error === "string" ? (error as DraftIssue) : "format" };
  }
}
export const validRules = (raw: string) => !!readRules(raw).value;
// No user-controlled text survives this default share. A scrubbed plan cannot
// silently become a weaker active rule after import.
export function scrubRules(raw: string) {
  const rules = readRules(raw).value;
  if (!rules) return "";
  const names = new Map<string, string>();
  function redact(tool: string) {
    const token = names.get(tool) ?? "tool_" + (names.size + 1);
    names.set(tool, token);
    return token;
  }
  return JSON.stringify(
    {
      draft: true,
      steps: rules.steps.map((s) => ({
        name: redact(s.name),
        count: s.count,
        optional: s.optional,
        exact: s.exact,
        ...(s.group ? { group: "batch_" + s.batch } : {}),
        arguments: {},
      })),
      forbid: rules.forbid.map(redact),
    },
    null,
    2,
  );
}
