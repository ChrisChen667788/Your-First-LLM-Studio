import test from "node:test";
import assert from "node:assert/strict";
import { durationReport, inputBand, durationLimit } from "@/features/benchmark/portable-durations";

const ollama = {
  done: true,
  total_duration: 1500001,
  load_duration: 700000,
  prompt_eval_duration: 600000,
  eval_duration: 400000,
  prompt_eval_count: 81,
};
const timed = (requestMs: number, responseMs: number, patch = {}) => ({
  timing: { clock: "monotonic", host: "device", origin: "session", requestMs, responseMs, ...patch },
});
const lines = (...records: unknown[]) => records.map((record) => JSON.stringify(record)).join("\n");

test("21 · Ollama integer nanoseconds retain raw digits through JSONL, wrapped and stream-final forms", () => {
  const report = durationReport([
    lines({ done: false, ...{ eval_duration: 43 } }, { reply: ollama }),
    '{"done":true,"total_duration":9007199254740993,"eval_duration":1,"load_duration":0}',
  ]);
  assert.equal(report.measured, 2);
  assert.equal(report.rows[0].issue, "progress");
  assert.equal(report.rows[1].measured?.ms, "1.500001");
  assert.deepEqual(report.rows[2].stages?.total_duration, { ns: "9007199254740993", ms: "9007199254.740993" });
  assert.equal(report.rows[2].stages?.load_duration?.ms, "0");
  assert.equal(report.rows[2].stages?.eval_duration?.ms, "0.000001");
  assert.deepEqual([report.rows[2].file, report.rows[2].line], [2, 1]);
});
test("21 · negative, overflow, repeated and fractional native fields do not round to valid measures", () => {
  const report = durationReport([
    '{"eval_duration":4,"eval_duration":5}',
    lines({ total_duration: -5 }, { total_duration: 1.2 }, { total_duration: "5" }),
    '{"total_duration":9223372036854775808}',
  ]);
  assert.equal(report.measured, 0);
  assert.equal(report.rows.filter((r) => r.issue === "bad").length, 5);
});
test("22 · missing, coincident, overlapping and unaccounted duration fields never derive a queue", () => {
  const report = durationReport([
    JSON.stringify([
      { ...ollama, total_duration: undefined },
      { total_duration: 500 },
      ollama,
      { ...ollama, total_duration: 1700000 },
      { ...ollama, total_duration: 1800000 },
    ]),
  ]);
  assert.deepEqual(
    report.rows.map((r) => r.status),
    ["missing", "missing", "over", "equal", "gap"],
  );
  assert.equal(report.measured, 4);
  assert.equal(report.coverage, undefined);
  assert.doesNotMatch(JSON.stringify(report), /queue/);
});
test("23 · only a declared common monotonic origin enables interval union across requests", () => {
  const pair = durationReport([lines(timed(5, 15), timed(11, 24), timed(26, 29))]);
  assert.deepEqual(pair.coverage, { samples: 3, ms: 22 });
  for (const change of [
    { host: "other" },
    { origin: "other" },
    { clock: "wall" },
    { host: undefined },
    { origin: undefined },
  ]) {
    const split = durationReport([lines(timed(5, 15), timed(11, 24, change))]);
    assert.equal(split.coverage, undefined);
  }
  const response = { response: { body: { object: "response", created_at: 138, completed_at: 142 } } };
  const partial = durationReport([lines(response, timed(10, 1), timed(13, 15, { clock: "wall" }))]);
  assert.equal(partial.measured, 0);
  assert.equal(partial.rows[0].points?.created, 138);
  assert.equal(partial.rows[0].points?.completed, 142);
  assert.equal(partial.rows[1].issue, "bad");
  assert.equal(partial.rows[2].points?.requestMs, 13);
});
test("24 · only shared input bands and the same clock basis create comparison candidates", () => {
  assert.deepEqual([0, 511, 512, 2047, 2048, 8191, 8192, -1].map(inputBand), [
    "0–511",
    "0–511",
    "512–2047",
    "512–2047",
    "2048–8191",
    "2048–8191",
    "8192+",
    undefined,
  ]);
  const parsed = durationReport([
    lines(
      ollama,
      { ...ollama, prompt_eval_count: 511 },
      { ...ollama, prompt_eval_count: 512 },
      { ...ollama, prompt_eval_count: undefined },
      { usage: { input_tokens: 81 }, studio: { elapsedMs: 20, clock: "dispatch" } },
      { ...ollama, usage: { prompt_tokens: 130 } },
    ),
  ]);
  assert.equal(parsed.paired, 2);
  assert.deepEqual(
    parsed.rows.map((r) => r.matches),
    [1, 1, 0, 0, 0, 0],
  );
  assert.equal(parsed.rows[5].issue, "bad");
});
test("25 · estimates and duplicate replies are kept apart from measured records; no user content is rendered", () => {
  const privateReply = {
    ...ollama,
    model: "SecretAlias",
    id: "SecretId",
    message: { content: "SecretMessage" },
    timing: { estimatedMs: 99 },
  };
  const report = durationReport([
    lines(
      privateReply,
      { timing: { estimatedMs: 80 } },
      privateReply,
      { prompt: "SecretQuestion" },
      { studio: { elapsedMs: 400, clock: "received" } },
    ),
  ]);
  assert.deepEqual([report.rows.length, report.measured, report.estimated], [5, 1, 2]);
  assert.equal(report.rows[2].issue, "duplicate");
  assert.doesNotMatch(JSON.stringify(report), /Secret/);
  assert.throws(() => durationReport(["量".repeat(100000)]), RangeError);
  assert.throws(() => durationReport(["{}\n".repeat(durationLimit.rows + 1)]), RangeError);
  assert.throws(() => durationReport(Array(durationLimit.files + 1).fill("{}")), RangeError);
});
