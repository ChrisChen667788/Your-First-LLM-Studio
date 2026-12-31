import assert from "node:assert/strict";
import test from "node:test";
import {
  parsePortableResponses,
  readResponseFile,
  ResponseError,
  stagePortableResponses,
  type ResponseBindings,
} from "../features/benchmark/portable-responses";
import type { PortablePlan } from "../features/benchmark/portable-types";
import { batchBytes } from "../features/benchmark/personal-json-batch";

const plan: PortablePlan = {
  batch: "worksheet",
  locale: "en",
  scenario: "fixture",
  tasks: [3, 5].map((line) => ({
    line,
    id: "task-" + line,
    prompt: "test",
    expected: "{}",
    draft: { prompt: "p", source: "s", fields: [], critical: false, exact: true },
    rule: { version: 1, exactKeys: true, fields: [] },
  })),
};
const id = plan.tasks[0].id;
const message = (content: string | null, extra: object = {}) => ({ role: "assistant", content, ...extra });
const choice = (text: string | null, finish_reason: string | null = "stop", extra: object = {}) => ({
  message: message(text, extra),
  finish_reason,
});
const chat = (item: object) => ({ custom_id: id, choices: [item] });
const direct = (output: unknown, n = 1) => ({ custom_id: id, status: "complete", output, studio: { round: n } });
const encode = (...values: unknown[]) => values.map((row) => JSON.stringify(row)).join("\n");
const one = (row: unknown) => parsePortableResponses(encode(row))[0].choices[0];
const check = (text: string, bindings?: ResponseBindings) =>
  stagePortableResponses(plan, parsePortableResponses(text), bindings);
const issue = (code: ResponseError["issue"]) => (err: unknown) => err instanceof ResponseError && err.issue === code;

test("16 · choices require a deliberate pick, keyed to the source row and never to a choice index supplied by the model", () => {
  const text = JSON.stringify(
    {
      custom_id: id,
      id: "resp-17",
      model: "local",
      choices: [
        { index: 4, ...choice("first") },
        { index: 0, ...choice("second") },
      ],
    },
    null,
    2,
  );
  const parsed = parsePortableResponses(text);
  assert.ok(!stagePortableResponses(plan, parsed).ready);
  for (const invalid of [-1, 2, 1.5, NaN])
    assert.ok(!stagePortableResponses(plan, parsed, { 1: { choice: invalid } }).ready);
  const result = stagePortableResponses(plan, parsed, { 1: { choice: 1, id: "task-5" } });
  assert.ok(result.ready);
  assert.equal(result.stage.replies[0].id, id);
  assert.equal(result.stage.replies[0].text, "second");
  assert.equal(result.stage.replies[0].responseId, "resp-17");
});

test("17–19 · tool payloads, reasoning alone, errors and truncated JSON are not scorable", () => {
  const json = '{"units":21}';
  for (const row of [
    choice(null, "tool_calls", { tool_calls: [{ function: { arguments: json } }] }),
    choice(null, "stop", { function_call: { arguments: json } }),
  ])
    assert.deepEqual(one(chat(row)), { text: "", state: "tool" });
  assert.equal(one(chat(choice("", "stop", { reasoning_content: json }))).state, "reasoning");
  assert.deepEqual(one(chat(choice(json, "stop", { reasoning_content: "hidden" }))), { state: "complete", text: json });
  assert.equal(one(chat(choice("", "stop", { thinking: "" }))).state, "empty");
  assert.equal(one(chat(choice(json, "length"))).state, "truncated");
  assert.equal(one(chat(choice(json, null))).state, "interrupted");
  assert.equal(one(chat(choice(json, "content_filter"))).state, "interrupted");
  assert.equal(one(chat(choice(json, "stop", { role: "user" }))).state, "invalid");
  assert.equal(one({ ...direct(json), finish_reason: "length" }).state, "truncated");
  assert.equal(one({ ...direct(json), finish_reason: "cancelled" }).state, "interrupted");
  assert.equal(one({ ...direct(json), status: "partial" }).state, "interrupted");
});

test("20 · prefixes, fences, decimal precision, whitespace and nested JSON lexemes survive parsing", () => {
  const exact = '{"n":1.0000000000000001,"id":9876543210987654321}';
  for (const text of [exact, "  " + exact + "\n", "." + exact, "```json\n" + exact + "\n```"])
    assert.equal(one(chat(choice(text))).text, text);
  const original = '{"custom_id":"task-3","status":"complete","output":' + exact + "}";
  assert.equal(check(original).stage.replies[0].text, exact);
  assert.equal(check(original).stage.replies[0].mode, "unknown");
});

test("21 · native Ollama chat/generate require a real association if custom_id is missing", () => {
  for (const row of [
    { response: "answer", done: true },
    { message: message("answer", { thinking: "x" }), done: true, done_reason: "stop" },
  ]) {
    const parsed = parsePortableResponses(encode(row));
    assert.equal(stagePortableResponses(plan, parsed).ready, false);
    const result = stagePortableResponses(plan, parsed, { 1: { id: "task-5" } });
    assert.ok(result.ready);
    assert.equal(result.stage.replies[0].id, "task-5");
    assert.equal(result.stage.replies[0].text, "answer");
  }
  const foreign = check(encode({ custom_id: "another-batch", response: "answer", done: true }), { 1: { id } });
  assert.equal(foreign.stage.unmatched, 1);
  assert.equal(foreign.ready, false);
});

test("22–23 · Ollama keeps chunk order and requires a terminal frame; no stitching across models or IDs", () => {
  const line = (content: string, done = false) => ({ custom_id: id, message: message(content), model: "local", done });
  const a = line('{"unit'),
    b = line('s":21}'),
    end = line("", true);
  const chunks = encode(a, b, end);
  const p = parsePortableResponses(chunks);
  assert.equal(p.length, 1);
  assert.deepEqual(p[0].choices, [{ text: '{"units":21}', state: "complete" }]);
  assert.deepEqual(
    p[0].chunks?.map((c) => c.line),
    [1, 2, 3],
  );
  for (const text of [
    encode(a, b),
    encode(a, b, { ...end, done_reason: "length" }),
    encode(a, b, { ...end, done_reason: "other" }),
  ]) {
    const item = check(text).stage.replies[0];
    assert.equal(item.text, '{"units":21}');
    assert.notEqual(item.state, "complete");
  }
  assert.equal(one({ response: "{}", done: false }).state, "interrupted");
  assert.equal(one({ response: "{}" }).state, "interrupted");
  assert.equal(one({ message: message("", { thinking: "thinking" }), done: true }).state, "reasoning");
  assert.equal(one({ message: message("", { tool_calls: [{}] }), done: true }).state, "tool");
  for (const last of [
    { ...end, model: "other" },
    { ...end, custom_id: "task-5" },
    { ...end, studio: { round: 2 } },
  ]) {
    const parsed = parsePortableResponses(encode(a, last));
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].choices[0].state, "interrupted");
  }
});

test("24–25 · delivery mode must be declared; absent cache, time and run evidence stays unknown", () => {
  for (const [field, mode] of [
    [{ format: "json" }, "json"],
    [{ format: { type: "object" } }, "schema"],
    [{ studio: { mode: "prompt" } }, "prompt"],
    [{}, "unknown"],
  ] as const) {
    const r = check(encode({ custom_id: id, response: "{}", done: true, ...field })).stage.replies[0];
    assert.equal(r.mode, mode);
    assert.equal(r.cache, "unknown");
    assert.equal(r.runId, undefined);
    assert.equal(r.at, undefined);
  }
  const verified = {
    id: "answer-id",
    custom_id: id,
    choices: [choice("ok")],
    studio: {
      runId: "session",
      responseId: "answer-id",
      cache: "miss",
      round: 2,
      mode: "schema",
      template: "frozen",
      at: "2026-12-29T00:00:00Z",
    },
  };
  const reply = check(encode(verified)).stage.replies[0];
  assert.equal(reply.at, verified.studio.at);
  assert.equal(reply.responseId, verified.id);
  assert.equal(reply.runId, "session");
  assert.throws(() => check(encode({ ...verified, response_format: { type: "json_object" } })), issue("meta"));
  for (const studio of [
    { mode: "other" },
    { cache: "cached" },
    { round: 1.5 },
    { round: 0 },
    { responseId: "wrong" },
    { at: "yesterday" },
    { rounds: 1 },
  ]) {
    assert.throws(() => check(encode({ ...verified, studio })), issue("meta"));
  }
});

test("26–27 · reject stale nested outputs on error, keep unrelated IDs out of the sheet", () => {
  const body = { id: "inner", model: "test", choices: [choice("ok")] };
  const batch = { custom_id: id, id: "outer", response: { status_code: 200, body } };
  const result = check(
    encode(
      { custom_id: "unknown", status: "error" },
      { ...batch, custom_id: "task-5", response: { status_code: 500, body } },
      batch,
    ),
  );
  assert.equal(result.stage.unmatched, 1);
  assert.deepEqual(
    result.stage.replies.map((r) => [r.line, r.state, r.text]),
    [
      [2, "error", ""],
      [3, "complete", "ok"],
    ],
  );
  assert.equal(result.stage.replies[1].responseId, "inner");
  for (const row of [
    { ...batch, error: { message: "error" } },
    { ...batch, response: { body } },
    { ...batch, response: { status_code: 200, error: {}, body } },
    { ...batch, response: { status_code: 200, body: { ...body, error: "old" } } },
  ]) {
    assert.deepEqual(one(row), { state: "error", text: "" });
  }
});

test("27 · a successful inner result cannot override a failed transport or reassign a batch receipt", () => {
  const body = { custom_id: "task-5", choices: [choice("ok")] };
  const response = { status_code: 200, body };
  for (const status_code of [400, 500, "200", null]) {
    assert.deepEqual(one({ custom_id: id, status_code, response }), { state: "error", text: "" });
  }
  assert.throws(() => one({ custom_id: id, response }), issue("meta"));
  assert.throws(() => one({ response }), issue("meta"));
  assert.throws(() => one({ custom_id: "task-5", response: { ...response, custom_id: id } }), issue("meta"));
  assert.deepEqual(one({ custom_id: "task-5", response }), { state: "complete", text: "ok" });
});

test("28 · padding cannot turn a repeated receipt into independent evidence", () => {
  for (const padded of [" receipt", "receipt ", "\u3000receipt", "receipt\u00a0"]) {
    for (const key of ["runId", "responseId"]) {
      assert.throws(() => one({ ...direct("{}"), studio: { round: 2, [key]: padded } }), issue("meta"));
    }
    assert.throws(() => one({ ...direct("{}"), id: padded }), issue("meta"));
    assert.throws(() => one({ ...direct("{}"), custom_id: padded }), issue("meta"));
  }
});

test("28–29 · isolated conflicts, identical copies, distinct rounds and exact source order", () => {
  const first = direct("first"),
    second = direct("second", 2);
  const valid = check(encode(second, first, first));
  assert.equal(valid.stage.duplicates, 1);
  assert.deepEqual(
    valid.stage.replies.map((r) => [r.round, r.line]),
    [
      [2, 1],
      [1, 2],
    ],
  );
  const bad = check(encode(second, first, direct("different")));
  assert.equal(bad.stage.conflicts, 1);
  assert.deepEqual(
    bad.stage.replies.map((r) => r.round),
    [2],
  );
  assert.equal(check(encode(first, direct("different"))).ready, false);
  assert.throws(() => check('{"custom_id":"1","custom\\u005fid":"2"}'), issue("key"));
  assert.throws(() => check(encode({ ...first, choices: [choice("stale")] })), issue("shape"));
});

test("30 · read in bounded UTF-8 segments, stop on early overflow or cancellation, retain no preview on failure", async () => {
  const text = "a".repeat(16383) + "中文";
  assert.equal(await readResponseFile(new Blob([text])), text);
  const invalid = new Blob([new Uint8Array([0xff])]);
  await assert.rejects(() => readResponseFile(invalid), issue("encoding"));
  await assert.rejects(() => readResponseFile(new Blob(["b".repeat(batchBytes + 1)])), issue("size"));
  const many = new Blob(["{}\n".repeat(129), " ".repeat(40000)]);
  let blocks = 0;
  const slice = many.slice.bind(many);
  many.slice = (...args) => {
    blocks++;
    return slice(...args);
  };
  await assert.rejects(() => readResponseFile(many), issue("lines"));
  assert.equal(blocks, 1);
  assert.equal(await readResponseFile(many, () => false), undefined);
  assert.equal(blocks, 1);
  assert.equal(await readResponseFile(new Blob(["{}\r\n".repeat(128)])), "{}\n".repeat(128));
  assert.throws(() => parsePortableResponses(""), issue("empty"));
  assert.throws(() => parsePortableResponses("a".repeat(batchBytes + 1)), issue("size"));
  assert.throws(() => parsePortableResponses("{}\n".repeat(129)), issue("lines"));
  assert.throws(() => parsePortableResponses(encode(direct("x".repeat(12001)))), issue("size"));
  assert.throws(
    () => parsePortableResponses(encode(direct("x")) + "\n{"),
    (e: unknown) => e instanceof ResponseError && e.issue === "json" && e.line === 2,
  );
});

test("17–23 · classify the whole output after joining, without turning reasoning into a final answer", () => {
  const part = (response: string) => ({ custom_id: id, response, done: false });
  const end = { custom_id: id, response: "", done: true };
  const state = (...chunks: object[]) => check(encode(...chunks)).stage.replies[0].state;
  assert.equal(state(part("<thi"), part("nk>value</think>"), end), "reasoning");
  assert.equal(state(part("<think>incomplete"), end), "reasoning");
  assert.equal(state(part("<think>incomplete")), "interrupted");
  assert.equal(one(direct("<think>answer</think>")).state, "reasoning");
  assert.equal(state(part("<think>thought</think>"), part("{}"), end), "complete");
  assert.equal(state({ ...part(""), thinking: "hidden" }, end), "reasoning");
  assert.equal(state({ ...part(""), thinking: "hidden" }, part("{}"), end), "complete");
});

test("26–27 · one stale body cannot override nested failure or a higher-level truncation", () => {
  const body = { choices: [choice("{}")] };
  const response = { status_code: 200, body };
  for (const value of ["failed", "error", "partial", "incomplete", "pending", "cancelled"]) {
    for (const received of [
      { ...response, status: value },
      { ...response, body: { ...body, status: value } },
    ])
      assert.notEqual(one({ custom_id: id, response: received }).state, "complete");
  }
  for (const row of [
    { truncated: true, response },
    { response: { ...response, truncated: true } },
    { response, finish_reason: "length" },
  ])
    assert.equal(one({ custom_id: id, ...row }).state, "truncated");
});
