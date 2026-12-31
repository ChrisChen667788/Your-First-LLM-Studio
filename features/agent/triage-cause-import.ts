import { readObject } from "@/features/benchmark/portable-service-parser";
import { parseHandoverRequest } from "@/features/benchmark/handover-request-parse";
import { check } from "@/features/benchmark/reconcile-adapter-core";
import { promptfooPage } from "./triage-cause-archive";
import { inspectInput, inspectQuery, inspectReply } from "./triage-cause-run";
import { inspectCause, readCause } from "./triage-cause";
import type { CauseProps } from "./triage-types";

export type FileKind = "run" | "query" | "promptfoo" | "request" | "engine" | "response";

export function readAttachment(kind: FileKind, raw: string, scope: CauseProps, quote?: string) {
  check(!scope.demo && scope.branch !== "unknown");
  if (kind === "query") return { kind, result: inspectQuery(raw, scope.operationId) };
  if (kind === "run") return { kind, data: readCause(raw, scope) };
  if (kind === "promptfoo") return { kind, page: promptfooPage(raw) };
  // Standalone exports lack a verified link to this session. Their readings
  // remain in a separate preview, even when the request ID happens to match.
  const body = readObject(raw.replace(/^\uFEFF/, ""));
  const preview = inspectCause();
  if (kind === "response") {
    const request_id = body.request_id ?? "preview";
    check(typeof request_id === "string");
    preview.reply = inspectReply({ ...body, request_id }, request_id);
  } else {
    const request = parseHandoverRequest(raw, "request");
    const request_id = request.requestId ?? "preview";
    const captured = { complete: body.partial !== true && body.truncated !== true,
      body: { ...request.body, request_id } };
    preview[kind] = inspectInput(captured, request_id, quote);
  }
  return { kind, preview };
}
