import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  maxTimingBytes,
  parseTiming,
  prepareClock,
  timingDigest,
  TimingFault,
} from "@/features/benchmark/portable-client-clock";

const hash = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const stamp = (list: (number | null)[]) => list.map((at, i) => ({ seq: i + 1, at }));
function attachment(raw: string, points: (number | null)[], changes: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: "studio.client-clock.v1",
    unit: "ms",
    clock: "run1",
    request: "req-1",
    digest: hash(raw),
    started: 100,
    sent: 101,
    ended: 140,
    frames: stamp(points),
    ...changes,
  });
}
const issue = (name: TimingFault["issue"], line?: number) => (e: unknown) =>
  e instanceof TimingFault && e.issue === name && (line === undefined || e.line === line);
const one = JSON.stringify({ done: true, request_id: "req-1", response: "privateAnswer" });
const valid = attachment(one, [110]);

test("01–03 · exact envelope with separate durations, no implicit server epoch or idle time", async () => {
  const clock = await prepareClock(one);
  for (const bad of [
    { format: "studio.timing.v1" },
    { unit: "us" },
    { path: "private" },
    { cache: "cached" },
    { serverAt: 1 },
  ]) {
    assert.throws(() => clock(attachment(one, [110], bad)), issue("syntax"));
  }
  assert.throws(() => clock(valid.replace('"unit"', '"un\\u0069t":"ms","unit"')), issue("syntax"));
  assert.throws(() => clock(valid.replace('"seq"', '"seq":1,"seq"')), issue("syntax"));
  assert.throws(() => clock(valid.replace('"seq"', '"secret":"private","seq"')), issue("syntax"));
  for (const bad of [{ clock: "/Users/test" }, { request: "other" }, { request: "" }])
    assert.throws(() => clock(attachment(one, [110], bad)), issue("identity"));
  assert.throws(() => clock(attachment(one, [110], { digest: hash(one).slice(0, 16) })), issue("digest"));
  assert.throws(() => clock(" ".repeat(maxTimingBytes + 1)), issue("size"));
  const timed = clock(attachment(one, [110], { cache: "hit", manual: 0, upstream: 250, queue: 1 }));
  assert.deepEqual(
    [
      timed.started,
      timed.sent,
      timed.firstByte,
      timed.visible,
      timed.ended,
      timed.manual,
      timed.upstream,
      timed.queue,
      timed.cache,
    ],
    [100, 101, null, 110, 140, 0, 250, 1, "hit"],
  );
  assert.doesNotMatch(JSON.stringify(timed), /private/);
  assert.equal(clock(valid).cache, "unknown");
  assert.equal(clock(valid).upstream, null);
});

test("04 · matching hashes include BOM and CRLF; semantic ordinals ignore comments, metadata and line continuations", async () => {
  const chat = (delta: unknown, finish_reason: string | null = null) =>
    JSON.stringify({ id: "chat-1", model: "M", choices: [{ index: 0, delta, finish_reason }] });
  const raw =
    "\uFEFF: keepalive\r\nid: 16\r\ndata: " +
    chat({ role: "assistant" }) +
    "\r\n\r\n" +
    "data: " +
    chat({ reasoning_content: "privateThought" }) +
    "\r\n\r\n" +
    "data: " +
    chat({ content: " \t\u200b" }) +
    "\r\n\r\n" +
    "data: " +
    chat({ content: "字" }, "stop").replace(',"choices"', ',\r\ndata: "choices"') +
    "\r\n\r\n" +
    'data: {"id":"chat-1","model":"M","choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2}}\r\n\r\n' +
    "data: [DONE]\r\n\r\n";
  const meta = attachment(raw, [104, 105, 106, 107, 108, 109], { firstByte: 102 });
  assert.equal(await timingDigest(raw), hash(raw));
  const result = await parseTiming(raw, "\uFEFF" + meta);
  assert.deepEqual(
    [result.firstByte, result.reasoning, result.reasoningLine, result.visible, result.visibleLine],
    [102, 105, 5, 107, 9],
  );
  assert.doesNotMatch(JSON.stringify(result), /privateThought|chat-1|字/);
  for (const changed of [raw.slice(1), raw.replace(/\r/g, ""), raw.replace("keepalive", "heartbeat")])
    await assert.rejects(parseTiming(changed, meta), issue("digest"));
});

test("05 · skipped, repeated, surplus and rounded frame positions fail atomically", async () => {
  const raw = '{"done":false,"response":"a"}\n' + one;
  const clock = await prepareClock(raw);
  const good = attachment(raw, [111, 112]);
  for (const bad of [
    good.replace('"seq":2', '"seq":1'),
    good.replace('"seq":2', '"seq":3'),
    attachment(raw, [111]),
    attachment(raw, [111, 112, 113]),
  ])
    assert.throws(() => clock(bad), issue("sequence"));
  assert.throws(() => clock(good.replace('"seq":2', '"seq":2.0000000000000001')), issue("clock"));
  assert.equal(clock(good).visible, 111);
  await assert.rejects(
    prepareClock(raw.replace('"response":"a"', '"request_id":"req-2","response":"a"')),
    issue("stream", 2),
  );
  await assert.rejects(prepareClock(raw + "\n" + one), issue("stream", 3));
});

test("06–07 · preflight block, empty timeout, first byte and send are distinct", async () => {
  const noSend = await parseTiming("", attachment("", [], { preflight: true, sent: undefined }));
  assert.deepEqual([noSend.preflight, noSend.sent, noSend.firstByte, noSend.visible], [true, null, null, null]);
  const timeout = await parseTiming("", attachment("", []));
  assert.deepEqual([timeout.preflight, timeout.sent, timeout.firstByte, timeout.ended], [false, 101, null, 140]);
  for (const bad of [
    { preflight: true },
    { preflight: true, sent: undefined, firstByte: 110 },
    { sent: undefined },
  ])
    await assert.rejects(parseTiming("", attachment("", [], bad)), issue("clock"));
  await assert.rejects(
    parseTiming(one, attachment(one, [110], { preflight: true, sent: undefined })),
    issue("clock"),
  );
});

test("08–10 · LM thoughts, tools and message frames stay separate; timing alone cannot claim success", async () => {
  const events = [
    { type: "chat.start", model_instance_id: "M" },
    { type: "reasoning.start" },
    { type: "reasoning.delta", content: "privateThought" },
    { type: "reasoning.end" },
    { type: "tool_call.start", tool: "lookup" },
    { type: "tool_call.success", tool: "lookup", arguments: {}, output: "privateTool" },
    { type: "message.start" },
    { type: "message.delta", content: " " },
    { type: "message.delta", content: "privateAnswer" },
  ];
  const raw = events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join("");
  const result = await parseTiming(
    raw,
    attachment(
      raw,
      events.map((_, i) => 102 + i),
    ),
  );
  assert.deepEqual([result.reasoning, result.visible], [104, 110]);
  assert.doesNotMatch(JSON.stringify(result), /private|usable|pass/);
});

test("09 · missing telemetry on first nonblank content cannot be replaced by later deltas", async () => {
  const raw = [
    { message: { thinking: "idea", content: "" }, done: false },
    { message: { content: "a" }, done: false },
    { message: { content: "b" }, done: true },
  ]
    .map((v) => JSON.stringify(v))
    .join("\n");
  const r = await parseTiming(raw, attachment(raw, [null, null, 110]));
  assert.deepEqual([r.reasoning, r.reasoningLine, r.visible, r.visibleLine], [null, 1, null, 2]);
  const tool = JSON.stringify({ done: true, message: { tool_calls: [{}], content: "only tool" } });
  assert.equal((await parseTiming(tool, attachment(tool, [110]))).visibleLine, null);
});

test("46 · preserve zero, bound times and identify the offending attachment line", async () => {
  const read = await prepareClock(one);
  const zero = read(attachment(one, [0], { started: 0, sent: 0, firstByte: 0, ended: 0 }));
  assert.deepEqual([zero.sent, zero.firstByte, zero.visible, zero.ended], [0, 0, 0, 0]);
  for (const bad of ["-1", "-0", "1e309", "1e-600", "101.00000000000000001", "99999999999999999999", "100", "141"])
    assert.throws(() => read(valid.replace('"at":110', '\r\n\r\n"at":' + bad)), issue("clock", 3));
  for (const bad of [
    { ended: 99 },
    { sent: 111 },
    { firstByte: 100 },
    { firstByte: 112 },
    { ended: 86400101 },
    { manual: 86400001 },
  ])
    assert.throws(() => read(attachment(one, [110], bad)), issue("clock"));
});

test("46 · 2048 real ordinal positions are accepted; surplus data is bounded", async () => {
  const raw = '{"response":"","done":false}\n'.repeat(2047) + one;
  const parse = await prepareClock(raw);
  assert.equal(parse(attachment(raw, Array(2048).fill(110))).visibleLine, 2048);
  assert.throws(() => parse(attachment(raw, Array(2049).fill(110))), issue("size"));
});
