import { demoLines, ticketWords } from "./triage-intent";
import type { CauseEvidence } from "./triage-cause";

export function causeDemo(locale: string, detailed = false): CauseEvidence {
  const { goal, two, three } = ticketWords(locale);
  const request = {
    complete: true,
    body: {
      request_id: "r7", parallel_tool_calls: false,
      messages: demoLines(locale, "main").map(line => ({ role: "user", content: line.text })),
    },
  };
  const trace = {
    answer: goal, steps: ["start", "error-A", "end"], failures: [2],
    judge: { complete: true, input: { prompt: "compare", steps: [{ step: 1, event: "start" }, { step: 3, event: "end" }] } },
  };
  const page = { start: 1, rows: Array.from({ length: 50 }, (_, testIdx) => ({ testIdx, promptIdx: 0, success: true })) };
  const preview = { ...request, frontend: "1.0", template: "2.0" };
  return {
    format: "studio.triage.v1", origin: "drill", branch: "main", sessionId: "example", turnId: "turn-7",
    step: 1, requestId: "r7", request,
    engine: { complete: true, body: { request_id: "r7", messages: request.body.messages.slice(0, 1) } },
    preview,
    budget: { window: 4096, input: 3840, limit: 512, output: 256, reasoning: 256 },
    edit: {
      before: { version: "v1", text: three }, after: { version: "v2", text: two },
      next: { request_id: "r8", messages: [{ role: "assistant", versionId: "v2", content: two }] },
    },
    archive: {
      traces: [trace, { ...trace, steps: ["start", "error-B", "end"] }],
      results: { source: "lab", evaluation: "run-101", total: 51, pages: detailed ?
        [page, { start: 51, rows: [{ testIdx: 50, promptIdx: 0, success: false }] }] : [page] },
      index: { complete: true, entries: Array.from({ length: 101 }, (_, i) =>
        ({ source: "lab", evaluation: "run-" + (i + 1), purged: i === 5 })) },
    },
    ...(detailed ? {
      render: { ...preview, body: { request_id: "r7", messages: request.body.messages.slice(0, 1) } },
      reply: {
        request_id: "r7", object: "response", status: "completed",
        output: [{ type: "message", role: "assistant", status: "failed",
          content: [{ type: "output_text", text: goal + " · " + three }] }],
      },
    } : {}),
  };
}

// Illustrative shape only. Never interpolate a real identifier or message.
export function causeExample(locale: string) {
  const { archive, ...source } = causeDemo(locale, true);
  return JSON.stringify({
    ...source, origin: "record", sessionId: "SESSION_ID", turnId: "TURN_ID",
    archive: {
      traces: archive?.traces,
      results: { source: "lab", evaluation: "run-101", total: 51,
        pages: [{ start: 51, rows: [{ testIdx: 50, promptIdx: 0, success: false }] }] },
      index: { complete: false, entries: [{ source: "lab", evaluation: "run-101" }] },
    },
  }, null, 2);
}

export const queryExample = [
  "operationId,recordId,status,queriedAt,filtered,complete,consistent",
  "OPERATION_ID,ENTRY_ID,committed,2026-12-30T10:00:00Z,true,true,true",
].join("\n");
