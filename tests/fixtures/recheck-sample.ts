import { createHash } from "node:crypto";
export const declaration = (name = "lookup") => ({
  type: "function",
  function: {
    name,
    parameters: {
      type: "object",
      properties: { sku: { type: "string", enum: ["0032", "0012"] }, quantity: { type: "integer" } },
      required: ["sku"],
    },
  },
});
export const profile = (name = "lookup") => ({
  tools: [
    declaration(name),
    {
      type: "function",
      function: { name: "reserve", parameters: { type: "object", properties: { order: { type: "string" } } } },
    },
  ],
  tool_choice: "auto",
});
export function exampleMessages(sku = "0032", name = "lookup", model = "local-1", order = "0012") {
  return {
    model,
    ...profile(name),
    messages: [
      { role: "user", content: "LOCAL_TEST_ONLY" },
      {
        role: "assistant",
        content: "Checking.",
        tool_calls: [{ id: "x", type: "function", function: { name, arguments: JSON.stringify({ sku }) } }],
      },
      { role: "tool", tool_call_id: "x", content: JSON.stringify({ order: "0012" }) },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          { id: "y", type: "function", function: { name: "reserve", arguments: JSON.stringify({ order }) } },
        ],
      },
      { role: "tool", tool_call_id: "y", content: JSON.stringify({ ok: true }) },
      { role: "assistant", content: JSON.stringify({ order }) },
    ],
  };
}
export const sourceA = JSON.stringify(exampleMessages("32"), null, 2);
export const sourceB = JSON.stringify(exampleMessages("0032", "look_up", "local-2"), null, 2);
export const exampleTime = (raw: string, round = 1) =>
  JSON.stringify({
    format: "studio.tool-clock.v1",
    unit: "ms",
    request: "run-" + round,
    clock: "local",
    digest: createHash("sha256").update(raw).digest("hex"),
    started: 10,
    ended: 100,
    spans: [
      { phase: "host", start: 30, end: 60 },
      { phase: "host", start: 51, end: 73 },
    ],
    service: "orders",
    run: { task: "check", round, candidate: "local", kind: "fresh" },
  });
