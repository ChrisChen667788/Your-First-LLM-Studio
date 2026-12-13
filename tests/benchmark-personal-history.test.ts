import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import type { BenchmarkPersonalCase } from "@/lib/agent/types";
import type { BenchmarkAnswerPage, BenchmarkHistoryResponse } from "@/features/benchmark/contracts";

const dir = mkdtempSync(path.join(tmpdir(), "benchmark-personal-history-"));
process.env.LOCAL_AGENT_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

function makeCases(count: number): BenchmarkPersonalCase[] {
  return Array.from({ length: count }, (_, i) => ({
    caseId: `case-${i + 1}`, prompt: "What is the amount?", scenario: "Extract an amount",
    source: `Private document ${i + 1}`, sourceGroupId: `document-${i + 1}`,
  }));
}

function answerRequest(runId: string, offset = 0) {
  const url = new URL("http://localhost/api/benchmarks/history");
  url.search = new URLSearchParams({ runId, offset: String(offset) }).toString();
  return new Request(url);
}

for (const count of [1, 5, 12]) {
  test(`history pages retain all ${count} case identities after editing or deleting the pack`, async () => {
    const { createManagedBenchmarkPromptSet, deleteManagedBenchmarkPromptSet, updateManagedBenchmarkPromptSet } =
      await import("@/lib/agent/benchmark-prompt-set-store");
    const { buildPlan, expandPlanTasks } = await import("@/features/benchmark/run-plan");
    const { buildBenchmarkRunPayload } = await import("@/features/benchmark/run-payload");
    const { appendBenchmarkRunLog } = await import("@/features/benchmark/run-log");
    const { GET } = await import("@/app/api/benchmarks/history/route");

    const cases = makeCases(count);
    if (count === 12) cases[11].sourceGroupId = cases[0].sourceGroupId;
    const pack = createManagedBenchmarkPromptSet({
      label: `Pack of ${count}`, prompts: cases.map((item) => item.prompt), personalCases: cases,
    });
    const runs = 2;
    const plan = buildPlan({ promptSetId: pack.id }, runs);
    assert.ok(!("error" in plan));
    const tasks = expandPlanTasks(plan, 4096, 128);
    assert.deepEqual(plan.personalCaseSnapshot?.map((q) => q.itemId), plan.items.map((i) => i.id));
    assert.equal(new Set(tasks.map((t) => t.itemId)).size, count);

    const changed = cases.map((q) => ({ ...q, source: "New source" })).reverse();
    const revision = updateManagedBenchmarkPromptSet(pack.id, {
      label: pack.label, prompts: changed.map((q) => q.prompt), personalCases: changed,
    });
    assert.ok(revision && revision.id !== pack.id);
    const changedPlan = buildPlan({ promptSetId: revision.id }, runs);
    assert.ok(!("error" in changedPlan));
    assert.deepEqual(changedPlan.personalCaseSnapshot?.map((row) => row.caseId), changed.map((q) => q.caseId));
    assert.ok(changedPlan.items.every((item) => !plan.items.some((old) => old.id === item.id)));

    const runId = `saved-${count}`;
    const metrics = { p50: 10, p95: 10, p99: 10 };
    const payload = buildBenchmarkRunPayload({
      plan, runId, runs, contextWindow: 4096, profileModes: [],
      results: ["alpha", "beta"].map((targetId) => ({
        targetId, targetLabel: targetId, resolvedModel: targetId, contextWindow: 4096,
        runs: tasks.length, okRuns: tasks.length, avgLatencyMs: 10,
        avgFirstTokenLatencyMs: 1, avgTokenThroughputTps: 10, firstTokenLatencyPercentiles: metrics,
        totalLatencyPercentiles: metrics, tokenThroughputPercentiles: metrics,
        samples: [...tasks].reverse().map((task) => ({
          itemId: task.itemId, run: task.sampleRun, ok: !(count === 12 && task.sampleRun === 1),
          ...(count === 12 && task.sampleRun === 1 && { skipped: true, warning: "Skipped by runtime." }),
          passed: count === 12 ? (targetId === "alpha" && [4, 11, 13, 15, 17, 24].includes(task.sampleRun) ? false : null) : undefined, latencyMs: 10, firstTokenLatencyMs: 1,
          completionTokens: 1, totalTokens: 2, tokenThroughputTps: 10,
          ...(targetId === "beta" && { firstVisibleTokenLatencyMs: null }),
          outputText: `Saved ${targetId} ${task.itemId} ${task.sampleRun}`,
        })),
      })),
    });
    appendBenchmarkRunLog(payload);
    deleteManagedBenchmarkPromptSet(revision.id);
    deleteManagedBenchmarkPromptSet(pack.id);
    const list: BenchmarkHistoryResponse = await GET().json();
    const summary = list.benchmarkHistory.find((row) => row.runId === runId);
    assert.equal(summary?.personalQuestionCount, count);
    assert.equal(summary?.promptSetId, pack.id);
    for (const secret of [cases[0].source, cases[0].prompt, cases[0].sourceGroupId, "Saved alpha"]) {
      assert.ok(!JSON.stringify(list).includes(secret), secret);
    }

    for (let offset = 0; offset < count; offset += 5) {
      const response = GET(answerRequest(runId, offset));
      assert.equal(response.status, 200);
      const page: BenchmarkAnswerPage = await response.json();
      assert.equal(page.total, count);
      assert.equal(page.offset, offset);
      assert.deepEqual(page.questions.map((q) => q.source), cases.slice(offset, offset + 5).map((q) => q.source));
      for (const result of page.results) {
        assert.equal(result.samples.length, page.questions.length * runs);
        for (const [index, question] of page.questions.entries()) {
          assert.equal(question.caseId, cases[offset + index].caseId);
          assert.equal(question.sourceGroupId, cases[offset + index].sourceGroupId);
          if (count === 12 && offset + index === 11) {
            assert.deepEqual(question.sourceGroup, { number: 1, label: cases[0].source });
          }
          for (let repeat = 1; repeat <= runs; repeat++) {
            const sampleRun = (offset + index) * runs + repeat;
            const answer = result.samples.find((sample) => sample.itemId === question.itemId && sample.run === sampleRun);
            assert.equal(answer?.outputText, `Saved ${result.targetId} ${question.itemId} ${sampleRun}`);
            assert.equal(answer?.firstVisibleTokenLatencyMs, result.targetId === "beta" ? null : undefined);
          }
        }
      }
    }
    if (count === 12) {
      const failures = async (offset: number): Promise<BenchmarkAnswerPage> => {
        const url = new URL(answerRequest(runId, offset).url);
        url.searchParams.set("filter", "original-failures");
        return GET(new Request(url)).json();
      };
      const first = await failures(0);
      const last = await failures(5);
      assert.equal(first.originalFailureCount, 6);
      assert.deepEqual(first.questionNumbers, [2, 6, 7, 8, 9]);
      assert.deepEqual(last.questionNumbers, [12]);
      assert.equal(last.results[0].samples.find((sample) => sample.run === 24)?.passed, false);
      assert.ok(last.results[1].samples.some((sample) => sample.run === 24 && sample.passed === null));
    }
    assert.equal(GET(answerRequest(runId, -1)).status, 400);
    assert.equal(GET(answerRequest(runId, count)).status, 404);
  });
}

test("historical five-question records keep their recorded item ID and do not invent a source", async () => {
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { GET } = await import("@/app/api/benchmarks/history/route");
  const snapshot = makeCases(5).map((row, i) => ({
    itemId: `old-set:${i + 1}`, prompt: row.prompt, scenario: row.scenario,
  }));
  appendBenchmarkLog({
    kind: "benchmark", id: "legacy-five", ok: true, generatedAt: "2026-11-27T02:00:00Z",
    runs: 1, contextWindow: 4096, prompt: "Historical set", results: [], fiveQuestionSnapshot: snapshot,
  });
  const response = GET(answerRequest("legacy-five"));
  assert.equal(response.status, 200);
  const page: BenchmarkAnswerPage = await response.json();
  assert.deepEqual(page.questions, snapshot);
});


test("paged answers refresh after log replacement and support repeated IDs", async () => {
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { GET } = await import("@/app/api/benchmarks/history/route");
  const data = (id: string, generatedAt: string, prompt: string) => ({
    kind: "benchmark" as const, runId: "resumed", id, ok: true, generatedAt, runs: 1, contextWindow: 1024, prompt, results: [],
    personalCaseSnapshot: [{...makeCases(1)[0], itemId: "case-1", prompt}],
  });
  appendBenchmarkLog(data("first", "2026-01-01", "first answer"));
  const read = async () => (await GET(answerRequest("resumed")).json() as BenchmarkAnswerPage).questions[0].prompt;
  assert.equal(await read(), "first answer");
  assert.equal(await read(), "first answer");
  appendBenchmarkLog(data("second", "2026-01-02", "second answer"));
  assert.equal(await read(), "second answer");
});
