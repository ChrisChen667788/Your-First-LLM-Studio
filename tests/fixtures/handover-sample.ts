import { createHash } from "node:crypto";
import { exampleMessages } from "./recheck-sample";
const digest = (raw: string) => createHash("sha256").update(raw).digest("hex");
const content = JSON.stringify({ order: "0012" });
export const finalRules = JSON.stringify({
  steps: [{ name: "lookup", arguments: { sku: "0032" } }],
  final: { version: 1, fields: [{ key: "order", type: "string", equals: "0012" }] },
});
export function sample(side = "A") {
  const data = exampleMessages("0032", "lookup", "model-" + side);
  const model = data.model;
  const messages = data.messages.slice(0, 3);
  const host = JSON.stringify({ ...data, messages }, null, 2);
  const meta = { atMs: 42, requestId: "local-" + side, service: "synthetic", instance: "local", session: "s" };
  const request = { ...data, messages };
  const raw = JSON.stringify({ ...meta, request }, null, 2);
  const tool = { role: "tool", callId: "x" };
  const server = {
    format: "studio.handover-input.v1",
    digest: digest(raw),
    requestId: meta.requestId,
    service: meta.service,
    instance: meta.instance,
    session: meta.session,
    startMs: 40,
    endMs: 50,
    received: [
      { role: "user", content: "LOCAL_TEST_ONLY" },
      { ...tool, content },
    ],
    rendered: {
      version: "first",
      text: "Q" + content,
      segments: [
        { role: "user", start: 0, end: 1 },
        { ...tool, start: 1, end: 1 + content.length },
      ],
    },
    effective: {
      tokenizer: "abc",
      renderedIds: [1, 2, 3],
      inputIds: [1, 2, 3],
      spans: [
        { message: 1, start: 0, end: 1 },
        { message: 2, start: 1, end: 3 },
      ],
      kept: [{ start: 0, end: 3 }],
    },
    window: { unit: "tokens", configured: 4096, loaded: 2048, input: 3, reserved: 128 },
    events: ["start", "end"],
  };
  const answer = JSON.stringify({
    format: "studio.turn-answer.v1",
    requestDigest: digest(raw),
    response: { model, done: true, done_reason: "stop", message: { role: "assistant", content } },
  });
  const repeat = JSON.stringify({ model, done: true, done_reason: "stop", message: messages[1] });
  const missing = JSON.stringify({ ...meta, request: { ...request, messages: messages.slice(0, 2) } });
  const wrapped = JSON.stringify({
    ...meta,
    request: {
      ...request,
      messages: [
        ...messages.slice(0, 2),
        { ...messages[2], content: JSON.stringify({ data: { order: "0012" } }) },
      ],
    },
  });
  const parent = (id: string, previous_response_id?: string) =>
    JSON.stringify({
      ...meta,
      response: {
        id,
        previous_response_id,
        object: "response",
        status: "completed",
        output: [
          { type: "function_call", call_id: id === "p" ? "x" : id, name: "lookup", arguments: '{"sku":"0032"}' },
        ],
      },
    });
  const chain = JSON.stringify({
    ...meta,
    request: {
      ...request,
      messages: undefined,
      previous_response_id: "q",
      input: [{ type: "function_call_output", call_id: "x", output: content }],
    },
  });
  return {
    host,
    meta,
    request,
    raw,
    server,
    answer,
    repeat,
    missing,
    wrapped,
    chain,
    parents: [parent("q", "p"), parent("r", "p"), parent("p")],
  };
}
