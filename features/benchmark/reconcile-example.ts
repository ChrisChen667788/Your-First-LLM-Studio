export const walkthrough = [
  JSON.stringify(
    {
      service: "shop",
      requestId: "req-01",
      operationId: "op-01",
      messages: [
        {
          role: "assistant",
          tool_calls: ["001", "002"].map((id) => ({
            id,
            type: "function",
            function: { name: "submit", arguments: "{}" },
          })),
        },
      ],
    },
    null,
    2,
  ),
  JSON.stringify([
    { service: "shop", event: "dispatch", callId: "001", operationId: "op-01", dispatchId: "send-01" },
  ]),
  "operationId,recordId,status,filtered,complete,consistent,queriedAt\nop-01,0001,committed,true,true,true,2026-01-02T18:30:00Z",
];
