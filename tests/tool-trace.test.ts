import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArguments, parseToolTrace } from "../features/benchmark/tool-trace";
import type { TraceProblem } from "../features/benchmark/tool-trace-types";

const stringify = (value: unknown) => JSON.stringify(value);
const fn = (args: unknown, name = "calendar.find") => ({ type: "function", function: { name, arguments: args } });
const msg = (calls: unknown[], content: string | null = null) => ({
  role: "assistant",
  content,
  tool_calls: calls,
});
const chat = (calls: unknown[], content: string | null = null, reason: string | null = "tool_calls") =>
  stringify({
    choices: [{ index: 0, message: msg(calls, content), finish_reason: reason }],
  });
const ollama = (calls: unknown[], done = true, content = "") =>
  stringify({
    model: "local",
    done,
    message: msg(calls, content),
    ...(done ? { done_reason: "stop" } : {}),
  });
const event = (delta: unknown, finish_reason: string | null = null, id = "A") =>
  stringify({ id, choices: [{ delta, index: 0, finish_reason }] });
const sse = (...events: string[]) => events.map((line) => "data: " + line + "\r\n\r\n").join("");
const end = event({}, "tool_calls");
const done = "[DONE]";
const part = (index: number, args: string, name?: string, id?: string) => ({
  index,
  id,
  function: { name, arguments: args },
});
const trace = (raw: string) => {
  const result = parseToolTrace(raw);
  assert.equal(result.ok, true);
  return result;
};
const error = (raw: string, problem: TraceProblem) => assert.deepEqual(parseToolTrace(raw), { ok: false, problem });

test("3.20.1 final Chat Completions message", () => {
  const raw = chat([fn('{"day":"周四"}')]);
  assert.deepEqual(trace(raw), {
    ok: true,
    kind: "chat",
    text: false,
    calls: [{ name: "calendar.find", args: { day: "周四" } }],
  });
  error(raw.replace("assistant", "user"), "unsupported");
});
test("3.20.2 final native Ollama message", () => {
  const raw = ollama([fn({ day: "木曜日" })]);
  assert.equal(trace(raw).kind, "ollama");
  assert.deepEqual(trace(raw).calls[0].args, { day: "木曜日" });
  assert.equal(trace(JSON.stringify(JSON.parse(raw), null, 2)).kind, "ollama");
});
test("3.20.3 separate visible content from calls and reasoning", () => {
  const r = trace(chat([fn("{}")], "private message"));
  assert.equal(r.text, true);
  assert.doesNotMatch(stringify(r), /private/);
  assert.equal(trace(chat([fn("{}")], "  ")).text, false);
  assert.equal(
    trace(chat([fn("{}")]).replace('"content":null', '"content":null,"reasoning_content":"hidden"')).text,
    false,
  );
});
test("3.20.4 no tool call can be a valid result", () => {
  const ordinary = trace(chat([], "Hello", "stop"));
  assert.equal(ordinary.text, true);
  assert.equal(ordinary.calls.length, 0);
  assert.equal(trace(ollama([], true, "你好")).calls.length, 0);
});
test("3.20.5 refuse multiple candidate choices or nonzero index", () => {
  error('{"choices":[{},{}]}', "ambiguous");
  error(chat([fn("{}")]).replace('"index":0', '"index":1'), "ambiguous");
});
test("3.21.1 JSON arguments must decode exactly once", () => {
  assert.deepEqual(parseArguments('{"nested":[{},true,0]}'), { nested: [{}, true, 0] });
  assert.equal(parseArguments(stringify('{"ok":true}')), null);
  error(chat([fn("[")]), "arguments");
});
test("3.21.2 native arguments preserve own keys without prototype merge", () => {
  const call = trace(ollama([fn(JSON.parse('{"__proto__":{"ok":1},"constructor":"value"}'))])).calls[0];
  assert.equal(Object.hasOwn(call.args, "__proto__"), true);
  assert.equal(Object.hasOwn(call.args, "ok"), false);
  assert.equal(call.args.constructor, "value");
});
test("3.21.3 reject nested duplicate keys even after Unicode unescape", () => {
  const duplicate = String.raw`{"q":[{"city":1,"\u0063ity":2}]}`;
  assert.equal(parseArguments(duplicate), null);
  error(chat([fn(duplicate)]), "duplicate");
  error(ollama([fn({})]).replace('"arguments":{}', '"arguments":' + duplicate), "duplicate");
  error(chat([fn("{}")]).replace('"choices":', '"choices":[],"choices":'), "duplicate");
});
test("3.21.4 no arrays, numeric overflow, unsafe integers or broken unicode", () => {
  for (const raw of ["null", "true", "[{}]", '{"n":1e400}', '{"id":9007199254740993}', '{"s":"\\ud800"}']) {
    assert.equal(parseArguments(raw), null);
    error(chat([fn(raw)]), "arguments");
  }
  assert.deepEqual(parseArguments('{"s":"🪴"}'), { s: "🪴" });
});
test("3.21.5 reject truncated and abnormal terminal states", () => {
  for (const reason of [null, "length", "content_filter", "error"])
    error(chat([fn("{}")], null, reason), "incomplete");
  error(ollama([], false), "incomplete");
  error(ollama([]).replace('"stop"', '"length"'), "incomplete");
  error(chat([]), "incomplete");
});
test("3.22.1 SSE messages include comments, usage-only trailer and CRLF", () => {
  const raw =
    ": keepalive\r\n\r\nevent: message\r\n" +
    sse(event({ content: "okay" }), event({}, "stop"), '{"choices":[],"usage":{}}', done);
  assert.deepEqual(trace(raw), { ok: true, kind: "sse", calls: [], text: true });
  assert.equal(trace(raw.replace(/\r\n\r\n/g, "\n")).kind, "sse");
});
test("3.22.2 reconstruct fragmented arguments by index", () => {
  const start = event({ tool_calls: [part(0, '{"q', "city_lookup", "c1")] });
  const tail = event({ tool_calls: [part(0, '":"重庆"}')] });
  assert.deepEqual(trace(sse(start, tail, end, done)).calls, [{ name: "city_lookup", args: { q: "重庆" } }]);
  error(sse(start, end, done), "arguments");
});
test("3.22.3 parallel tool streams keep independent arguments", () => {
  const frames = sse(
    event({ tool_calls: [part(1, '{"n":', "B", "b"), part(0, '{"n":', "A", "a")] }),
    event({ tool_calls: [part(1, "2}"), part(0, "1}")] }),
    end,
    done,
  );
  assert.deepEqual(trace(frames).calls, [
    { name: "A", args: { n: 1 } },
    { name: "B", args: { n: 2 } },
  ]);
  error(frames.replace('"id":"a"', '"id":"b"'), "ambiguous");
});
test("3.22.4 missing terminator or finish reason never pass", () => {
  const start = event({ tool_calls: [part(0, "{}", "tool")] });
  error(sse(start, end), "incomplete");
  error(sse(start, done), "incomplete");
  error(sse(start, event({}, "length"), done), "incomplete");
  error(sse(start, end, done, done), "mixed");
});
test("3.22.5 mixed stream identities fail closed", () => {
  const start = event({ tool_calls: [part(0, "{", "tool", "c0")] });
  error(sse(start, event({}, "tool_calls", "B"), done), "mixed");
  error(sse(start, event({ tool_calls: [part(0, "}", undefined, "c1")] }), end, done), "mixed");
  error(sse(start, event({ tool_calls: [part(0, "}", "other")] }), end, done), "mixed");
  error(sse(start) + ollama([]), "mixed");
});
test("3.23.1 native NDJSON accepts trailing status and detects changed model", () => {
  const raw = [ollama([], false, "answer"), '{"model":"local","done":true}'].join("\r\n");
  assert.equal(trace(raw).kind, "ndjson");
  error(raw.replace("local", "other"), "mixed");
  error(raw + "\n" + ollama([]), "mixed");
});
test("3.23.2 preserve repeated native calls for the reviewer", () => {
  const raw = [ollama([fn({ q: 1 })], false), ollama([fn({ q: 1 })], false), ollama([])].join("\n");
  assert.deepEqual(
    trace(raw).calls.map((c) => c.args),
    [{ q: 1 }, { q: 1 }],
  );
});
test("3.23.3 upstream failure never includes original payload", () => {
  const fault = '{"error":{"message":"sensitive text"}}';
  error(fault, "upstream");
  error(ollama([], false) + "\n" + fault, "upstream");
  error(sse(event({ content: "a" }), fault, done), "upstream");
});
test("3.23.4 unknown protocol and valid no-call remain different", () => {
  error('{"output_text":"hi"}', "unsupported");
  error("hello", "invalid");
  error('{"choices":[{"message":{"function_call":{}},"finish_reason":"stop"}]}', "unsupported");
  assert.equal(trace(chat([], "no", "stop")).calls.length, 0);
});
test("3.23.5 enforce UTF-8 size, nesting, frame and call limits", () => {
  error(chat([], "中".repeat(45000), "stop"), "large");
  assert.equal(parseArguments("[".repeat(40) + "0" + "]".repeat(40)), null);
  error(chat(Array(33).fill(fn("{}"))), "large");
  assert.equal(trace(chat(Array(32).fill(fn("{}")))).calls.length, 32);
  error(Array(1025).fill('{"done":false}').join("\n"), "large");
  error(chat([fn("{}", "x".repeat(129))]), "unsupported");
});

test("a terminal empty reply is not evidence of successful abstention", () => {
  error(chat([], null, "stop"), "incomplete");
  error(ollama([], true, "  "), "incomplete");
  error(ollama([], false, "") + "\n" + ollama([], true, ""), "incomplete");
  error(sse(event({ content: "" }), event({}, "stop"), done), "incomplete");
  assert.equal(trace(chat([], "no request", "stop")).calls.length, 0);
});

test("avoid false matches when an argument silently rounds to a different decimal", () => {
  for (const n of ["1e-999", "-3e-400", "1.000000000000000001", "0.30000000000000001"]) {
    const raw = '{"amount":' + n + "}";
    assert.equal(parseArguments(raw), null);
    error(chat([fn(raw)]), "arguments");
    error(ollama([fn({})]).replace('"arguments":{}', '"arguments":' + raw), "invalid");
  }
  assert.deepEqual(parseArguments('{"a":10e-1,"b":1.00,"c":0.1,"d":"1e-999","e":-0.0010,"f":-5e-7}'), {
    a: 1,
    b: 1,
    c: 0.1,
    d: "1e-999",
    e: -0.001,
    f: -5e-7,
  });
});
