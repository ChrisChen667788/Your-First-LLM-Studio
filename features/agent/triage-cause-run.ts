import { z } from "zod";
import { parseHandoverRequest } from "@/features/benchmark/handover-request-parse";
import { responseChoices } from "@/features/benchmark/portable-events";
import { readLocalDocument } from "@/features/benchmark/personal-json-document";
import { check } from "@/features/benchmark/reconcile-adapter-core";
import { bag } from "@/features/benchmark/recheck-trace-core";
import { mapTable, parseTable, suggestMapping, summarizeQuery } from "@/features/benchmark/reconcile-table";
import type { CauseReview } from "./triage-types";

const version = z.string().regex(/^[\w.-]{1,48}$/).refine(s => !/^(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)/i.test(s));
const tokens = z.int().nonnegative().max(1_000_000_000);
export const budgetSchema = z.strictObject({
  window: tokens.positive().optional(), input: tokens.optional(), limit: tokens.positive().optional(),
  // Reported output includes reasoning. If only reasoning has been observed
  // it is a lower bound on spend, never an additional charge.
  output: tokens.optional(), reasoning: tokens.optional(),
});
export function inspectBudget(data: z.infer<typeof budgetSchema>) {
  const { window, input, limit, output, reasoning } = data;
  const used = output ?? reasoning;
  const context = window != null && input != null ? window - input : undefined;
  const invalid = (output != null && output < (reasoning ?? 0)) ||
    (context != null && context < (used ?? 0)) || (limit != null && limit < (used ?? 0));
  const remaining = (value?: number) => value != null && used != null && !invalid ? value - used : undefined;
  return {
    ...data, used, contextLeft: remaining(context), limitLeft: remaining(limit),
    upperBound: output == null && reasoning != null,
    first: invalid ? "invalid" : context == null || limit == null ? "unknown" :
      context === limit ? "both" : context < limit ? "window" : "limit",
  } as const;
}

const body = z.record(z.string(), z.unknown());
export const capture = z.strictObject({ complete: z.boolean(), body });
export const rendering = capture.extend({ frontend: version, template: version });
export const edits = z.strictObject({
  before: z.strictObject({ version, text: z.string().min(1).max(8192) }),
  after: z.strictObject({ version, text: z.string().min(1).max(8192) }),
  next: body.optional(),
});
export type Revision = "present" | "absent" | "unknown";
type Captured = z.infer<typeof capture>;
export function inspectInput(record: Captured | undefined, requestId: string, quote?: string) {
  if (!record) return { parallel: "unknown", revision: "unknown" } as const;
  const { body, complete } = record;
  check(body.cached !== true && body.mock !== true && body.simulated !== true &&
    (body.origin === undefined || body.origin === "live"));
  const request = parseHandoverRequest(JSON.stringify(body), "request");
  check(request.requestId === requestId &&
    !["request", "rawRequest", "rawPrompt", "renderedRequest", "renderedPrompt", "response"].some(k => k in body));
  const flag = body.parallel_tool_calls;
  const parallel = flag === true ? "on" : flag === false ? "off" :
    complete && flag === undefined ? "omitted" : "unknown";
  const present = request.points.some(p => p.role === "user" && p.raw === quote);
  const revision: Revision = !quote || request.stringified ? "unknown" : present ? "present" :
    !complete || request.previousId || request.points.some(p => p.role === "user" && typeof p.raw !== "string")
      ? "unknown" : "absent";
  return { parallel, revision } as const;
}

// A hit, timestamp or textual similarity is not a message version reference.
export function inspectEdit(data: z.infer<typeof edits>) {
  const { before, after, next } = data;
  const versions = { before: before.version, after: after.version, oldText: readable(before.text), newText: readable(after.text) };
  check(before.version !== after.version);
  if (!next) return { ...versions, used: "unknown" } as const;
  const request = parseHandoverRequest(JSON.stringify(next), "request");
  const list = request.body.messages ?? request.body.input;
  const refs = Array.isArray(list) ? list.filter(m => bag(m) && m.role === "assistant" &&
    (m.versionId === before.version || m.versionId === after.version)) : [];
  if (refs.length !== 1 || request.stringified || !request.requestId)
    return { ...versions, used: "unknown" } as const;
  const ref = refs[0];
  const used = ref.versionId === before.version ? "before" : "after";
  return { ...versions, used: ref.content === data[used].text ? used : "conflict" } as const;
}

function readable(text: unknown) {
  if (typeof text !== "string" || !text.trim() ||
    /[\p{Cf}]|[<>\u0000-\u0008]|(?:https?|file):|bearer|secret|passw|token|auth|(?:api|private)[_ -]?key|sk-|gh[pousr]_|github_pat_|xox[baprs]-|[\w-]{28}/iu.test(text)) return "";
  return text.slice(0, 192);
}

// Inspect only message output_text. Never surface reasoning, error strings,
// tools or callbacks. Offsets point back into this same response object.
export function inspectReply(reply: Record<string, unknown>, requestId: string) {
  check(reply.request_id === requestId && reply.object === "response" && Array.isArray(reply.output));
  const doc = readLocalDocument(JSON.stringify(reply));
  check(doc.root);
  const choices = responseChoices(doc.root, 1, text => text.trim() ? "complete" : "empty");
  const errors: string[] = [];
  const fragments: string[] = [];
  function problem(item: Record<string, unknown>, path: string) {
    check((item.request_id === undefined || item.request_id === requestId) &&
      (item.response_id === undefined || item.response_id === reply.id));
    if (item.error != null || item.status === "failed" || item.type === "error" ||
      item.finish_reason === "error" || item.stop_reason === "error") errors.push(path);
  }
  reply.output.forEach((item, i) => {
    check(bag(item));
    problem(item, "output[" + i + "]");
    if (!Array.isArray(item.content)) return;
    item.content.forEach((part, j) => {
      check(bag(part));
      problem(part, "output[" + i + "].content[" + j + "]");
      if (item.role !== "assistant" || item.type !== "message" || part.type !== "output_text") return;
      const preview = readable(part.text);
      if (preview && fragments.length < 4) fragments.push(preview);
    });
  });
  const completed = reply.status === "completed" && reply.error == null;
  return {
    completed, errors, fragments, conflict: completed && errors.length > 0,
    incomplete: !completed || errors.length > 0 || choices.some(c => c.state !== "complete"),
  };
}

export function inspectQuery(raw: string, operationId?: string): CauseReview["result"] {
  const table = parseTable(raw);
  const { material, invalid } = mapTable(table, suggestMapping(table, "query"));
  const { rows } = material;
  check(!invalid && rows.length > 0 && rows.length === table.rows.length && operationId &&
    rows.every(r => r.operationId === operationId && !r.origin));
  const summary = summarizeQuery(rows, []);
  if (summary.conflict || summary.mismatch.length || (summary.active ?? 0) > 1) return "conflict";
  return !material.partial && summary.active === 1 ? "confirmed" : "unknown";
}
