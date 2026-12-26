import { isRecordedCompareOriginal } from "@/features/compare/regression-receipt";
import { readBenchmarkAnswerLog } from "@/lib/agent/log-store";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { createHash } from "node:crypto";
import { readUpgrade, upgradeId } from "./upgrade-store";
import { buildUpgradePairs } from "./upgrade-report";
import { reportInput } from "./upgrade-session";
import { storeRegression } from "./upgrade-regression-store";
import { BENCHMARK_OUTPUT_LIMIT, normalizePersonalJsonRule } from "@/lib/agent/benchmark-personal-json";
import { isClippedAnswer } from "./answer-completeness";

function bounded(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Error("缺少原答或输入过长。");
  return value;
}
function complete(
  sample: AgentBenchmarkSample | undefined,
): sample is AgentBenchmarkSample & { outputText: string } {
  return Boolean(
    sample?.ok &&
    !sample.skipped &&
    sample.outputText?.trim() &&
    !isClippedAnswer(sample) &&
    (sample.outputTruncated === false || sample.outputText.length < BENCHMARK_OUTPUT_LIMIT),
  );
}
export function collectHistoricalFailure(body: Record<string, unknown>) {
  const log = readBenchmarkAnswerLog(bounded(body.logId, 180));
  const found = log?.personalCaseSnapshot?.filter((c) => c.itemId === body.itemId);
  const groups = log?.results.filter(
    (g) =>
      g.targetId === body.targetId &&
      g.providerProfile === body.profile &&
      g.thinkingMode === body.thinkingMode,
  );
  const samples =
    groups?.length === 1 && groups[0].samples.filter((s) => s.itemId === body.itemId && s.run === body.run);
  const sample = samples && samples.length === 1 ? samples[0] : undefined;
  if (!log || found?.length !== 1 || !complete(sample))
    throw new Error("历史中缺少可唯一定位的个人题目与完整原答。");
  const { itemId: _item, ...item } = found[0];
  return storeRegression(
    { ...item, stratum: "旧错例", critical: true },
    {
      origin: "benchmark",
      runId: log.id,
      targetId: groups![0].targetId,
      round: ((sample.run - 1) % log.runs) + 1,
      output: sample.outputText,
      reason: bounded(body.reason, 1000).trim(),
    },
  );
}
export function collectBenchmarkFailure(body: Record<string, unknown>) {
  const { session, evaluation } = readUpgrade(upgradeId(body.sessionId));
  if (!evaluation) throw new Error("缺少正式答卷。");
  const pair = buildUpgradePairs(reportInput(session, evaluation)).find((p) => p.id === body.pairId);
  if (!pair?.sameCase || (body.side !== "baseline" && body.side !== "candidate"))
    throw new Error("无法定位原题与该侧答卷。");
  const sample = pair[body.side];
  if (!complete(sample)) throw new Error("需要一份完整的原答。");
  const { partition: _partition, regressionId: _regressionId, previousRun: _history, ...item } =
    session.plan.selected.find((c) => c.caseId === pair.caseId)!;
  return storeRegression(item, {
    origin: "benchmark",
    runId: evaluation.id,
    targetId: body.side === "baseline" ? session.plan.baselineId : session.plan.candidateId,
    round: pair.round,
    output: sample.outputText,
    reason: bounded(body.reason, 1000).trim(),
  }, session.plan.input.pack.scope);
}
export function collectCompareFailure(body: Record<string, unknown>) {
  const prompt = bounded(body.prompt, 60000);
  const runId = bounded(body.runId, 160),
    targetId = bounded(body.targetId, 256),
    output = bounded(body.output, 250000);
  if (!isRecordedCompareOriginal({ requestId: runId, targetId, prompt, output }))
    throw new Error("Compare 原答与本机运行记录不匹配。");
  const group = createHash("sha256").update(bounded(body.source, 500).trim()).digest("hex").slice(0, 32);
  const item = {
    prompt,
    caseId: "compare-" + createHash("sha256").update(prompt).digest("hex").slice(0, 32),
    source: String(body.source).trim(),
    sourceGroupId: "compare-source-" + group,
    scenario: bounded(body.scenario, 200).trim(),
    stratum: bounded(body.stratum, 120).trim(),
    critical: true,
    ...(body.rule != null && { jsonRule: normalizePersonalJsonRule(body.rule) }),
  };
  return storeRegression(item, {
    origin: "compare",
    runId,
    targetId,
    round: 1,
    output,
    reason: bounded(body.reason, 1000).trim(),
  });
}
