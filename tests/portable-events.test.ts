import assert from "node:assert/strict";
import test from "node:test";
import {
  parsePortableResponses as parse,
  stagePortableResponses as stage,
  ResponseError,
} from "@/features/benchmark/portable-responses";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { appendPortable, portableReport } from "@/features/benchmark/portable-review";

const plan = createPortablePlan(
  {
    scenario: "desk",
    draft: null,
    at: null,
    tasks: [
      {
        prompt: "Extract the label code",
        source: "fixture",
        critical: false,
        exact: true,
        fields: [{ key: "code", type: "string", value: "007" }],
      },
    ],
  },
  [1],
  "en",
  "eventfixture",
);
const custom_id = plan.tasks[0].id;
const valid = '{"code":"007"}';
const assistant = (...parts: string[]) => ({
  id: "msg",
  type: "message",
  role: "assistant",
  status: "completed",
  content: parts.map((text) => ({ type: "output_text", text })),
});
const response = (...output: object[]) => ({
  id: "resp",
  object: "response",
  status: "completed",
  metadata: { custom_id },
  output,
});
const decode = (input: unknown) => parse(JSON.stringify(input))[0];
const frame = (type: string, sequence_number: number, fields: object = {}) => ({
  type,
  sequence_number,
  response_id: "resp",
  ...fields,
});
const sse = (...events: Record<string, unknown>[]) =>
  events.map((e) => "event: " + e.type + "\r\ndata: " + JSON.stringify(e) + "\r\n\r\n").join("");
const delta = (seq: number, text: string, content_index = 0) =>
  frame("response.output_text.delta", seq, { output_index: 0, content_index, item_id: "msg", delta: text });
const end = (seq: number, ...parts: string[]) =>
  frame("response.completed", seq, { response: response(assistant(...parts)) });
const first = frame("response.created", 0, {
  response: { object: "response", id: "resp", status: "in_progress", output: [] },
});
const text = delta(1, valid),
  done = end(2, valid);
const read = (...events: Record<string, unknown>[]) => parse(sse(...events))[0].choices[0];

test("11 · explicit Responses envelopes only, no heuristics on legacy output arrays or native timestamps", () => {
  const output = [assistant(valid)];
  const legacy = decode({ custom_id, output, status: "complete" });
  assert.equal(legacy.choices[0].text, JSON.stringify(output));
  const item = decode({
    ...response(...output),
    created_at: 1678901234,
    previous_response_id: "earlier",
    usage: {
      input_tokens: 12,
      output_tokens: 4,
      input_tokens_details: { cached_tokens: 2 },
      output_tokens_details: { reasoning_tokens: 3 },
    },
  });
  assert.equal(item.info.at, undefined);
  assert.equal(item.info.context?.previous, "earlier");
  assert.equal(item.info.context?.cached, 2);
  assert.equal(item.info.cache, "unknown");
  assert.equal(item.info.id, custom_id);
  assert.equal(item.info.responseId, "resp");
  assert.equal(item.choices[0].text, valid);
  assert.throws(() => decode({ ...response(...output), custom_id: "other" }), ResponseError);
  assert.throws(() => decode({ ...response(...output), choices: [] }), ResponseError);
  assert.throws(() => decode({ output, status: "completed" }), ResponseError);
  assert.equal(decode({ custom_id, response: { status_code: 200, body: response(...output) } }).choices[0].text, valid);
  assert.equal(
    decode({ custom_id, response: { status_code: 503, body: response(...output) } }).choices[0].state,
    "error",
  );
});

test("12–14 · assistant text parts preserve exact boundaries, hidden reasoning, refusal and tool data never score", () => {
  const tool = { type: "function_call", arguments: "PrivateArgs" };
  const thinking = { type: "reasoning", summary: ["PrivateReason"] };
  const refusal = { ...assistant(""), content: [{ type: "refusal", refusal: "PrivateRefusal" }] };
  const item = decode({ ...response(tool, thinking, assistant('{"code":', '"007"}')), output_text: "fabricated" });
  assert.equal(item.choices.length, 1);
  assert.equal(item.choices[0].text, valid);
  assert.deepEqual(
    item.choices[0].parts?.map((p) => p.length),
    [8, 6],
  );
  assert.doesNotMatch(JSON.stringify(item), /Private|fabricated/);
  for (const [part, state] of [
    [tool, "tool"],
    [thinking, "reasoning"],
    [refusal, "empty"],
    [{ ...assistant(valid), role: "user" }, "invalid"],
    [assistant(), "empty"],
  ] as const) {
    const a = decode(response(part)).choices[0];
    assert.equal(a.state, state);
    assert.equal(a.text, "");
  }
  assert.equal(decode(response(refusal)).choices[0].eventIssue, "refusal");
});

test("15 · select a specific assistant message before binding or scoring", () => {
  const replies = [decode(response(assistant("{}"), assistant(valid)))];
  assert.equal(stage(plan, replies).ready, false);
  const chosen = stage(plan, replies, { 1: { choice: 1 } });
  assert.equal(chosen.ready, true);
  assert.equal(chosen.stage.replies[0].text, valid);
  const result = appendPortable(plan, [], "A", chosen.stage);
  assert.ok(result.rows);
  assert.equal(portableReport(plan, result.rows).summary.A.personal.passed, 1);
});

test("16 · early text cannot override transport or message status", () => {
  for (const status of ["queued", "in_progress", "cancelled", "failed", "incomplete", "complete", null]) {
    const item = decode({ ...response(assistant(valid)), status });
    assert.notEqual(item.choices[0].state, "complete");
    assert.notEqual(decode(response({ ...assistant(valid), status })).choices[0].state, "complete");
  }
  assert.equal(
    decode({ ...response(assistant(valid)), incomplete_details: { reason: "max_output_tokens" } }).choices[0].state,
    "truncated",
  );
});

test("17 · multiplexed streams group by response identity, never by arrival or transport id", () => {
  const other = [first, text, done].map((e) =>
    JSON.parse(JSON.stringify(e).replaceAll('"resp"', '"resp2"').replaceAll('"msg"', '"msg2"')),
  );
  const mixed = parse(sse(first, other[0], other[1], text, other[2], done));
  assert.deepEqual(
    mixed.map((m) => m.info.responseId),
    ["resp", "resp2"],
  );
  assert.ok(mixed.every((m) => m.choices[0].state === "complete"));
  assert.equal(read(first, { ...text, response_id: undefined }, done).state, "complete");
  assert.equal(read(first, { ...text, response_id: undefined, item_id: undefined }, done).eventIssue, "identity");
  assert.equal(read(first, { ...text, item_id: "wrong" }, done).eventIssue, "unmatched");
  assert.throws(() => read(first, text, { ...done, response_id: "not-resp" }), ResponseError);
});

test("18 · sequence faults remain separate, including a repeated frame and missing sequence numbers", () => {
  assert.equal(read(first, text, text, done).eventIssue, "duplicate");
  assert.equal(read(first, delta(2, valid), done).eventIssue, "gap");
  assert.equal(read(delta(1, valid), first, done).eventIssue, "order");
  assert.equal(read(first, { ...text, sequence_number: undefined }, done).eventIssue, "sequence");
});

test("19 · match deltas piece by piece even when concatenation would hide the first difference", () => {
  const a = read(first, delta(1, "😄a"), end(2, "😄b"));
  assert.equal(a.eventIssue, "difference");
  assert.equal(a.differenceAt, 2);
  assert.equal(a.state, "interrupted");
  assert.equal(read(first, delta(1, "ab"), delta(2, "c", 1), end(3, "a", "bc")).eventIssue, "difference");
  assert.equal(read(first, delta(1, "ab"), delta(2, "c", 1), end(3, "ab", "c")).text, "abc");
  const stream = parse(sse(first, text, end(2, "{}")));
  const rows = appendPortable(plan, [], "A", stage(plan, stream).stage);
  assert.ok(rows.rows);
  assert.equal(portableReport(plan, rows.rows).summary.A.personal.checked, 0);
});

test("20 · EOF, [DONE] and output_text.done cannot replace response.completed", () => {
  assert.equal(read(first, text).eventIssue, "noEnd");
  assert.equal(parse(sse(first, text) + "data: [DONE]\n\n")[0].choices[0].eventIssue, "noEnd");
  assert.equal(
    read(first, text, frame("response.output_text.done", 2, { output_index: 0, content_index: 0, text: valid }))
      .eventIssue,
    "noEnd",
  );
  assert.equal(read(first, end(1, valid)).eventIssue, "unverified");
  assert.equal(read(first, text, frame("response.failed", 2)).state, "error");
  assert.equal(read(first, text, done).state, "complete");
  assert.throws(() => parse('data: {"type":"response.done","type":"response.completed"}'), ResponseError);
});

test("17 · a task cannot be rebound by an event carrying a conflicting ID", () => {
  const final = { ...done, response: { ...response(assistant(valid)), metadata: {} } };
  assert.throws(() => read({ ...first, custom_id }, { ...text, custom_id: "other" }, final), ResponseError);
  assert.throws(() => read(first, { ...text, custom_id: "other" }, done), ResponseError);
  assert.equal(read(first, { ...text, custom_id }, done).state, "complete");
});
