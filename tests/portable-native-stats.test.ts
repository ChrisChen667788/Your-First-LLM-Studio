import test from "node:test";
import assert from "node:assert/strict";
import { nativeStats } from "@/features/benchmark/portable-native-stats";

// Offline protocol samples only. The metrics must never persist payload text.
type Frame = Record<string, unknown>;
const asLog = (...frames: Frame[]) => frames.map((x) => JSON.stringify(x)).join("\n");
const start = { type: "chat.start", model_instance_id: "private-instance" };
const message = (content: string) => ({ type: "message", content });
const body = (content: string) => [
  { type: "message.start" },
  { type: "message.delta", content },
  { type: "message.end" },
];
const end = (stats: Frame, output = [message("private") as Frame]) => ({
  type: "chat.end",
  result: { model_instance_id: start.model_instance_id, output, stats },
});
const lm = (stats: Frame) => nativeStats(asLog(start, ...body("private"), end(stats)));
const ollama = (fields: Frame) => nativeStats(asLog({ model: "private", done: true, response: "private", ...fields }));
const choice = (content: string, finish_reason: string | null = null) => ({
  index: 0,
  delta: { content },
  finish_reason,
});
const part = (data: Frame) => "data: " + JSON.stringify({ model: "private", id: "private-request", ...data }) + "\n\n";
const done = "data: [DONE]\n\n";
const usage = (completion_tokens: number) => ({
  prompt_tokens: 10,
  completion_tokens,
  total_tokens: 10 + completion_tokens,
});
const head = part({ choices: [choice("")], usage: usage(0) });
const tail = part({ choices: [choice("private", "stop")], usage: usage(1) });

test("11 LM Studio keeps only native aggregate units with no answer or model IDs", () => {
  const stats = lm({
    input_tokens: 646,
    total_output_tokens: 586,
    reasoning_output_tokens: 310,
    tokens_per_second: 29.7539,
    time_to_first_token_seconds: 1.088,
    model_load_time_seconds: 2.656,
  });
  assert.equal(stats.invalid, false);
  assert.deepEqual(
    [stats.input, stats.output, stats.reasoning, stats.generationRate, stats.firstTokenSeconds, stats.loadSeconds],
    [646, 586, 310, 29.7539, 1.088, 2.656],
  );
  assert.doesNotMatch(JSON.stringify(stats), /private/);
});

test("12 absent load stays unknown, observed zero survives and contradictory sources are suppressed", () => {
  assert.equal(lm({}).loadSeconds, null);
  const loaded = (load_time_seconds: number) => [
    { type: "model_load.start" },
    { type: "model_load.end", load_time_seconds },
  ];
  const check = (value: number, stats: Frame) =>
    nativeStats(asLog(start, ...loaded(value), ...body("private"), end(stats)));
  assert.equal(check(0, {}).loadSeconds, 0);
  assert.equal(check(1.25, { model_load_time_seconds: 1.25 }).loadSeconds, 1.25);
  assert.equal(check(1.25, { model_load_time_seconds: 1.5 }).loadSeconds, null);
  assert.equal(check(1.25, { model_load_time_seconds: 1.5 }).invalid, true);
});

test("13/14 first token need not be text and generation speed never becomes a visible rate", () => {
  const stats = nativeStats(
    asLog(
      start,
      { type: "reasoning.start" },
      { type: "reasoning.delta", content: "private" },
      { type: "reasoning.end" },
      ...body("private"),
      end({ total_output_tokens: 40, time_to_first_token_seconds: 0, tokens_per_second: 6 }),
    ),
  );
  assert.equal(stats.firstTokenSeconds, 0);
  assert.equal(stats.generations[0].firstVisible, 6);
  assert.equal(stats.reasoning, null);
  assert.equal(stats.generationRate, 6);
  assert.ok(!("visibleRate" in stats));
  assert.equal(lm({ total_output_tokens: 4, reasoning_output_tokens: 6 }).invalid, true);
});

test("15 second generation after a tool owns a separate line range and no tool details", () => {
  const tool = "private-tool",
    args = { key: "private" },
    output = "private";
  const stats = nativeStats(
    asLog(
      start,
      ...body("private"),
      { type: "tool_call.start", tool },
      { type: "tool_call.success", tool, arguments: args, output },
      ...body("more"),
      end({ total_output_tokens: 4 }, [
        message("private"),
        { type: "tool_call", tool, arguments: args, output },
        message("more"),
      ]),
    ),
  );
  assert.deepEqual(stats.generations, [
    { fromLine: 2, throughLine: 4, firstVisible: 3, beforeTool: true },
    { fromLine: 7, throughLine: 9, firstVisible: 8, beforeTool: false },
  ]);
  assert.equal(stats.output, 4);
  assert.doesNotMatch(JSON.stringify(stats), /private|more/);
  const direct = nativeStats(
    asLog(
      start,
      { type: "tool_call.start", tool },
      { type: "tool_call.success", tool, arguments: args, output },
      ...body("more"),
      end({}, [{ type: "tool_call", tool, arguments: args, output }, message("more")]),
    ),
  );
  assert.deepEqual(direct.generations, [
    { fromLine: 2, throughLine: 2, firstVisible: null, beforeTool: true },
    { fromLine: 4, throughLine: 6, firstVisible: 5, beforeTool: false },
  ]);
});

test("16–18 Ollama rates use only uncached input and matching nanosecond duration", () => {
  const stats = ollama({
    total_duration: 1200000000,
    load_duration: 0,
    prompt_eval_count: 20,
    prompt_eval_cached_count: 18,
    prompt_eval_duration: 500000000,
    eval_count: 6,
    eval_duration: 700000000,
  });
  assert.deepEqual([stats.input, stats.cached, stats.fresh, stats.prefix, stats.inputRate], [20, 18, 2, "partial", 4]);
  assert.deepEqual(
    [stats.totalNs, stats.loadNs, stats.promptNs, stats.outputNs],
    [1200000000, 0, 500000000, 700000000],
  );
  assert.equal(stats.reasoning, null);
  assert.equal(stats.generationRate, null);
  assert.doesNotMatch(JSON.stringify(stats), /private/);
  const bad = ollama({ prompt_eval_count: 10, prompt_eval_cached_count: 11, prompt_eval_duration: 1 });
  assert.deepEqual([bad.prefix, bad.inputRate, bad.fresh], ["invalid", null, null]);
  assert.equal(ollama({ prompt_eval_cached_count: 1 }).invalid, true);
});

test("19 full hit, zero duration and unrepresentable rates never declare infinite throughput", () => {
  for (const ns of [0, 1000]) {
    const full = ollama({ prompt_eval_count: 12, prompt_eval_cached_count: 12, prompt_eval_duration: ns });
    assert.deepEqual([full.prefix, full.fresh, full.inputRate], ["full", 0, null]);
  }
  assert.equal(ollama({ prompt_eval_count: 3, prompt_eval_cached_count: 0, prompt_eval_duration: 0 }).inputRate, null);
  const huge = ollama({
    prompt_eval_count: Number.MAX_SAFE_INTEGER,
    prompt_eval_cached_count: 0,
    prompt_eval_duration: 1,
  });
  assert.deepEqual([huge.invalid, huge.inputRate], [true, null]);
});

test("20 an older log does not imply cache miss", () => {
  const old = ollama({ prompt_eval_count: 15, prompt_eval_duration: 70000000 });
  assert.deepEqual([old.input, old.prefix, old.fresh, old.inputRate], [15, "unknown", null, null]);
  const cold = ollama({ prompt_eval_count: 15, prompt_eval_cached_count: 0, prompt_eval_duration: 1000000000 });
  assert.deepEqual([cold.input, cold.prefix, cold.fresh, cold.inputRate], [15, "none", 15, 15]);
});

test("21/22 take the final vLLM snapshot once, ignoring empty deltas and pending usage", () => {
  const stats = nativeStats(
    head +
      tail +
      part({
        choices: [],
        usage: {
          ...usage(2),
          prompt_tokens_details: { cached_tokens: 9 },
          completion_tokens_details: { reasoning_tokens: 1 },
        },
      }) +
      done,
  );
  assert.equal(stats.protocol, "chat");
  assert.deepEqual([stats.usageLine, stats.input, stats.output, stats.cached, stats.reasoning], [5, 10, 2, 9, 1]);
  const oldDetails = part({
    choices: [choice("")],
    usage: { ...usage(0), prompt_tokens_details: { cached_tokens: 8 } },
  });
  assert.equal(nativeStats(oldDetails + tail + done).cached, null);
  assert.doesNotMatch(JSON.stringify(stats), /private/);
});

test("23 reject identity mixing, backward counters and invalid detail splits", () => {
  const mixed = head + part({ id: "other", choices: [choice("private", "stop")], usage: usage(1) }) + done;
  const backwards = head + tail + part({ choices: [], usage: usage(0) }) + done;
  for (const raw of [mixed, backwards]) {
    const stats = nativeStats(raw);
    assert.deepEqual([stats.invalid, stats.input, stats.output], [true, null, null]);
  }
  const bad = nativeStats(
    head +
      tail +
      part({
        choices: [],
        usage: {
          ...usage(1),
          prompt_tokens_details: { cached_tokens: 15 },
          completion_tokens_details: { reasoning_tokens: 4 },
        },
      }) +
      done,
  );
  assert.deepEqual([bad.invalid, bad.prefix, bad.reasoning], [true, "invalid", null]);
});

test("24 aggregate queue metrics are not assigned to a request", () => {
  const stats = nativeStats(
    head +
      part({
        choices: [choice("private", "stop")],
        queue_time: 12345678,
        metrics: { "vllm:request_queue_time_seconds": 12345678 },
        usage: usage(1),
      }) +
      done,
  );
  assert.equal(stats.output, 1);
  assert.doesNotMatch(JSON.stringify(stats), /queue|12345678/);
});

test("25 abnormal termination excludes untrusted counters at and beyond the error", () => {
  const interrupted =
    head +
    part({ choices: [choice("private", "abort")], usage: usage(70) }) +
    part({ choices: [], usage: usage(88) }) +
    done;
  const stats = nativeStats(interrupted);
  assert.deepEqual([stats.usageLine, stats.input, stats.output], [1, 10, 0]);
  assert.equal(nativeStats(head + tail).output, 1);
});

test("46 malformed payloads and pathological timing values fail closed without leaking raw data", () => {
  for (const raw of ["", "private", "\ufeff{private", "data: [DONE]", "{" + "a".repeat(1048576)]) {
    const stats = nativeStats(raw);
    assert.deepEqual([stats.protocol, stats.invalid, stats.input], ["unknown", true, null]);
    assert.doesNotMatch(JSON.stringify(stats), /private/);
  }
  for (const value of [-1, Number.MAX_SAFE_INTEGER + 1, "private", {}, []]) {
    const stats = ollama({ prompt_eval_duration: value, prompt_eval_count: 8, prompt_eval_cached_count: 1 });
    assert.deepEqual([stats.invalid, stats.promptNs, stats.inputRate], [true, null, null]);
    assert.equal(lm({ time_to_first_token_seconds: value }).firstTokenSeconds, null);
  }
  assert.equal(ollama({ load_duration: 1.25 }).invalid, true);
});
