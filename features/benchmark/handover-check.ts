import type { Loaded } from "./recheck-review";
import { type Alias, configComparison, readProfile } from "./recheck-config";
import { equivalent, bag } from "./recheck-trace-core";
import { parseRecheck } from "./recheck-trace";
import { readRules } from "./recheck-rules-parse";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { readObject } from "./portable-service-parser";
import { type Bookmark, type Materials, type MissingRole, content, type TurnFile } from "./handover-files";
import { handoverChain, matchHandover, parseHandoverRequest } from "./handover-request";
import { RequestError, type HandoverRequest } from "./handover-request-types";
import { compareFields, type FieldMap, type FieldInput } from "./handover-field";
import { readHandoverInput, sameEffectiveInput } from "./handover-input";

export type TurnSelection = Bookmark & {
  manual?: boolean;
  mapping?: FieldMap;
  materials?: Materials;
  missing?: MissingRole[];
};
export const initialSelection = (source: Loaded): TurnSelection => ({
  call: Math.max(
    0,
    source.trace.calls.findLastIndex((c) => c.state === "returned" || c.state === "failed"),
  ),
  role: "auto",
});
function nextAnswer(file: TurnFile, req: HandoverRequest, digest: string) {
  let raw = content(file);
  let bound = false;
  let data: Record<string, unknown> | undefined;
  try {
    data = readObject(raw);
  } catch {
    /* A streaming response is checked by the trace parser. */
  }
  if (data?.format === "studio.turn-answer.v1") {
    if (
      !bag(data.response) ||
      data.requestDigest !== digest ||
      Object.keys(data).some((k) => !["requestDigest", "format", "response"].includes(k))
    )
      throw new RequestError("invalid");
    raw = JSON.stringify(data.response);
    bound = true;
  }
  const trace = parseRecheck(raw);
  if (
    trace.problem ||
    trace.kind === "messages" ||
    (trace.model && req.body.model && trace.model !== req.body.model)
  )
    throw new RequestError("invalid");
  return { trace, bound };
}
function answerVerdict(
  text: string | undefined,
  rules: string,
): "absent" | "present" | "pass" | "fail" | "unknown" {
  if (!text?.trim()) return "absent";
  const rule = readRules(rules).value?.final;
  if (!rule) return "present";
  try {
    const { passed } = evaluatePersonalJson(text, rule, "next-answer");
    return passed === true ? "pass" : passed === false ? "fail" : "unknown";
  } catch {
    return "unknown";
  }
}
export function readNext(file: TurnFile, role: Bookmark["role"]) {
  const next = parseHandoverRequest(content(file), role === "request" ? "request" : undefined);
  if (next.role !== "request") throw new RequestError(next.role);
  return next;
}
export function inspectTurn(source: Loaded, selection: TurnSelection, rules: string) {
  const files = selection.materials;
  const call = source.trace.calls[selection.call];
  if (!files || !call || source.trace.problem) return;
  const { request, parents, server, answer } = files;
  const next = readNext(request, selection.role);
  const history = parents.map((f) => parseHandoverRequest(content(f), "response"));
  const chain = handoverChain(next, history);
  const branchIndex = parents.findIndex((f) => f.digest === selection.branch);
  // Preview an alternative ancestry in isolation. Never rewrite the observed
  // request or join a sibling's results into the primary assessment.
  const branch = branchIndex < 0 || chain.state !== "linked" ? undefined : history[branchIndex];
  if (branch && !chain.branches.includes(branch)) throw new RequestError("invalid");
  const branchChain = branch ? handoverChain({ ...next, previousId: branch.responseId }, history) : undefined;
  const match = matchHandover(source, selection.call, next, selection.manual);
  const errors = ["ambiguous", "conflict", "session", "question", "item", "order"];
  const conflict = errors.includes(match.status) || ["ambiguous", "conflict"].includes(call.state);
  const linked = match.status === "both" || match.status === "result";
  const usable = linked && !conflict;
  const fieldInput: FieldInput = {
    source,
    call,
    rules,
    original: match.original,
    target: usable ? match.result?.result : undefined,
  };
  const fields = compareFields(fieldInput, selection.mapping);
  const input = server ? readHandoverInput(content(server), next, request.digest, call) : undefined;
  const response = answer ? nextAnswer(answer, next, request.digest) : undefined;
  const repeated =
    response?.trace.calls.filter((c) => c.name === call.name && equivalent(c.args, call.args)).length ?? 0;
  const verdict = answerVerdict(response?.trace.final, rules);
  // An output on a previous turn is evidence of the requested lineage only.
  // It cannot prove that the runtime actually passed it to this model.
  const ancestors =
    chain.state === "linked"
      ? chain.parents.flatMap((p) => p.points).filter((p) => p.call && call.id && p.call.id === call.id)
      : [];
  const priorCall =
    ancestors.length === 1 &&
    ancestors[0].call?.name === call.name &&
    equivalent(ancestors[0].call?.args, call.args);
  const fieldLoss = ["changed", "type", "absent", "redacted", "invalid"].includes(fields.field);
  const changed = fieldLoss || ["changed", "invalid", "redacted", "summary", "encoded"].includes(fields.status);
  const received = input?.binding === "matched" && input.received;
  const rendered = received && input.rendered;
  const effective = rendered && input.effective;
  const stats = {
    paired: match.status === "both" && !conflict,
    conflict,
    changed,
    received,
    rendered,
    effective,
    repeat: (!!response?.bound && repeated > 0) || match.repeated > 0,
    answer: !!response?.bound && !!response.trace.final?.trim(),
  };
  return {
    next,
    history,
    chain,
    branchChain,
    priorCall,
    match,
    call,
    fieldInput,
    fields,
    fieldLoss,
    input,
    response,
    repeated,
    verdict,
    stats,
    selection,
    files,
    source,
  };
}
export type Turn = NonNullable<ReturnType<typeof inspectTurn>>;
export function firstGap(row: Turn, requireInput = true, verifyField = true, checkRepeat = true) {
  const { match, call, fields, input, stats, chain } = row;
  if (call.state === "missing" || call.state === "ambiguous" || call.state === "conflict") return "host";
  if (stats.conflict) return "association";
  if (chain.state !== "linked" && chain.state !== "direct") return "parent";
  if (
    match.status === "call" ||
    match.status === "neither" ||
    match.status === "text" ||
    (match.status === "result" && !row.priorCall)
  )
    return "request";
  if (row.fieldLoss) return "field";
  if (stats.changed && fields.field !== "matched") return "wrapping";
  if (input && input.binding !== "matched") return "binding";
  if (input?.interrupted) return "interrupted";
  if (!stats.received && (requireInput || match.status === "reference")) return "server";
  if (stats.received && input?.receivedTarget !== "kept") return "receipt";
  if (!stats.rendered && requireInput) return "template";
  if (stats.rendered && input?.renderedTarget !== "kept") return "render";
  if (!stats.effective && requireInput) return "tokens";
  if (stats.effective && input?.target !== "kept") return "window";
  if (verifyField && match.result && (!row.selection.mapping || fields.field !== "matched")) return "chooseField";
  if (stats.repeat) return "repeated";
  if (checkRepeat && !row.stats.answer) return "answer";
  return "checked";
}
export type Gap = ReturnType<typeof firstGap>;

function system(request: HandoverRequest) {
  return [
    request.body.system_prompt,
    request.body.instructions,
    request.body.system,
    request.points.filter((p) => p.role === "system" || p.role === "developer").map((p) => [p.role, p.raw]),
  ];
}
function options(request: HandoverRequest) {
  const skip = [
    "model",
    "messages",
    "input",
    "system",
    "instructions",
    "tools",
    "tool_choice",
    "previous_response_id",
    "request_id",
    "stream",
    "requestId",
    "response_id",
    "responseId",
    "service",
    "instance",
    "session",
    "session_id",
    "atMs",
    "protocol",
  ];
  if (request.body.format === "studio.tool-request.v1" || request.body.format === "studio.tool-messages.v1")
    skip.push("format");
  return Object.fromEntries(Object.entries(request.body).filter(([k]) => !skip.includes(k)));
}
export function compareTurns(a: Turn, b: Turn, same: boolean, fair: boolean, links: Alias[]) {
  if (!same) return "task";
  const target = links.find((l) => l.from === b.call.name)?.to ?? b.call.name;
  if (a.call.name !== target || !equivalent(a.call.args, b.call.args)) return "operation";
  if (a.call.state !== "returned" || b.call.state !== "returned" || !equivalent(a.call.result, b.call.result))
    return "result";
  if (!fair) return "source";
  if (!equivalent(system(a.next), system(b.next))) return "system";
  try {
    const profile = (n: HandoverRequest) =>
      readProfile(JSON.stringify({ tools: n.body.tools, tool_choice: n.body.tool_choice }));
    const x = profile(a.next),
      y = profile(b.next);
    if (!configComparison({ A: x, B: y }, links).valid || !equivalent(a.next.body.tools, b.next.body.tools))
      return "policy";
  } catch {
    return "policy";
  }
  if (!equivalent(options(a.next), options(b.next))) return "options";
  if (!equivalent(a.selection.mapping, b.selection.mapping)) return "mapping";
  if (a.files.request.digest === b.files.request.digest) return "same";
  if (
    [a, b].some(
      (r) => r.stats.conflict || r.match.link === "manual" || !["direct", "linked"].includes(r.chain.state),
    )
  )
    return "association";
  if (a.fieldLoss || b.fieldLoss) return "field";
  if (
    !a.input ||
    !b.input ||
    !sameEffectiveInput(a.input, b.input) ||
    [a, b].some((r) => r.input?.target !== "kept")
  )
    return "input";
  return "aligned";
}
export type PairResult = ReturnType<typeof compareTurns>;
