import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkResult, AgentBenchmarkSample, BenchmarkPersonalCase } from "@/lib/agent/types";
import type { UpgradeReportInput } from "@/features/benchmark/upgrade-report";

export function upgradeReportFixture(n = 3, chat = false, runs = 1): UpgradeReportInput {
  const cases = Array.from({ length: n }, (_, i) => ({
    caseId: "case-" + i,
    prompt: "题目" + i,
    scenario: chat ? "给熟人回消息" : "发票",
    stratum: i % 2 ? "边界" : "常规",
    sourceGroupId: "source-" + i,
    critical: true,
    holdout: true,
  }));
  const snapshot: Array<BenchmarkPersonalCase & { itemId: string }> = cases.map((c, i) => ({
    ...c,
    itemId: "item-" + i,
    source: "测试材料",
    ...(!chat && { jsonRule: { version: 1, fields: [{ key: "n", type: "number", equals: 42 }] } }),
  }));
  const group = (id: string): AgentBenchmarkResult => {
    const samples: AgentBenchmarkSample[] = snapshot.flatMap((c, i) =>
      Array.from({ length: runs }, (_, r) => ({
        itemId: c.itemId,
        run: i * runs + r + 1,
        ok: true,
        latencyMs: id === "old" ? 2500 : 500,
        firstTokenLatencyMs: null,
        outputBudgetTokens: 128,
        completionTokens: 10,
        totalTokens: 40,
        tokenThroughputTps: null,
        outputText: "回答" + id + i + r,
        outputTruncated: false,
        runtimeEvidence: {
          actualModel: id,
          effectiveContextWindow: 4096,
          effectiveThinkingMode: "standard" as const,
          inputTokens: 30,
          mlxPeakBytes: 1000,
        },
        passed: true,
        evaluation: {
          status: "scored" as const,
          evaluatorId: "example",
          evaluatorVersion: "1",
          configId: c.itemId,
          rationale: "fixture",
        },
      })),
    );
    const metrics = { p50: 5, p95: 5, p99: 5 };
    return {
      targetId: id,
      targetLabel: id,
      resolvedModel: id,
      contextWindow: 4096,
      runs: samples.length,
      okRuns: samples.length,
      avgFirstTokenLatencyMs: 0,
      avgLatencyMs: 0,
      avgTokenThroughputTps: 0,
      firstTokenLatencyPercentiles: metrics,
      totalLatencyPercentiles: metrics,
      tokenThroughputPercentiles: metrics,
      modelIdentity: {
        variantKey: "key-" + id,
        provider: "fixture",
        requestedModel: id,
        requestedThinkingMode: "standard",
        requestedContextWindow: 4096,
        actualModel: id,
        actualArtifactRevision: null,
        actualQuantization: null,
        effectiveContextWindow: 4096,
        effectiveThinkingMode: "standard",
      },
      samples,
    };
  };
  return {
    baselineId: "old",
    candidateId: "new",
    baselineVariantKey: "key-old",
    candidateVariantKey: "key-new",
    cases,
    runs,
    log: {
      kind: "benchmark",
      id: "log",
      prompt: "test",
      runs,
      contextWindow: 4096,
      ok: true,
      generatedAt: "2026-12-02",
      personalCaseSnapshot: snapshot,
      results: [group("old"), group("new")],
    },
  };
}

// Frozen decisions require actual grader receipts. Keep the lightweight legacy
// fixture available for tests of missing evidence and non-JSON answers.
export function scoreFrozenFixture(input: UpgradeReportInput, answer?: string) {
  for (const group of input.log.results) for (const sample of group.samples) {
    const task = input.log.personalCaseSnapshot?.find(row => row.itemId === sample.itemId);
    if (!sample.ok || !task?.jsonRule) continue;
    sample.outputText = answer ?? JSON.stringify({ n: sample.passed ? 42 : 41 });
    Object.assign(sample, evaluatePersonalJson(sample.outputText, task.jsonRule, task.itemId));
  }
}
