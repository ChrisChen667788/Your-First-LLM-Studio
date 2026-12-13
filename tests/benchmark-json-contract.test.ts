import assert from "node:assert/strict";
import test from "node:test";

import { getBenchmarkDataset } from "@/lib/agent/benchmark-datasets";
import { evaluateBenchmarkDatasetOutput } from "@/lib/agent/benchmark-evaluation";
import type { AgentBenchmarkDatasetItem } from "@/lib/agent/types";

const item = getBenchmarkDataset("ifeval-starter")?.items.find(
  (entry) => entry.id === "ifeval-json-1",
);
assert.ok(item);

const cases: [string, string, boolean][] = [
  ["two requested keys", '{"status":"ok","reason":"就绪"}', true],
  ["JSON whitespace and reordered keys", ' \n{ "reason": null, "status": "ok" }\t', true],
  ["nested values and punctuation inside a string", JSON.stringify({
    reason: [{ status: "other", note: 'a "quote" : } [ , \\' }], status: "ok",
  }), true],
  ["wrong status", '{"status":"error","reason":"ok"}', false],
  ["wrong case", '{"status":"OK","reason":"ok"}', false],
  ["wrong status type", '{"status":true,"reason":"ok"}', false],
  ["missing reason", '{"status":"ok"}', false],
  ["extra key", '{"status":"ok","reason":"ok","extra":1}', false],
  ["replacement key", '{"status":"ok","detail":"ok"}', false],
  ["conflicting duplicate status", '{"status":"error","status":"ok","reason":""}', false],
  ["escaped duplicate key", String.raw`{"status":"ok","reason":"","r\u0065ason":"again"}`, false],
  ["fenced JSON", '```json\n{"status":"ok","reason":""}\n```', false],
  ["leading explanation", '结果：{"status":"ok","reason":""}', false],
  ["trailing explanation", '{"status":"ok","reason":""}\n完毕。', false],
  ["array around the object", '[{"status":"ok","reason":""}]', false],
  ["two objects", '{"status":"ok","reason":""} {"status":"ok","reason":""}', false],
  ["JSON scalar", "null", false],
  ["malformed JSON", '{"status":"ok","reason":}', false],
];

for (const [description, output, passed] of cases) {
  test(`Chinese JSON instruction: ${description}`, async () => {
    const result = await evaluateBenchmarkDatasetOutput(item, output);
    assert.equal(result.passed, passed, result.rationale);
    assert.equal(result.score, passed ? 100 : 0);
    assert.deepEqual(result.evaluation, {
      evaluatorId: "json-object-exact",
      evaluatorVersion: "1",
      configId: "ifeval-json-1-strict-v1",
      status: "scored",
      rationale: result.rationale,
    });
  });
}

test("historical json-keys keeps its extraction, scores and result identity", async () => {
  const legacyItem: AgentBenchmarkDatasetItem = {
    ...item,
    evaluator: { kind: "json-keys", keys: ["status", "reason"], exactKeys: true },
  };
  const legacy = await evaluateBenchmarkDatasetOutput(
    legacyItem, '结果：{"status":"wrong","reason":"ok"}',
  );
  assert.deepEqual(legacy, { score: 100, passed: true, rationale: "JSON keys matched." });
});
