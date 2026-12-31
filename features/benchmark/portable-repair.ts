import { compareDocuments, type FieldIssue } from "./personal-json-check";
import { readLocalDocument, type LocalNode } from "./personal-json-document";
import { appendPortable, type ScoredReply } from "./portable-review";
import type { PortablePlan, PortableObservation } from "./portable-types";

export const repairKinds = ["fence", "order", "extras"] as const;
export type RepairKind = (typeof repairKinds)[number];

export function allowedRepairs(kinds: readonly string[]) {
  return repairKinds.filter((k) => kinds.includes(k));
}

// Never choose among two answers or discard a note the model appended.
// Only unwrap a single, complete JSON object in a Markdown code block.
function unwrap(text: string) {
  const opening = /^[ \t\r\n]*```[ \t]*(?:json)?[ \t]*\r?\n/i.exec(text);
  if (!opening) return text;
  const body = text.slice(opening[0].length);
  const closing = /\r?\n[ \t]*```[ \t\r\n]*$/.exec(body);
  if (!closing) return text;
  const candidate = body.slice(0, closing.index);
  if (/^[ \t]*```/m.test(candidate)) return text;
  return readLocalDocument(candidate).root?.kind === "object" ? candidate : text;
}

// Move original member spans, never JSON.stringify parsed numbers or
// synthesize missing fields from the reference. Only top-level extraction
// fields are editable. The interior of each member is immutable.
function project(source: string, actual: LocalNode, expected: LocalNode, kinds: readonly RepairKind[]) {
  const members = new Map<string, string>();
  let start = actual.start + 1;
  for (const [key, node] of actual.children) {
    members.set(key, source.slice(start, node.end).replace(/^[ \t\r\n]*,?[ \t\r\n]*/, ""));
    start = node.end;
  }
  const before = [...members.keys()];
  const remain = before.filter((k) => !kinds.includes("extras") || expected.children.has(k));
  const after = kinds.includes("order")
    ? [
        ...[...expected.children.keys()].filter((k) => members.has(k)),
        ...remain.filter((k) => !expected.children.has(k)),
      ]
    : remain;
  if (before.length === after.length && before.every((k, i) => k === after[i])) return source;
  return "{" + after.map((k) => members.get(k)).join(",") + "}";
}

export function trialText(expected: string, raw: string, kinds: readonly RepairKind[]) {
  const text = kinds.includes("fence") ? unwrap(raw) : raw;
  if (!kinds.includes("order") && !kinds.includes("extras")) return text;
  const target = readLocalDocument(expected).root,
    actual = readLocalDocument(text).root;
  return target?.kind === "object" && actual?.kind === "object" ? project(text, actual, target, kinds) : text;
}

type Detail = { issue: FieldIssue; path: string };
export function repairFields(row: ScoredReply): Detail[] {
  if (row.reply.state !== "complete") return [];
  const e = readLocalDocument(row.expected).root,
    a = readLocalDocument(row.reply.text).root;
  if (!e || !a) return [];
  return compareDocuments(e, a).map(({ issue, expected, observed }) => ({
    issue,
    path: expected?.path ?? observed?.path ?? "",
  }));
}

export function repairTrial(plan: PortablePlan, row: ScoredReply, kinds: readonly RepairKind[]) {
  const text = row.reply.state === "complete" ? trialText(row.expected, row.reply.text, kinds) : row.reply.text;
  const changed = text !== row.reply.text;
  // Reuse the exact frozen personal & strict scorers in a private, one-row
  // workspace. No trial row is appended to the caller's history.
  const own = changed
    ? appendPortable(plan, [], row.side, {
        replies: [{ ...row.reply, text }],
        unmatched: 0,
        duplicates: 0,
        conflicts: 0,
      }).rows?.[0]
    : undefined;
  const result = own ?? row;
  const fields = repairFields(result);
  const different = fields.filter((f) => f.issue !== "match");
  const first = different.find((f) => !["keys", "extra", "notation"].includes(f.issue)) ?? different[0];
  const outcome =
    result.verdict === "pending"
      ? "incomplete"
      : result.verdict === "fail"
        ? "needsReview"
        : row.verdict !== "pass"
          ? "repaired"
          : "unchanged";
  return { result, changed: !!own, fields, first, outcome } as const;
}

export function repairImpact(
  plan: PortablePlan,
  rows: ScoredReply[],
  included: ReadonlySet<PortableObservation | undefined>,
) {
  const exactTasks = new Set(plan.tasks.filter((t) => t.rule.exactKeys).map((t) => t.id));
  const seen = new Set<string>();
  const groups = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!included.has(row) || row.verdict !== "fail" || row.reply.state !== "complete") continue;
    seen.add(row.reply.id);
    const fields = repairFields(row);
    for (const field of fields) {
      if (["match", "keys", "notation"].includes(field.issue)) continue;
      if (field.issue === "extra" && !exactTasks.has(row.reply.id)) continue;
      const tasks = groups.get(field.path) ?? new Set<string>();
      tasks.add(row.reply.id);
      groups.set(field.path, tasks);
    }
  }
  return { tasks: seen.size, groups: [...groups].map(([path, ids]) => ({ path, tasks: ids.size })) };
}
