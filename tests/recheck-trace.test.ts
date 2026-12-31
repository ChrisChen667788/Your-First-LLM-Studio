import assert from "node:assert/strict";
import test from "node:test";
import { parseRecheck } from "@/features/benchmark/recheck-trace";

const raw = (value: unknown) => JSON.stringify(value);
const json = (value: unknown) => parseRecheck(raw(value));
const nd = (...rows: unknown[]) => rows.map(raw).join("\n");
const sse = (...rows: unknown[]) =>
  rows.map((row) => "data: " + (row === "[DONE]" ? row : raw(row)) + "\n\n").join("");
const call = (id = "x", args: unknown = { order: "001" }) => ({
  id,
  type: "function",
  function: { name: "lookup", arguments: args },
});
const request = (...ids: string[]) => ({
  role: "assistant",
  content: "checking",
  tool_calls: ids.map((id) => call(id)),
});
const answer = { role: "assistant", content: '{"amount":42}' };
const result = (id: string, content: unknown = { amount: 42 }) => ({ role: "tool", tool_call_id: id, content });
const messages = (...rows: unknown[]) => json({ messages: rows });
const chunk = (delta: unknown, finish_reason: string | null = null, model = "local") => ({
  id: "r",
  model,
  object: "chat.completion.chunk",
  choices: [{ index: 0, delta, finish_reason }],
});
const segment = (value: string, start = false) =>
  chunk({
    tool_calls: [
      {
        index: 0,
        ...(start ? { id: "x" } : {}),
        function: { ...(start ? { name: "lookup" } : {}), arguments: value },
      },
    ],
  });
const done = chunk({}, "tool_calls");
const rspCall = (i = 0, args = '{"id":"007"}') => ({
  type: "function_call",
  id: "item" + i,
  name: "lookup",
  call_id: "host" + i,
  arguments: args,
  status: "completed",
});
const rsp = (...output: unknown[]) => ({ id: "resp", object: "response", status: "completed", output });
const rspEnd = (...items: unknown[]) => ({ type: "response.completed", response: rsp(...items) });
const added = (i: number) => ({
  type: "response.output_item.added",
  output_index: i,
  item: { ...rspCall(i, ""), status: "in_progress" },
});
const delta = (i: number, value: string) => ({
  type: "response.function_call_arguments.delta",
  output_index: i,
  item_id: "item" + i,
  delta: value,
});
const settled = (i: number) => ({
  type: "response.function_call_arguments.done",
  output_index: i,
  item_id: "item" + i,
  arguments: rspCall().arguments,
});
const itemEnd = (i: number) => ({ type: "response.output_item.done", output_index: i, item: rspCall(i) });
const nativeStart = { type: "chat.start", model_instance_id: "instance" };
const nativeCall = { type: "tool_call.start", tool: "lookup" };
const nativeArgs = { type: "tool_call.arguments", tool: "lookup", arguments: { id: 1 } };
const nativeSuccess = { ...nativeArgs, type: "tool_call.success", output: '{"amount":42}' };
const nativeItem = { ...nativeSuccess, type: "tool_call" };
const nativeAnswer = [
  { type: "message.start" },
  { type: "message.delta", content: "OK" },
  { type: "message.end" },
];
const nativeEnd = (...output: unknown[]) => ({
  type: "chat.end",
  result: { model_instance_id: "instance", output },
});
const lm = (...rows: Record<string, unknown>[]) =>
  parseRecheck(rows.map((row) => "event: " + row.type + "\r\ndata: " + raw(row) + "\r\n\r\n").join(""));

test("02 · legacy Chat calls retain their physical lines and original arguments", () => {
  const obj = { model: "local", choices: [{ message: request("x"), finish_reason: "tool_calls" }] };
  const source = "\n" + JSON.stringify(obj, null, 2);
  const trace = parseRecheck(source);
  assert.equal(trace.kind, "chat");
  assert.equal(trace.text, true);
  assert.equal(trace.final, undefined);
  assert.equal(trace.model, "local");
  const c = trace.calls[0];
  assert.equal(c.message, 1);
  assert.equal(c.id, "x");
  assert.match(source.split("\n")[c.line - 1], /\{/);
  assert.match(source.split("\n")[c.argsLine! - 1], /arguments/);
  assert.deepEqual(c.args, { order: "001" });
  assert.equal(c.state, "missing");
});

test("03 · distinguish an ordinary text answer, unsent tool and unreadable reply", () => {
  const content = "<tool_call> is example text only";
  const trace = json({ message: { role: "assistant", content }, done: true });
  assert.equal(trace.problem, undefined);
  assert.equal(trace.final, content);
  assert.equal(trace.calls.length, 0);
  assert.equal(json({ message: answer, done: false }).problem, "incomplete");
  assert.equal(json({ unknown: true }).problem, "unsupported");
  assert.equal(
    json({ done: true, message: { role: "assistant", content: "<think>not an answer</think>" } }).problem,
    "incomplete",
  );
});

test("11 · Responses only projects actual function calls, with distinct item and host ids", () => {
  const r = json(
    rsp(
      { type: "reasoning", summary: "private" },
      { type: "message", role: "assistant", content: [{ type: "output_text", text: "looking" }] },
      rspCall(),
    ),
  );
  assert.equal(r.kind, "responses");
  assert.equal(r.problem, undefined);
  assert.equal(r.text, true);
  assert.equal(r.final, undefined);
  assert.equal(r.calls[0].id, "host0");
  assert.equal(r.calls[0].message, 3);
  assert.deepEqual(r.calls[0].args, { id: "007" });
  assert.doesNotMatch(raw(r), /private|looking/);
  assert.equal(
    json(rsp({ type: "message", role: "assistant", content: [{ type: "output_text", text: "answer" }] })).final,
    "answer",
  );
  assert.equal(json(rsp({ ...rspCall(), status: "in_progress" })).problem, "incomplete");
  assert.equal(json(rsp(rspCall(), { ...rspCall(1), call_id: "host0" })).problem, "ambiguous");
});

test("12 · interleaved Responses item deltas retain per-item completion times", () => {
  const events = [
    added(0),
    added(1),
    delta(1, '{"id":'),
    delta(0, '{"id":"007"}'),
    delta(1, '"007"}'),
    settled(1),
    settled(0),
    itemEnd(1),
    itemEnd(0),
    rspEnd(rspCall(), rspCall(1)),
  ];
  const t = parseRecheck(sse(...events));
  assert.equal(t.problem, undefined);
  assert.deepEqual(
    t.calls.map((c) => [c.id, c.line, c.argsLine, c.endLine]),
    [
      ["host0", 1, 7, 17],
      ["host1", 3, 9, 15],
    ],
  );
  assert.equal(parseRecheck(nd(...events.slice(0, -1))).problem, "incomplete");
  for (const edits of [
    { i: 2, n: { ...delta(1, '{"id":'), item_id: "item0" } },
    { i: 5, n: { ...settled(1), arguments: "{}" } },
    { i: 8, n: { ...itemEnd(0), item: rspCall(0, "{}") } },
    { i: 9, n: rspEnd(rspCall(0, "{}"), rspCall(1)) },
  ]) {
    const copy = [...events];
    copy[edits.i] = edits.n;
    const invalid = parseRecheck(sse(...copy));
    assert.equal(invalid.problem, "mixed");
    assert.equal(invalid.line, 2 * edits.i + 1);
    assert.equal(invalid.calls.length, 0);
  }
});
test("12 · stale IDs, gaps, duplicate end or invalid streamed argument never count", () => {
  const parts = [added(0), delta(0, rspCall().arguments), settled(0), itemEnd(0), rspEnd(rspCall())];
  const seq = parts.map((e, i) => ({ ...e, sequence_number: i }));
  assert.equal(parseRecheck(nd(...seq)).problem, undefined);
  assert.equal(parseRecheck(nd(...seq.slice(1, 3), ...seq.slice(4))).problem, "incomplete");
  assert.equal(parseRecheck(nd({ ...parts[0], response_id: "other" }, ...parts.slice(1))).problem, "mixed");
  assert.equal(parseRecheck(nd(...parts, parts.at(-1))).problem, "duplicate");
  assert.equal(json(rsp(rspCall(0, '{"k":1,"k":2}'))).problem, "arguments");
});

test("13 · LM Studio start, argument and completion coordinates reference event headers", () => {
  const end = nativeEnd(nativeItem, { type: "message", content: "OK" });
  const t = lm(nativeStart, nativeCall, nativeArgs, nativeSuccess, ...nativeAnswer, end);
  assert.equal(t.problem, undefined);
  assert.equal(t.model, "instance");
  assert.equal(t.final, "OK");
  const c = t.calls[0];
  assert.deepEqual([c.line, c.argsLine, c.endLine, c.resultLine, c.resultMessage], [4, 7, 10, 10, 1]);
  assert.deepEqual(c.result, { amount: 42 });
  assert.equal(lm(nativeStart, nativeCall, nativeArgs).problem, "incomplete");
  assert.equal(lm(nativeStart, nativeCall, nativeArgs, nativeSuccess).problem, "incomplete");
  assert.equal(
    lm(nativeStart, nativeCall, nativeArgs, { ...nativeSuccess, arguments: { id: 2 } }, ...nativeAnswer, end)
      .problem,
    "mixed",
  );
  assert.equal(
    lm(nativeStart, nativeCall, nativeSuccess, nativeEnd({ ...nativeItem, output: "another" })).problem,
    "mixed",
  );
  assert.equal(
    lm(nativeStart, nativeCall, { type: "tool_call.failure", reason: "not found" }).problem,
    "upstream",
  );
  assert.equal(json(nativeEnd(nativeItem).result).calls[0].state, "returned");
});
test("14 · Ollama text preceding a real invocation is not the final answer", () => {
  const text = { done: false, message: { role: "assistant", content: "<tool_call>" } };
  const tool = { done: false, message: { role: "assistant", content: "", tool_calls: [call()] } };
  const t = parseRecheck(nd(text, tool, { done: true, done_reason: "stop" }));
  assert.equal(t.kind, "ndjson");
  assert.equal(t.text, true);
  assert.equal(t.final, undefined);
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].line, 2);
});
test("15 · reject unsupported envelopes and changing protocol or identity at the exact bad frame", () => {
  assert.equal(json({ format: "studio.tool-messages.v2", messages: [answer] }).problem, "unsupported");
  const text = { done: false, model: "a", message: answer };
  for (const data of [
    { ...text, model: "b", done: true },
    { message: answer, choices: [], done: true },
    { done: true, type: "response.completed" },
  ]) {
    const t = parseRecheck(nd(text, data));
    assert.equal(t.line, 2);
    assert.equal(t.problem, "mixed");
  }
  const malformed = parseRecheck(nd(text) + "\n{");
  assert.equal(malformed.line, 2);
  assert.equal(malformed.problem, "invalid");
  assert.equal(parseRecheck(" ".repeat(131073)).problem, "large");
});
test("16–17 · transcript links parallel same-name calls in returned order using IDs only", () => {
  const rows = [request("a", "b"), result("b", { amount: 2 }), result("a", { amount: 1 }), answer];
  for (const t of [messages(...rows), json(rows), parseRecheck(nd(...rows))]) {
    assert.equal(t.kind, "messages");
    assert.equal(t.problem, undefined);
    assert.deepEqual(
      t.calls.map((c) => [c.id, c.message, c.resultMessage, c.result]),
      [
        ["a", 1, 3, { amount: 1 }],
        ["b", 1, 2, { amount: 2 }],
      ],
    );
    assert.equal(t.final, answer.content);
  }
  const wrong = messages(request("x"), result("y"), answer);
  assert.equal(wrong.unmatched, 1);
  assert.equal(wrong.calls[0].state, "missing");
  assert.equal(wrong.final, undefined);
  const ambiguous = messages(request("a", "b"), { role: "tool", tool_name: "lookup", content: "{}" }, answer);
  assert.deepEqual(
    ambiguous.calls.map((c) => c.state),
    ["ambiguous", "ambiguous"],
  );
  assert.equal(ambiguous.final, undefined);
});
test("18 · missing result, host error and missing subsequent answer are distinct", () => {
  const opening = request("a");
  assert.equal(messages(opening).calls[0].state, "missing");
  const t = messages(opening, { role: "tool", tool_name: "lookup", content: '{"error":"example"}' });
  assert.equal(t.calls[0].state, "failed");
  assert.equal(t.final, undefined);
  const noNext = messages(opening, result("a"));
  assert.equal(noNext.calls[0].state, "returned");
  assert.equal(noNext.final, undefined);
});
test("19 · replays deduplicate, conflicting results are withdrawn and IDs stay scoped to sessions", () => {
  const a = request("reuse"),
    r = result("reuse", '{"ok":true,"n":1}');
  const same = messages(a, r, result("reuse", { n: 1, ok: true }), answer);
  assert.equal(same.calls[0].duplicates, 1);
  assert.equal(same.final, answer.content);
  const conflict = messages(a, r, result("reuse", "different"), answer);
  assert.equal(conflict.calls[0].state, "conflict");
  assert.equal(conflict.calls[0].result, undefined);
  assert.equal(conflict.final, undefined);
  const sessions = messages(
    ...["first", "second"].flatMap((session_id) => [a, r, answer].map((row) => ({ ...row, session_id }))),
  );
  assert.deepEqual(
    sessions.calls.map((c) => c.state),
    ["returned", "returned"],
  );
  assert.equal(messages(a, r, a).problem, "ambiguous");
});
test("20 · reasoning and a final tool request cannot replace a follow-up answer", () => {
  const rows = [request("x"), result("x")];
  const thinking = { role: "assistant", content: "", reasoning_content: "private" };
  for (const tail of [thinking, { role: "assistant", content: "<think>private</think>" }, request("other")]) {
    const r = messages(...rows, tail);
    assert.equal(r.final, undefined);
    assert.doesNotMatch(raw(r), /private/);
  }
});
test("46 · split Chat calls, prose tags, conflicting IDs and duplicate terminal markers", () => {
  const first = segment('{"k":', true),
    last = segment('"v"}');
  const value = [chunk({ content: "<tool_call>" }), first, last, done, "[DONE]"];
  const valid = parseRecheck(sse(...value));
  assert.equal(valid.calls.length, 1);
  assert.deepEqual(valid.calls[0].args, { k: "v" });
  assert.deepEqual([valid.calls[0].line, valid.calls[0].argsLine, valid.calls[0].endLine], [3, 5, 7]);
  assert.equal(valid.final, undefined);
  assert.equal(parseRecheck(sse(...value.slice(0, -1))).problem, "incomplete");
  assert.equal(parseRecheck(sse(...value, "[DONE]")).problem, "mixed");
  assert.equal(parseRecheck(sse(first, segment('"v"}', true), done, "[DONE]")).calls[0].state, "missing");
  assert.equal(
    parseRecheck(sse(first, chunk({ tool_calls: [{ ...call("other", '"v"}'), index: 0 }] }), done, "[DONE]"))
      .problem,
    "mixed",
  );
  const malformed = raw({ messages: [request("x")] }).replace('"order":"001"', '"order":"001","\\u006frder":2');
  assert.equal(parseRecheck(malformed).problem, "duplicate");
});
test("No final business answer when text precedes host evidence or a raw model response is still waiting", () => {
  assert.equal(messages(request("x"), answer, result("x")).final, undefined);
  assert.equal(messages(request("x"), result("x"), answer, result("x")).final, answer.content);
  assert.equal(messages(request("x"), result("x", null), answer).calls[0].result, null);
  const pending = json(
    rsp(rspCall(), {
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: "not confirmed" }],
    }),
  );
  assert.equal(pending.final, undefined);
  assert.equal(pending.text, true);
  assert.equal(json({ messages: [answer], done: true }).problem, "mixed");
  assert.equal(parseRecheck(raw([answer]) + ',"extra":1').problem, "invalid");
});

test("19–20 · a final answer cannot belong to another session or a later question", () => {
  const a = { session_id: "a" },
    b = { session_id: "b" };
  const ask = { role: "user", content: "new question" };
  const open = { ...request("1"), ...a },
    reply = { ...result("1"), ...a },
    end = { ...answer, ...a };
  for (const record of [
    messages(open, reply, { ...answer, ...b }),
    messages(open, reply, answer),
    messages(open, reply, { ...ask, ...a }, end),
    messages(open, reply, ask, end),
    messages(request("1"), result("1"), ask, answer),
  ]) {
    assert.equal(record.calls[0].state, "returned");
    assert.equal(record.final, undefined);
  }
  const late = messages(open, { ...ask, ...a }, reply, end);
  assert.equal(late.calls[0].state, "missing");
  assert.equal(late.unmatched, 1);
  const two = messages(
    open,
    reply,
    end,
    { ...open, ...b },
    { ...reply, ...b },
    { ...reply, ...b },
    { ...end, ...b },
  );
  assert.deepEqual(
    two.calls.map((c) => [c.session, c.state, c.duplicates]),
    [
      ["a", "returned", undefined],
      ["b", "returned", 1],
    ],
  );
  assert.equal(two.final, undefined);
  assert.equal(messages({ ...ask, ...a }, open, reply, { ...ask, ...b }, end).final, answer.content);
  assert.equal(json({ ...a, messages: [ask, request("1"), result("1"), answer] }).final, answer.content);
});
