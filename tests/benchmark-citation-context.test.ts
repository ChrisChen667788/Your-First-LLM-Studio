import test from "node:test";
import assert from "node:assert/strict";
import { citationDiagnosis, citationPack } from "@/features/benchmark/long-context";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { parseUpgradePack } from "@/features/benchmark/upgrade-planner";
import type { AgentBenchmarkSample } from "@/lib/agent/types";

test("citation presets retain passage placement, exact quotes and explicit abstention", () => {
  const short = parseUpgradePack(citationPack(12)),
    long = parseUpgradePack(citationPack(160));
  assert.deepEqual(
    short.cases.map((c) => c.sourceGroupId),
    long.cases.map((c) => c.sourceGroupId),
  );
  for (const [i, row] of short.cases.entries()) {
    assert.equal(row.contextProbe, "verbatim-v1");
    const fields = row.jsonRule!.fields;
    const obj = Object.fromEntries(fields.map((f) => [f.key, f.equals]));
    assert.equal(evaluatePersonalJson(JSON.stringify(obj), row.jsonRule!, row.caseId).passed, true);
    const lines = row.prompt.split("\n\n")[1].split("\n");
    if (i < 3) assert.ok(lines[[0, 6, 11][i]].includes(String(obj.quote)));
    else assert.deepEqual(obj, { answer: null, quote: null });
    assert.equal(
      evaluatePersonalJson(JSON.stringify({ ...obj, quote: "猜测" }), row.jsonRule!, row.caseId).passed,
      false,
    );
  }
});
test("citation quality requires delivered input and a completed answer", () => {
  const e = {
    effectiveContextWindow: 32768,
    inputTruncated: false,
    inputTokens: 100,
    submittedInputTokens: 100,
  };
  const sample = { ok: true, runtimeEvidence: e, finishReason: "stop" } as AgentBenchmarkSample;
  assert.equal(citationDiagnosis(sample, 32768), null);
  assert.match(citationDiagnosis(sample, 65536)!, /小于请求/);
  assert.match(citationDiagnosis({ ...sample, finishReason: "length" }, 32768)!, /输出达到/);
  assert.match(citationDiagnosis({ ...sample, runtimeEvidence: { ...e, inputTokens: 95 } }, 32768)!, /送达未核实/);
  assert.match(citationDiagnosis({ ...sample, runtimeEvidence: { ...e, inputTruncated: true } }, 32768)!, /截短/);
  assert.match(
    citationDiagnosis({ ...sample, runtimeEvidence: { ...e, effectiveContextWindow: undefined } }, 32768)!,
    /窗口未知/,
  );
  assert.match(
    citationDiagnosis({ ...sample, runtimeEvidence: { ...e, inputTruncated: undefined } }, 32768)!,
    /送达未核实/,
  );
});
