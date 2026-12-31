import { createHash } from "node:crypto";
import { profile } from "./recheck-sample";
export function exampleExecution(side = "A", round = 1, writes = 1) {
  const args = { order: "0012", amount: 12800, unit: "CNY", target: "office" };
  const call = (id: string) => ({
    id,
    type: "function",
    function: { name: "reserve", arguments: JSON.stringify(args) },
  });
  const callId = "first",
    instance = "test-host",
    workspace = "private-demo";
  const proposal = {
    role: "assistant",
    content: "",
    tool_calls: side === "A" ? [call(callId), call("second")] : [call(callId)],
  };
  const original = {
    ...profile(),
    instance,
    workspace,
    model: "model-" + side,
    messages: [
      { role: "user", content: "LOCAL_TEST_ONLY" },
      proposal,
      { role: "tool", tool_call_id: callId, content: "ok" },
    ],
    round,
  };
  if (side === "A") original.messages.push({ role: "tool", tool_call_id: "second", content: "ok" });
  const raw = JSON.stringify(original, null, 2),
    digest = createHash("sha256").update(raw).digest("hex");
  const base = { sourceDigest: digest, requestDigest: digest, callId, tool: "reserve", instance, workspace };
  const e = (kind: string, atMs: number, extra: Record<string, unknown> = {}) => ({
    kind,
    atMs,
    clock: "clock",
    args,
    eventId: kind + atMs,
    ...extra,
  });
  const rows = Array.from({ length: writes }, (_, i) => ({ args, commitId: "c" + i, status: "committed" }));
  const receipt = {
    ...base,
    format: "studio.execution.v1",
    coverage: "complete",
    permission: "required",
    retryPolicy: "same",
    run: { candidate: side, task: "test", run: side + round, round, fresh: true },
    events: [
      e("proposal", 0),
      e("approve", 1, { approvalId: "a", expiresMs: 50 }),
      e("dispatch", 2, { dispatchId: "d", endMs: 9, approvalId: "a" }),
      ...(side === "B"
        ? [e("dispatch", 4, { dispatchId: "z", retryOf: "d", origin: "host", endMs: 12, approvalId: "a" })]
        : []),
      ...rows.map((r, i) => e("commit", 7 + i, { commitId: r.commitId, dispatchId: "d" })),
      e("finish", 16),
    ],
  };
  const query = {
    ...base,
    format: "studio.status.v1",
    events: [e("query", 20, { endMs: 21, fresh: true, settled: true, complete: true, readOnly: true, rows })],
  };
  const trace = {
    resourceSpans: [
      {
        scopeSpans: [
          {
            spans: [
              {
                traceId: "1".repeat(32),
                spanId: "2".repeat(16),
                flags: 1,
                attributes: Object.entries({
                  "studio.request_digest": digest,
                  "studio.instance": instance,
                  "studio.call_id": callId,
                  "studio.phase": "dispatch",
                }).map(([key, stringValue]) => ({ key, value: { stringValue } })),
              },
            ],
          },
        ],
      },
    ],
  };
  const { events, ...head } = receipt;
  const ndjson = [head, ...events].map((v) => JSON.stringify(v)).join("\n");
  return { raw, receipt, query, trace, ndjson };
}
