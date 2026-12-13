import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { BenchmarkHistoryListPage, BenchmarkHistoryResponse } from "@/features/benchmark/contracts";

test("Benchmark Studio reads recent runs and pinned evidence without dashboard telemetry or raw samples", async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "benchmark-studio-history-"));
  process.env.LOCAL_AGENT_DATA_DIR = directory;
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { GET } = await import("@/app/api/benchmarks/history/route");
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { upsertBenchmarkReleaseEvidence } = await import("@/lib/agent/benchmark-release-evidence-store");
  assert.deepEqual((await GET().json()).benchmarkHistory, []);

  const percentiles = { p50: 0, p95: 0, p99: 0 };
  const log: StoredBenchmarkLog = {
    kind: "benchmark", id: "legacy", ok: true, generatedAt: "2026-09-01T00:00:00Z",
    prompt: "Test", runs: 1, contextWindow: 4096,
    results: [{
      targetId: "model", targetLabel: "Model", resolvedModel: "model", runs: 1,
      contextWindow: 4096, okRuns: 1, avgFirstTokenLatencyMs: 0, avgLatencyMs: 0,
      avgTokenThroughputTps: 0, firstTokenLatencyPercentiles: percentiles,
      totalLatencyPercentiles: percentiles, tokenThroughputPercentiles: percentiles,
      samples: [{ run: 1, ok: true, latencyMs: 1100, firstTokenLatencyMs: 100,
        completionTokens: 5, totalTokens: 11, tokenThroughputTps: null, outputText: "raw prediction" }],
    }],
  };
  appendBenchmarkLog(log);
  appendBenchmarkLog({ ...log, id: "current", runId: "pinned", generatedAt: "2026-11-01T00:00:00Z" });
  upsertBenchmarkReleaseEvidence({ runId: "pinned", title: "Reviewed run" });
  upsertBenchmarkReleaseEvidence({ runId: "unavailable" });

  const data: BenchmarkHistoryResponse = await GET().json();
  assert.deepEqual(data.benchmarkHistory.map((run) => run.id), ["current", "legacy"]);
  assert.equal(data.benchmarkHistory[0].results[0].avgTokenThroughputTps, 5);
  assert.equal(data.benchmarkReleaseEvidenceSummary?.totals.matchedRunCount, 1);
  assert.equal(data.benchmarkReleaseEvidenceSummary?.totals.missingRunCount, 1);
  assert.deepEqual(Object.keys(data).sort(), ["benchmarkHistory", "benchmarkReleaseEvidenceSummary", "generatedAt"]);
  assert.equal("samples" in data.benchmarkHistory[0].results[0], false);

  const { GET: exportRun } = await import("@/app/api/benchmarks/export/route");
  appendBenchmarkLog({ ...log, id: "newest", generatedAt: "2026-11-02T00:00:00Z" });
  for (const [key, expectedId] of [["legacy", "legacy"], ["pinned", "current"]]) {
    const url = new URL("http://localhost/api/benchmarks/export");
    url.search = new URLSearchParams({ format: "json", runId: key, limit: "1" }).toString();
    const response = await exportRun(new Request(url));
    assert.equal(response.status, 200);
    const { entries } = await response.json();
    assert.deepEqual(entries.map((entry: StoredBenchmarkLog) => entry.id), [expectedId]);
  }

  // Equal timestamps and resumed runs cannot be distinguished by date or runId.
  const ids = Array.from({ length: 42 }, (_, i) => "entry-" + i);
  for (const id of ids) appendBenchmarkLog({ ...log, generatedAt: "2026-11-03T00:00:00Z", id, runId: "resumed" });
  const first: BenchmarkHistoryResponse = await GET().json();
  assert.equal(first.benchmarkHistory.length, 20);
  assert.equal(first.nextCursor, ids[22]);
  const earlier = (cursor: string) => GET(new Request("http://localhost/api/benchmarks/history?beforeId=" + encodeURIComponent(cursor)));
  appendBenchmarkLog({ ...log, generatedAt: "2026-11-03T00:00:00Z", id: "inserted-after-first" });
  const second: BenchmarkHistoryListPage = await earlier(first.nextCursor!).json();
  assert.deepEqual(Object.keys(second).sort(), ["benchmarkHistory", "nextCursor"]);
  assert.equal(second.benchmarkHistory.length, 20);
  assert.equal(second.nextCursor, ids[2]);
  assert.equal("samples" in second.benchmarkHistory[0].results[0], false);
  const last: BenchmarkHistoryListPage = await earlier(second.nextCursor!).json();
  assert.equal(last.nextCursor, undefined);
  assert.deepEqual([first, second, last].flatMap((page) => page.benchmarkHistory.map((run) => run.id)),
    [...ids].reverse().concat("newest", "current", "legacy"));
  assert.deepEqual(await earlier(first.nextCursor!).json(), second);
  assert.equal(earlier("").status, 400);
  assert.equal(earlier("missing").status, 404);

  // Archived runs stay browsable beyond the release report's 1,000-log window.
  for (let i = 0; i < 1000; i++)
    appendBenchmarkLog({ ...log, id: "empty-" + i, generatedAt: "2026-11-04T00:00:00Z", results: [] });
  const archived: BenchmarkHistoryResponse = await GET().json();
  assert.equal(archived.benchmarkHistory[0].id, "inserted-after-first");
  assert.equal(archived.benchmarkReleaseEvidenceSummary?.totals.matchedRunCount, 0);
  assert.equal(archived.benchmarkReleaseEvidenceSummary?.totals.missingRunCount, 2);
});

test("rule passes count judged answers independently of execution, unknowns and disabled rules", async () => {
  const { countBenchmarkRuleVerdicts } = await import("@/features/benchmark/history-metrics");
  const unavailable = { evaluatorId: "test", evaluatorVersion: "1", configId: "frozen", status: "unavailable" as const, rationale: "No full output" };
  assert.deepEqual(countBenchmarkRuleVerdicts(Array.from({ length: 3 }, () => ({ ok: true, passed: false }))), { passed: 0, judged: 3 });
  assert.deepEqual(countBenchmarkRuleVerdicts([{ ok: true, passed: null }, { ok: false }]), { passed: 0, judged: 0 });
  assert.equal(countBenchmarkRuleVerdicts([]), undefined);
  assert.deepEqual(countBenchmarkRuleVerdicts([{ ok: true, passed: true }, { ok: true, passed: false, evaluation: unavailable }]),
    { passed: 1, judged: 1 });
});

test("unknown history timings stay missing while a measured zero remains visible", async () => {
  const { benchmarkHistoryAverages } = await import("@/features/benchmark/history-metrics");
  const sample = {run: 1, ok: true, latencyMs: 20, firstTokenLatencyMs: null, completionTokens: 0,
    totalTokens: 1, tokenThroughputTps: null, outputPreview: ""};
  assert.deepEqual(benchmarkHistoryAverages([sample]), {avgLatencyMs: 20, avgFirstTokenLatencyMs: null, avgTokenThroughputTps: null});
  assert.equal(benchmarkHistoryAverages([{...sample, firstTokenLatencyMs: 0}]).avgFirstTokenLatencyMs, 0);
});
