import test from "node:test";
import assert from "node:assert/strict";
import {
  streamFrames,
  inspectStream,
  streamStage,
  streamSummary,
  StreamFault,
} from "@/features/benchmark/portable-stream";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { makeBudget, freezeScope } from "@/features/benchmark/portable-scope";
import { appendPortable } from "@/features/benchmark/portable-review";
const plan = createPortablePlan(
  {
    scenario: "PrivateCase",
    draft: null,
    at: null,
    tasks: [
      {
        source: "local",
        prompt: "HiddenQuestion",
        critical: true,
        exact: true,
        fields: [{ key: "count", type: "number", value: "11" }],
      },
    ],
  },
  [1],
  "en",
  "PrivateCase",
);
const chunk = (v: unknown) => JSON.stringify({ model: "privateModel", done: false, ...(v as object) });
const payload = [
  chunk({ thinking: "privateReasoning", response: "" }),
  chunk({ response: '{"count":11}', done: true, done_reason: "stop" }),
].join("\n");
test("01–05 · BOM, comments, SSE continuation, original line numbers and non-object input", () => {
  const raw = '\uFEFF: comment\r\nid: 8\r\nevent: chat.start\r\ndata: {"type":\r\ndata: "chat.start"}\r\n\r\n';
  assert.deepEqual(streamFrames(raw).frames, [{ line: 3, event: "chat.start", data: { type: "chat.start" } }]);
  for (const item of [
    "[]",
    "null",
    '{"x":1,"x":2}',
    "data: [DONE]",
    "event: chat.end\ndata: {}",
    "{}",
    "",
    chunk({ side: "A" }),
  ])
    assert.throws(() => inspectStream(item));
  assert.throws(
    () => inspectStream(payload + "\n{broken"),
    (e) => e instanceof StreamFault && e.line === 3,
  );
  assert.throws(() => inspectStream("{}\n".repeat(2049)));
  assert.throws(() => inspectStream("界".repeat(400000)));
});
test("36–45 · no silent task assignment, duplicate admission or inference from private data", async () => {
  const active = await freezeScope(plan, [], makeBudget(plan, [1], "B"), 1, []);
  const preview = inspectStream(payload);
  const base = { active, plan, rows: [] };
  assert.equal(preview.result.status, "complete");
  assert.equal(preview.result.reasoning, 1);
  assert.doesNotMatch(JSON.stringify(preview), /privateReasoning/);
  assert.doesNotMatch(streamSummary(preview), /private|count\\"|11/i);
  assert.equal(streamStage(base, preview, "A", 1), undefined);
  assert.equal(streamStage(base, preview, "B", 2), undefined);
  assert.equal(streamStage(base, inspectStream(payload.split("\n")[0]), "B", 1), undefined);
  const trial = streamStage(base, preview, "B", 1)!;
  assert.equal(trial.row.verdict, "pass");
  assert.equal(trial.row.reply.association, "manual");
  assert.equal(base.rows.length, 0);
  const rows = appendPortable(plan, [], "B", trial.stage).rows!;
  assert.equal(streamStage({ ...base, rows }, preview, "B", 1), undefined);
});
test("46 · inspect 512-frame response with only one valid final stage", () => {
  const stream = Array.from({ length: 512 }, (_, i) => chunk({ response: "字", done: i === 511 })).join("\r\n");
  const review = inspectStream(stream);
  assert.equal(review.result.status, "complete");
  assert.equal(review.result.text, "字".repeat(512));
  assert.equal(inspectStream(stream + "\n" + payload).result.status, "conflict");
});
