import { z } from "zod";
import { readObject } from "@/features/benchmark/portable-service-parser";
import { check } from "@/features/benchmark/reconcile-adapter-core";
import { isToolReceiptOverview } from "./reconcile-tool-receipt";
import type { CauseProps, CauseReview, TriageLine } from "./triage-types";
import { archiveSchema, reviewArchive } from "./triage-cause-archive";
import {
  budgetSchema, capture, edits, inspectBudget, inspectEdit, inspectInput, inspectReply, rendering,
} from "./triage-cause-run";

const identity = z.string().min(1).max(256);
const evidence = z.strictObject({
  format: z.literal("studio.triage.v1"), origin: z.enum(["record", "drill"]),
  sessionId: identity, turnId: identity, step: z.int().nonnegative(), requestId: identity,
  branch: z.enum(["main", "alternate"]),
  request: capture.optional(), engine: capture.optional(),
  preview: rendering.optional(), render: rendering.optional(),
  budget: budgetSchema.optional(), edit: edits.optional(),
  host: z.strictObject({ operationId: identity, receipt: z.custom<import("./reconcile-tool-receipt").ToolReceiptOverview>(isToolReceiptOverview) }).optional(),
  reply: z.record(z.string(), z.unknown()).optional(), archive: archiveSchema.optional(),
});
export type CauseEvidence = z.infer<typeof evidence>;
type Scope = Pick<CauseProps, "sessionId" | "turnId" | "step" | "branch" | "demo" | "operationId">;

export function readCause(raw: string, scope: Scope) {
  check(raw.length <= 2_097_152 && new TextEncoder().encode(raw).length <= 2_097_152 &&
    !/[\0\uFFFD\uD800-\uDFFF]/u.test(raw));
  const data = evidence.parse(readObject(raw.replace(/^\uFEFF/, "")));
  check(data.origin === (scope.demo ? "drill" : "record") && data.branch === scope.branch &&
    scope.sessionId === data.sessionId && scope.turnId === data.turnId && scope.step === data.step);
  check(!data.host || data.host.operationId === scope.operationId);
  // Validate all selected records before replacing any of the current review.
  inspectCause(data);
  return data;
}

export function revisionQuote(lines: TriageLine[], accepted: CauseProps["accepted"]) {
  const updates = accepted.filter(item => item.role !== "goal");
  const at = Math.max(...updates.map(m => m.turn));
  const matches = lines.filter(l => l.turn === at && updates.some(m =>
    m.turn === at && m.text.trim().length > 0 && l.text.includes(m.text)));
  return matches.length === 1 ? matches[0].text : undefined;
}

export function inspectCause(data?: CauseEvidence, quote?: string) {
  const run = data?.requestId ?? "";
  function renderingOf(source?: CauseEvidence["preview"]) {
    return {
      frontend: source?.frontend, template: source?.template,
      revision: inspectInput(source, run, quote).revision,
    };
  }
  return {
    request: inspectInput(data?.request, run, quote), engine: inspectInput(data?.engine, run, quote),
    preview: renderingOf(data?.preview), render: renderingOf(data?.render),
    budget: data?.budget && inspectBudget(data.budget),
    reply: data?.reply && inspectReply(data.reply, run),
    edit: data?.edit && inspectEdit(data.edit),
    host: data?.host?.receipt.host,
    archive: data?.archive && reviewArchive(data.archive),
  };
}
export type CauseInspection = ReturnType<typeof inspectCause>;

export type CheckKey = "compression" | "request" | "render" | "engine" | "query" | "host" | "budget" | "response";
type Hypothesis = "send" | "compression" | "trim" | "instruction" | "host" | "quota" | "wrapper";
type Status = "possible" | "excluded" | "observed";
export function explain(
  inspection: CauseInspection, props: Pick<CauseProps, "symptom" | "compression">,
  result: CauseReview["result"], unavailable: readonly CheckKey[],
) {
  const { request, render, engine, budget, reply } = inspection;
  const status: Record<Hypothesis, Status> = {
    send: request.revision === "present" ? "excluded" : "possible",
    compression: props.compression === "lost" ? "observed" : props.compression === "kept" ? "excluded" : "possible",
    trim: render.revision === "present" ? "excluded" : "possible",
    instruction: render.revision === "absent" ? "excluded" : "possible",
    host: result === "confirmed" ? "excluded" : "possible",
    quota: budget && (budget.contextLeft === 0 || budget.limitLeft === 0) && !budget.upperBound ? "observed" :
      budget && (budget.contextLeft ?? 0) > 0 && (budget.limitLeft ?? 0) > 0 && !budget.upperBound ? "excluded" : "possible",
    wrapper: reply?.conflict ? "observed" : "possible",
  };
  const hypotheses: Hypothesis[] = props.symptom === "missing" ? ["quota", "wrapper", "host"] :
    props.symptom === "execution" ? ["host", "wrapper"] : ["send", "compression", "trim", "instruction", "host"];
  const missing: CheckKey[] = [];
  const need = (test: boolean, key: CheckKey) => {
    if (test && !unavailable.includes(key)) missing.push(key);
  };
  if (props.symptom === "revision") {
    need(props.compression === "unknown", "compression");
    need(request.revision === "unknown", "request");
    need(render.revision === "unknown", "render");
    if (unavailable.includes("render")) need(engine.revision === "unknown", "engine");
  }
  if (props.symptom === "missing") {
    need(!budget || budget.first === "unknown" || budget.first === "invalid" ||
      budget.used == null || budget.upperBound, "budget");
    need(!reply || reply.incomplete, "response");
  }
  need(result !== "confirmed", "query");
  if (unavailable.includes("query")) need(result !== "confirmed" && !inspection.host, "host");
  if (props.symptom === "execution") need(!reply, "response");
  const review: CauseReview = { result, observedReply: !!reply, incomplete: reply?.incomplete ?? true, missing };
  return { hypotheses, status, review, missing };
}
