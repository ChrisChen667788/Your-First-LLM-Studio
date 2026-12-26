import assert from "node:assert/strict";
import test from "node:test";
import { scoreAndRecordBenchmarkSample } from "@/features/benchmark/score-and-record-sample";
import { benchmarkDatasets } from "@/lib/agent/benchmark-datasets";
import { evaluateBenchmarkDatasetOutput } from "@/lib/agent/benchmark-evaluation";
import type { AgentBenchmarkDatasetEvaluationRule } from "@/lib/agent/types";

function item(id: string) {
  const match = benchmarkDatasets.flatMap(dataset => dataset.items).find(entry => entry.id === id);
  assert.ok(match, id);
  return match;
}

async function check(id: string, answer: string, passed: boolean) {
  const target = item(id);
  const result = await evaluateBenchmarkDatasetOutput(target, answer);
  assert.equal(result.passed, passed, JSON.stringify([id, answer, result.rationale]));
  assert.equal(result.score, passed ? 100 : 0);
  assert.deepEqual(result.evaluation, {
    evaluatorId: target.evaluator.kind,
    evaluatorVersion: "1",
    configId: target.evaluator.kind === "choice-letter" ? "single-letter-ascii-fullwidth-v1" : id + "-strict-v1",
    status: "scored",
    rationale: result.rationale,
  });
}

test("all eight C-Eval and CMMLU samples require a standalone letter", async () => {
  const questions = benchmarkDatasets.filter(d => ["ceval-cs-starter", "cmmlu-cs-starter"].includes(d.id))
    .flatMap(d => d.items);
  assert.equal(questions.length, 8);
  for (const q of questions) {
    assert.equal(q.evaluator.kind, "choice-letter");
    const letter = q.expectedAnswerPreview!;
    await check(q.id, letter, true);
    await check(q.id, " \t" + letter.toLowerCase() + "\r\n", true);
    await check(q.id, letter === "A" ? "B" : "A", false);
    await check(q.id, "Answer: " + letter, false);
    await check(q.id, "", false);
  }
  await check("ceval-os-1", "Answer: unknown", false);
  await check("ceval-net-1", "Ｂ", true);
  await check("ceval-net-1", "ｂ", true);
  for (const value of ["B or C", "A\nB", "B.", "Ⓑ", "Ｂ答案", "B\u200b"]) {
    await check("ceval-net-1", value, false);
  }
});

test("every list item needs 延时 and no extra prose is permitted", async () => {
  const id = "ifeval-bullets-1";
  await check(id, "- 输入延时\r\n* 输出延时\r\n• 总延时", true);
  await check(id, "- 延时\n- abc\n- def", false);
  await check(id, "- 延时\n- 延时\n延时", false);
  await check(id, "说明\n- 延时\n- 延时\n- 延时", false);
  await check(id, "- 延时\n- 延时\n- 延时\n- 延时", false);
});

test("one line must end in the requested case-sensitive suffix", async () => {
  await check("ifeval-lines-1", "完成 DONE\r\n", true);
  for (const value of ["DONE later", "done", "DONE!", "A\nDONE", "A\rDONE", "A\u2028DONE"]) {
    await check("ifeval-lines-1", value, false);
  }
});

test("the second of two sentences must contain the whole word benchmark", async () => {
  const id = "ifeval-sentences-1";
  await check(id, "速度为 3.5。请跑benchmark！", true);
  await check(id, "Ready?\nTry the Benchmark.", true);
  await check(id, "benchmark", false);
  await check(id, "先跑 benchmark。已完成。", false);
  await check(id, "先测试。开始 benchmarking。", false);
  await check(id, "先测试。跑 benchmark。已完成。", false);
});

test("the sample stores the version with the untouched full-width output", async () => {
  const q = item("ceval-net-1");
  const sample = await scoreAndRecordBenchmarkSample({
    run: 1, ok: true, outputText: " Ｂ\n", firstTokenLatencyMs: 2, latencyMs: 10,
    completionTokens: 1, totalTokens: 12, tokenThroughputTps: null,
  }, {
    sampleRun: 1, prompt: q.prompt, itemId: q.id, evaluator: q.evaluator, workloadId: "ceval-cs-starter",
    workloadLabel: "C-Eval", contextWindow: 4096, maxTokens: 64,
  });
  assert.equal(sample.outputText, " Ｂ\n");
  assert.equal(sample.passed, true);
  assert.equal(sample.evaluation?.configId, "single-letter-ascii-fullwidth-v1");
});

test("unversioned snapshots retain their original extraction and scoring semantics", async () => {
  const snapshots: [string, AgentBenchmarkDatasetEvaluationRule, string, string][] = [
    ["ceval-os-1", { kind: "choice-exact", answer: "A" }, "Answer: unknown", "Matched answer A."],
    ["ceval-net-1", { kind: "choice-exact", answer: "B" }, "B or C", "Matched answer B."],
    ["ifeval-bullets-1", { kind: "line-rules", bulletCount: 3, keywords: ["延时"] },
      "- 延时\n- abc\n- def", "Passed 2/2 line/keyword checks."],
    ["ifeval-lines-1", { kind: "line-rules", lineCount: 1, keywords: ["DONE"] },
      "DONE later", "Passed 2/2 line/keyword checks."],
    ["ifeval-sentences-1", { kind: "keyword-match", keywords: ["benchmark"], threshold: 1 },
      "benchmark", "Matched 1/1 keywords."],
  ];
  for (const [id, evaluator, answer, rationale] of snapshots) {
    const result = await evaluateBenchmarkDatasetOutput({ ...item(id), evaluator }, answer);
    assert.deepEqual(result, { score: 100, passed: true, rationale });
  }
});
