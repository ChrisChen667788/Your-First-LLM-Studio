import { NextResponse } from "next/server";
import {
  readBenchmarkLogs,
  serializeBenchmarksAsMarkdown
} from "@/lib/agent/log-store";
import { percentile } from "@/lib/agent/metrics";
import { serializeBenchmarkIssueSummary } from "@/features/benchmark/issue-summary-export";

const MAX_BENCHMARK_EXPORT_BYTES = 4 * 1024 * 1024;

function exportResponse(content: string, headers: HeadersInit) {
  if (new TextEncoder().encode(content).byteLength > MAX_BENCHMARK_EXPORT_BYTES) {
    return NextResponse.json({ ok: false, error: "Benchmark export exceeds the 4 MiB output limit. Narrow the filters or export a smaller window." }, { status: 413 });
  }
  return new NextResponse(content, { headers });
}

function average(values: Array<number | null | undefined>) {
  const filtered = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (!filtered.length) return 0;
  return Number((filtered.reduce((sum, value) => sum + value, 0) / filtered.length).toFixed(2));
}

function buildPercentiles(values: Array<number | null | undefined>) {
  return {
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99)
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const generatedAt = new Date().toISOString();
  const format = (searchParams.get("format") || "markdown").toLowerCase();
  const benchmarkMode = (searchParams.get("benchmarkMode") || "all").toLowerCase();
  const sampleStatus = (searchParams.get("sampleStatus") || "all").toLowerCase();
  const historyStatus = (searchParams.get("historyStatus") || "all").toLowerCase();
  const providerProfile = (searchParams.get("providerProfile") || "all").toLowerCase();
  const thinkingMode = (searchParams.get("thinkingMode") || "all").toLowerCase();
  const promptSetId = (searchParams.get("promptSetId") || "").trim();
  const datasetId = (searchParams.get("datasetId") || "").trim();
  const suiteId = (searchParams.get("suiteId") || "").trim();
  const profileBatchScope = (searchParams.get("profileBatchScope") || "").trim();
  const prompt = (searchParams.get("prompt") || "").trim();
  const runId = (searchParams.get("runId") || "").trim();
  const targetIds = (searchParams.get("targetIds") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const contextWindowRaw = searchParams.get("contextWindow");
  const contextWindowValue = contextWindowRaw ? Number(contextWindowRaw) : Number.NaN;
  const contextWindow = Number.isFinite(contextWindowValue) ? contextWindowValue : undefined;
  const windowMinutesRaw = searchParams.get("windowMinutes");
  const windowMinutesValue = windowMinutesRaw ? Number(windowMinutesRaw) : Number.NaN;
  const sinceIso = Number.isFinite(windowMinutesValue)
    ? new Date(Date.now() - Math.min(Math.max(windowMinutesValue, 5), 24 * 60) * 60 * 1000).toISOString()
    : undefined;
  const limitValue = Number(searchParams.get("limit") || "200");
  const limit = Number.isFinite(limitValue) ? Math.min(Math.max(limitValue, 1), 1000) : 200;

  const logs = readBenchmarkLogs({ sinceIso, limit, runId })
    .filter((entry) => {
      if (benchmarkMode !== "all" && (entry.benchmarkMode || "prompt") !== benchmarkMode) return false;
      if (profileBatchScope && (entry.profileBatchScope || "") !== profileBatchScope) return false;
      if (suiteId) return entry.suiteId === suiteId;
      if (datasetId) return entry.datasetId === datasetId;
      if (promptSetId) return entry.promptSetId === promptSetId;
      if (prompt) return !entry.promptSetId && entry.prompt === prompt;
      return true;
    })
    .map((entry) => ({
      ...entry,
      results: entry.results
        .filter((result) => (targetIds.length ? targetIds.includes(result.targetId) : true))
        .filter((result) =>
          providerProfile === "all"
            ? true
            : (result.providerProfile || entry.providerProfile || "default") === providerProfile
        )
        .filter((result) =>
          thinkingMode === "all"
            ? true
            : (result.thinkingMode || entry.thinkingMode || "standard") === thinkingMode
        )
        .map((result) => {
          const filteredSamples = result.samples.filter((sample) => {
            if (sampleStatus === "success") return sample.ok;
            if (sampleStatus === "failed") return !sample.ok;
            return true;
          });
          const scoredSamples = filteredSamples.filter(
            (sample) => typeof sample.score === "number" && Number.isFinite(sample.score),
          );
          return {
            ...result,
            runs: filteredSamples.length,
            okRuns: filteredSamples.filter((sample) => sample.ok).length,
            firstTokenLatencyPercentiles: buildPercentiles(filteredSamples.map((sample) => sample.firstTokenLatencyMs)),
            totalLatencyPercentiles: buildPercentiles(filteredSamples.map((sample) => sample.latencyMs)),
            tokenThroughputPercentiles: buildPercentiles(filteredSamples.map((sample) => sample.tokenThroughputTps)),
            avgFirstTokenLatencyMs: average(filteredSamples.map((sample) => sample.firstTokenLatencyMs)),
            avgLatencyMs: average(filteredSamples.map((sample) => sample.latencyMs)),
            avgTokenThroughputTps: average(filteredSamples.map((sample) => sample.tokenThroughputTps)),
            avgScore: scoredSamples.length ? average(scoredSamples.map((sample) => sample.score)) : null,
            passRate: filteredSamples.filter((sample) => typeof sample.passed === "boolean").length
              ? Number((
                  (filteredSamples.filter((sample) => sample.passed).length /
                    filteredSamples.filter((sample) => typeof sample.passed === "boolean").length) *
                  100
                ).toFixed(2))
              : null,
            scoredSamples: scoredSamples.length,
            samples: filteredSamples
          };
        })
        .filter((result) => result.samples.length > 0)
    }))
    .filter((entry) => (typeof contextWindow === "number" ? entry.contextWindow === contextWindow : true))
    .filter((entry) => {
      if (historyStatus === "success") {
        return entry.results.every((result) => result.runs > 0 && result.okRuns === result.runs);
      }
      if (historyStatus === "failed") {
        return entry.results.some((result) => result.okRuns < result.runs);
      }
      return true;
    })
    .filter((entry) => entry.results.length > 0);

  if (format === "json") {
    const content = JSON.stringify(
        {
          kind: "benchmark-history-export",
          schemaVersion: "0.2.1",
          generatedAt,
          filters: {
            benchmarkMode,
            sampleStatus,
            historyStatus,
            providerProfile,
            thinkingMode,
            promptSetId,
            datasetId,
            suiteId,
            profileBatchScope,
            prompt,
            runId,
            targetIds,
            contextWindow,
            windowMinutes: Number.isFinite(windowMinutesValue) ? windowMinutesValue : null,
            limit
          },
          entries: logs
        },
        null,
        2
      );
    return exportResponse(content, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="benchmark-history${targetIds.length ? `-${targetIds.join("-")}` : ""}.json"`
    });
  }

  if (format === "issue-summary") {
    const markdown = serializeBenchmarkIssueSummary(logs, { generatedAt, maxRuns: runId ? 1 : 3 });
    return exportResponse(markdown, {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="benchmark-issue-summary${runId ? `-${runId}` : ""}.md"`,
    });
  }

  const markdown = serializeBenchmarksAsMarkdown(logs, {
    generatedAt,
    schemaVersion: "0.2.1",
    filters: {
      benchmarkMode,
      sampleStatus,
      historyStatus,
      providerProfile,
      thinkingMode,
      promptSetId,
      datasetId,
      suiteId,
      profileBatchScope,
      prompt,
      targetIds,
      contextWindow,
      limit
    }
  });
  return exportResponse(markdown, {
    "Content-Type": "text/markdown; charset=utf-8",
    "Content-Disposition": `attachment; filename="benchmark-history${targetIds.length ? `-${targetIds.join("-")}` : ""}.md"`
  });
}
