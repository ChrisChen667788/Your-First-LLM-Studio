import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from "fs";
import type {
  AgentBenchmarkBaseline,
  AgentCacheMode,
  AgentBenchmarkResponse,
  AgentConnectionCheckResponse,
  AgentContextCompactionReceipt,
  AgentReplayBinding,
  AgentExecution,
  AgentGroundedVerificationVerdict,
  AgentThinkingMode,
  AgentProviderProfile,
  AgentUsage
} from "@/lib/agent/types";
import { indexAppendedLog, logRevision, withLogIndex, type LogIndex } from "./benchmark-log-index";
import { getLocalAgentDataDir, getLocalAgentDataPath } from "@/lib/agent/data-dir";

export type UsageSummary = AgentUsage;

export type StoredChatLog = {
  kind: "chat";
  id: string;
  targetId: string;
  targetLabel: string;
  providerLabel: string;
  execution: AgentExecution;
  resolvedModel: string;
  resolvedBaseUrl: string;
  contextWindow?: number;
  providerProfile?: AgentProviderProfile;
  thinkingMode?: AgentThinkingMode;
  retrievalEnabled?: boolean;
  retrievalHitCount?: number;
  retrievalLowConfidence?: boolean;
  groundedVerdict?: AgentGroundedVerificationVerdict;
  groundedFallbackApplied?: boolean;
  groundedCitationCount?: number;
  groundedUnsupportedCitationCount?: number;
  cacheHit?: boolean;
  cacheMode?: AgentCacheMode;
  contextCompaction?: AgentContextCompactionReceipt;
  replayBinding?: AgentReplayBinding;
  plannerStepCount?: number;
  memorySummaryLength?: number;
  startedAt: string;
  completedAt: string;
  latencyMs: number;
  firstTokenLatencyMs?: number;
  tokenThroughputTps?: number;
  ok: boolean;
  inputPreview: string;
  outputPreview: string;
  toolRunsCount: number;
  warning?: string;
  usage: UsageSummary;
  cachedResponseUsage?: UsageSummary;
  usageSource?: "provider-response" | "local-response-cache" | "unknown";
};

export type StoredConnectionCheckLog = AgentConnectionCheckResponse & {
  kind: "connection-check";
  id: string;
};

export type StoredTelemetrySnapshot = {
  kind: "telemetry";
  id: string;
  timestamp: string;
  targetId: string;
  resolvedModel?: string;
  activeRequests: number;
  activeForTarget: number;
  queueDepth?: number;
  runtimeBusy?: boolean;
  totalRequests?: number;
  totalTokens?: number;
  memoryTotalBytes?: number;
  memoryUsedBytes?: number;
  memoryFreeBytes?: number;
  compressedBytes?: number;
  diskTotalBytes?: number;
  diskUsedBytes?: number;
  diskAvailableBytes?: number;
  batteryPercent?: number | null;
  onAcPower?: boolean | null;
  charging?: boolean | null;
  gpuProxyPct?: number | null;
  energyProxyPct?: number | null;
};

export type StoredBenchmarkLog = AgentBenchmarkResponse & {
  kind: "benchmark";
  id: string;
};

export type StoredBenchmarkBaseline = AgentBenchmarkBaseline;

const DATA_DIR = getLocalAgentDataDir();
const CHAT_LOG_FILE = getLocalAgentDataPath("chat-history.jsonl");
const CHECK_LOG_FILE = getLocalAgentDataPath("connection-checks.jsonl");
const TELEMETRY_LOG_FILE = getLocalAgentDataPath("telemetry.jsonl");
const BENCHMARK_LOG_FILE = getLocalAgentDataPath("benchmark-history.jsonl");
const BENCHMARK_BASELINE_FILE = getLocalAgentDataPath("benchmark-baselines.jsonl");
const BENCHMARK_PROMPT_SET_FILE = getLocalAgentDataPath("benchmark-prompt-sets.json");
const KNOWLEDGE_DOCUMENT_FILE = getLocalAgentDataPath("knowledge-base-documents.json");
const KNOWLEDGE_CHUNK_FILE = getLocalAgentDataPath("knowledge-base-chunks.json");
const KNOWLEDGE_VECTOR_INDEX_FILE = getLocalAgentDataPath("knowledge-base-vectors.json");

function ensureDataDir() {
  mkdirSync(DATA_DIR, { recursive: true });
}

function appendJsonl(filePath: string, value: Record<string, unknown>) {
  ensureDataDir();
  appendFileSync(filePath, `${JSON.stringify(value)}\n`, "utf8");
}

function readJsonl<T>(filePath: string): T[] {
  if (!existsSync(filePath)) return [];
  const source = readFileSync(filePath, "utf8");
  return source
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as T];
      } catch {
        return [];
      }
    });
}

function readJsonlTail<T>(filePath: string, maxBytes = 8 * 1024 * 1024): T[] {
  if (!existsSync(filePath)) return [];
  const size = statSync(filePath).size;
  if (size <= maxBytes) return readJsonl<T>(filePath);

  const start = Math.max(0, size - maxBytes);
  const length = size - start;
  const buffer = Buffer.allocUnsafe(length);
  const fd = openSync(filePath, "r");
  try {
    readSync(fd, buffer, 0, length, start);
  } finally {
    closeSync(fd);
  }
  const source = buffer.toString("utf8");
  const completeSource = start > 0 ? source.slice(source.indexOf("\n") + 1) : source;
  return completeSource
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as T];
      } catch {
        return [];
      }
    });
}

function rewriteJsonl(filePath: string, values: Record<string, unknown>[]) {
  ensureDataDir();
  const source = values.map((value) => JSON.stringify(value)).join("\n");
  writeFileSync(filePath, source ? `${source}\n` : "", "utf8");
}

function filterSince<T extends { checkedAt?: string; completedAt?: string; timestamp?: string; generatedAt?: string }>(
  rows: T[],
  sinceIso?: string
) {
  if (!sinceIso) return rows;
  const sinceTime = new Date(sinceIso).getTime();
  return rows.filter((row) => {
    const value = row.checkedAt || row.completedAt || row.timestamp || row.generatedAt;
    if (!value) return false;
    const time = new Date(value).getTime();
    return Number.isFinite(time) && time >= sinceTime;
  });
}

export function getObservabilityPaths() {
  ensureDataDir();
  return {
    dataDir: DATA_DIR,
    chatLogFile: CHAT_LOG_FILE,
    connectionCheckFile: CHECK_LOG_FILE,
    telemetryFile: TELEMETRY_LOG_FILE,
    benchmarkFile: BENCHMARK_LOG_FILE,
    benchmarkBaselineFile: BENCHMARK_BASELINE_FILE,
    benchmarkPromptSetFile: BENCHMARK_PROMPT_SET_FILE,
    knowledgeDocumentFile: KNOWLEDGE_DOCUMENT_FILE,
    knowledgeChunkFile: KNOWLEDGE_CHUNK_FILE,
    knowledgeVectorIndexFile: KNOWLEDGE_VECTOR_INDEX_FILE
  };
}

function attributeChatUsage(value: StoredChatLog): StoredChatLog {
  if (value.cacheHit || value.usageSource === "local-response-cache") {
    return {
      ...value,
      usageSource: "local-response-cache",
      cachedResponseUsage: value.cachedResponseUsage || value.usage,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }
  return {
    ...value,
    usageSource: value.usage.nativeUsage?.length ? "provider-response" : "unknown",
  };
}

export function appendChatLog(value: StoredChatLog) {
  appendJsonl(CHAT_LOG_FILE, attributeChatUsage(value));
}

export function readChatLogs(options?: {
  sinceIso?: string;
  targetId?: string;
  providerLabel?: string;
  resolvedModel?: string;
  contextWindow?: number;
  providerProfile?: AgentProviderProfile;
  thinkingMode?: AgentThinkingMode;
  limit?: number;
}) {
  const rows = readJsonl<StoredChatLog>(CHAT_LOG_FILE).map(attributeChatUsage);
  const filtered = filterSince(rows, options?.sinceIso).filter((row) => {
    if (options?.targetId && row.targetId !== options.targetId) return false;
    if (options?.providerLabel && row.providerLabel !== options.providerLabel) return false;
    if (options?.resolvedModel && row.resolvedModel !== options.resolvedModel) return false;
    if (typeof options?.contextWindow === "number" && row.contextWindow !== options.contextWindow) return false;
    if (options?.providerProfile && row.providerProfile !== options.providerProfile) return false;
    if (options?.thinkingMode && row.thinkingMode !== options.thinkingMode) return false;
    return true;
  });
  const sorted = filtered.sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  if (options?.limit && options.limit > 0) {
    return sorted.slice(-options.limit);
  }
  return sorted;
}

export function appendConnectionCheckLog(value: StoredConnectionCheckLog) {
  appendJsonl(CHECK_LOG_FILE, value);
}

export function readConnectionCheckLogs(options?: {
  sinceIso?: string;
  targetId?: string;
  limit?: number;
}) {
  const rows = readJsonl<StoredConnectionCheckLog>(CHECK_LOG_FILE);
  const filtered = filterSince(rows, options?.sinceIso).filter((row) =>
    options?.targetId ? row.targetId === options.targetId : true
  );
  const sorted = filtered.sort((a, b) => a.checkedAt.localeCompare(b.checkedAt));
  if (options?.limit && options.limit > 0) {
    return sorted.slice(-options.limit);
  }
  return sorted;
}

export function appendTelemetrySnapshot(value: StoredTelemetrySnapshot) {
  appendJsonl(TELEMETRY_LOG_FILE, value);
}

export function readTelemetrySnapshots(options?: {
  sinceIso?: string;
  targetId?: string;
  limit?: number;
}) {
  const rows = readJsonlTail<StoredTelemetrySnapshot>(TELEMETRY_LOG_FILE);
  const filtered = filterSince(rows, options?.sinceIso).filter((row) =>
    options?.targetId ? row.targetId === options.targetId : true
  );
  const sorted = filtered.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  if (options?.limit && options.limit > 0) {
    return sorted.slice(-options.limit);
  }
  return sorted;
}

export function appendBenchmarkLog(value: StoredBenchmarkLog) {
  ensureDataDir();
  const raw = Buffer.from(JSON.stringify(value) + "\n");
  const before = statSync(BENCHMARK_LOG_FILE, { bigint: true, throwIfNoEntry: false });
  // A restored JSONL export may lack its trailing newline. Keep its final
  // entry readable, and isolate a torn line rather than joining a new answer to it.
  let separator = false;
  if (before?.size) {
    const fd = openSync(BENCHMARK_LOG_FILE, "r");
    try {
      const end = Buffer.alloc(1);
      separator = readSync(fd,end,0,1,Number(before.size)-1) !== 1 || end[0] !== 10;
    } finally { closeSync(fd); }
  }
  appendFileSync(BENCHMARK_LOG_FILE, separator ? Buffer.concat([Buffer.from("\n"), raw]) : raw);
  try {
    indexAppendedLog(before, statSync(BENCHMARK_LOG_FILE, { bigint: true }), value, raw.subarray(0, -1));
  } catch { /* A committed log remains usable even if refreshing the optional cache failed. */ }
}

export function withBenchmarkLogIndex<T>(fn: (index: LogIndex) => T) {
  return withLogIndex(BENCHMARK_LOG_FILE, fn);
}

export function readBenchmarkLogs(options?: { sinceIso?: string; limit?: number; runId?: string }) {
  const rows = readJsonl<StoredBenchmarkLog>(BENCHMARK_LOG_FILE);
  const { runId } = options || {};
  const matches = runId ? rows.filter((row) => row.runId === runId || row.id === runId) : rows;
  const filtered = filterSince(matches, options?.sinceIso);
  const sorted = filtered.sort((a, b) => a.generatedAt.localeCompare(b.generatedAt));
  if (options?.limit && options.limit > 0) {
    return sorted.slice(-options.limit);
  }
  return sorted;
}

// Detail views page and rescore the same immutable run repeatedly. Keep at most
// one selected record, and re-read after an append, replacement or deletion.
let lastAnswerLog: { runId: string; revision: string; log: StoredBenchmarkLog } | undefined;

export function readBenchmarkAnswerLog(runId: string): StoredBenchmarkLog | undefined {
  const stat = statSync(BENCHMARK_LOG_FILE, { bigint: true, throwIfNoEntry: false });
  if (!stat) {
    lastAnswerLog = undefined;
    return undefined;
  }
  const revision = logRevision(stat);
  if (lastAnswerLog?.runId === runId && lastAnswerLog.revision === revision) return lastAnswerLog.log;
  const log = withBenchmarkLogIndex(({ rows, read }) => {
    for (let i = rows.length - 1; i >= 0; i--)
      if (rows[i].id === runId || rows[i].runId === runId) return read(rows[i]);
  });
  lastAnswerLog = log?.personalCaseSnapshot || log?.fiveQuestionSnapshot ? { runId, revision, log } : undefined;
  return log;
}

export function appendBenchmarkBaseline(value: StoredBenchmarkBaseline) {
  appendJsonl(BENCHMARK_BASELINE_FILE, value);
}

export function readBenchmarkBaselines(options?: { sinceIso?: string; limit?: number }) {
  const rows = readJsonl<StoredBenchmarkBaseline>(BENCHMARK_BASELINE_FILE);
  const filtered = filterSince(rows, options?.sinceIso).filter((row) => row.kind === "benchmark-baseline");
  const sorted = filtered.sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  if (options?.limit && options.limit > 0) {
    return sorted.slice(-options.limit);
  }
  return sorted;
}

export function updateBenchmarkBaseline(
  id: string,
  updater: (value: StoredBenchmarkBaseline) => StoredBenchmarkBaseline
) {
  const rows = readJsonl<StoredBenchmarkBaseline>(BENCHMARK_BASELINE_FILE);
  let updated: StoredBenchmarkBaseline | null = null;
  const nextRows = rows.map((row) => {
    if (row.kind === "benchmark-baseline" && row.id === id) {
      updated = updater(row);
      return updated;
    }
    return row;
  });
  if (!updated) return null;
  rewriteJsonl(BENCHMARK_BASELINE_FILE, nextRows as unknown as Record<string, unknown>[]);
  return updated;
}

export function deleteBenchmarkBaseline(id: string) {
  const rows = readJsonl<StoredBenchmarkBaseline>(BENCHMARK_BASELINE_FILE);
  const nextRows = rows.filter((row) => !(row.kind === "benchmark-baseline" && row.id === id));
  if (nextRows.length === rows.length) return false;
  rewriteJsonl(BENCHMARK_BASELINE_FILE, nextRows as unknown as Record<string, unknown>[]);
  return true;
}

export function replaceBenchmarkBaselines(rows: StoredBenchmarkBaseline[]) {
  rewriteJsonl(BENCHMARK_BASELINE_FILE, rows as unknown as Record<string, unknown>[]);
}

export function serializeConnectionChecksAsMarkdown(logs: StoredConnectionCheckLog[]) {
  const lines: string[] = [
    "# Agent Connection Check History",
    "",
    `Generated at: ${new Date().toISOString()}`,
    ""
  ];

  for (const log of logs) {
    lines.push(`## ${log.targetLabel} · ${log.checkedAt}`);
    lines.push("");
    lines.push(`- Status: ${log.ok ? "PASS" : "ATTENTION"}`);
    lines.push(`- Provider: ${log.providerLabel}`);
    lines.push(`- Model: ${log.resolvedModel}`);
    lines.push(`- Endpoint: ${log.resolvedBaseUrl}`);
    if (log.docsUrl) {
      lines.push(`- Docs: ${log.docsUrl}`);
    }
    lines.push("");
    lines.push("| Stage | Status | Latency (ms) | HTTP | Summary |");
    lines.push("| --- | --- | ---: | ---: | --- |");
    for (const stage of log.stages) {
      lines.push(
        `| ${stage.id} | ${stage.ok ? "ok" : "failed"} | ${stage.latencyMs} | ${stage.httpStatus ?? ""} | ${stage.summary.replace(/\|/g, "\\|")} |`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function serializeBenchmarksAsMarkdown(
  logs: StoredBenchmarkLog[],
  options?: {
    generatedAt?: string;
    schemaVersion?: string;
    filters?: Record<string, unknown>;
  }
) {
  const lines: string[] = [
    "# Agent Benchmark History",
    "",
    `Generated at: ${options?.generatedAt || new Date().toISOString()}`,
    ""
  ];

  if (options?.schemaVersion) {
    lines.push(`- Export schema: ${options.schemaVersion}`);
  }
  if (options?.filters) {
    lines.push("- Filters:");
    for (const [key, value] of Object.entries(options.filters)) {
      if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) continue;
      lines.push(`  - ${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`);
    }
    lines.push("");
  }

  for (const log of logs) {
    lines.push(`## Benchmark · ${log.generatedAt}`);
    lines.push("");
    lines.push(`- Mode: ${log.benchmarkMode || "prompt"}`);
    lines.push(`- Prompt: ${log.prompt}`);
    if (log.promptSetLabel) {
      lines.push(`- Prompt set: ${log.promptSetLabel} (${log.promptSetId || "custom"})`);
      lines.push(`- Prompt count: ${log.promptSetPromptCount || 0}`);
    }
    if (log.datasetLabel) {
      lines.push(`- Dataset: ${log.datasetLabel} (${log.datasetId || "dataset"})`);
      lines.push(`- Dataset source: ${log.datasetSourceLabel || "--"}`);
      lines.push(`- Dataset URL: ${log.datasetSourceUrl || "--"}`);
      lines.push(`- Dataset sample count: ${log.datasetSampleCount || 0}`);
    }
    if (log.suiteLabel) {
      lines.push(`- Suite: ${log.suiteLabel} (${log.suiteId || "suite"})`);
      lines.push(`- Suite workloads: ${log.suiteWorkloadCount || 0}`);
      if (log.profileBatchScope) {
        lines.push(`- Batch scope: ${log.profileBatchScope}`);
      }
    }
    if (Array.isArray(log.workloads) && log.workloads.length) {
      lines.push("- Workload breakdown:");
      for (const workload of log.workloads) {
        const base = `  - [${workload.kind}] ${workload.label} · n=${workload.sampleCount}`;
        if (workload.kind === "dataset") {
          lines.push(`${base}${workload.sourceLabel ? ` · ${workload.sourceLabel}` : ""}`);
        } else {
          lines.push(base);
        }
      }
    }
    lines.push(`- Context window: ${log.contextWindow}`);
    lines.push(`- Runs: ${log.runs}`);
    if (log.providerProfile) {
      lines.push(`- Provider profile: ${log.providerProfile}`);
    }
    if (log.thinkingMode) {
      lines.push(`- Thinking mode: ${log.thinkingMode}`);
    }
    lines.push("");
    lines.push(
      "| Target | Provider | Profile | Thinking | Model | Success | Avg first token (ms) | Avg total latency (ms) | Avg throughput (tps) | Avg score | Pass rate | P50 / P95 / P99 first token | P50 / P95 / P99 total latency | P50 / P95 / P99 throughput |"
    );
    lines.push("| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |");
    for (const result of log.results) {
      lines.push(
        `| ${result.targetLabel} | ${(result.providerLabel || "--").replace(/\|/g, "\\|")} | ${(result.providerProfile || log.providerProfile || "--").replace(/\|/g, "\\|")} | ${(result.thinkingMode || log.thinkingMode || "--").replace(/\|/g, "\\|")} | ${result.resolvedModel.replace(/\|/g, "\\|")} | ${result.okRuns}/${result.runs} | ${result.avgFirstTokenLatencyMs.toFixed(2)} | ${result.avgLatencyMs.toFixed(2)} | ${result.avgTokenThroughputTps.toFixed(2)} | ${typeof result.avgScore === "number" ? result.avgScore.toFixed(2) : "--"} | ${typeof result.passRate === "number" ? `${result.passRate.toFixed(2)}%` : "--"} | ${result.firstTokenLatencyPercentiles.p50.toFixed(2)} / ${result.firstTokenLatencyPercentiles.p95.toFixed(2)} / ${result.firstTokenLatencyPercentiles.p99.toFixed(2)} | ${result.totalLatencyPercentiles.p50.toFixed(2)} / ${result.totalLatencyPercentiles.p95.toFixed(2)} / ${result.totalLatencyPercentiles.p99.toFixed(2)} | ${result.tokenThroughputPercentiles.p50.toFixed(2)} / ${result.tokenThroughputPercentiles.p95.toFixed(2)} / ${result.tokenThroughputPercentiles.p99.toFixed(2)} |`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}
