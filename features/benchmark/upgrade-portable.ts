import { createHash } from "node:crypto";
import { rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  type UpgradePolicy,
  type UpgradeReportInput,
  type UpgradeVote,
} from "./upgrade-report";
import { reportInput, type UpgradeDetail } from "./upgrade-session";
import { isBenchmarkOutOfMemory } from "./upgrade-performance";
import { callState, measuredWait, ruleGrade, upgradeAccounting } from "./upgrade-accounting";
import {
  devices,
  envelopeSchema,
  portableLimit,
  privateDataSchema,
  receiptSchema,
  summarySchema,
  type PackageKind,
  type PrivateData,
  type ReceiptData,
} from "./upgrade-portable-schema";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(object)
        .filter((key) => object[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical(object[key]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}
const hash = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
const check = (condition: unknown, hint: string) => {
  if (!condition) throw new Error(hint);
};
function shapeBudget(root: unknown) {
  const stack = [{ value: root, depth: 0 }];
  let count = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (++count > 650000 || depth > 50) throw new Error("文件结构超出限制。");
    if (value && typeof value === "object")
      for (const child of Object.values(value)) stack.push({ value: child, depth: depth + 1 });
  }
}
function seal(kind: PackageKind, data: unknown) {
  const body = { format: "local-llm-lab/upgrade" as const, version: 1 as const, kind, data };
  const packed = { ...body, sha256: hash(body) };
  check(Buffer.byteLength(JSON.stringify(packed)) <= portableLimit, "文件超过 16 MiB，请用更小的题单。");
  return packed;
}
function anonymized(input: UpgradeReportInput, deviceClass: (typeof devices)[number]): ReceiptData {
  const snapshots = new Map(input.log.personalCaseSnapshot?.map((c) => [c.caseId, c]));
  const rows: ReceiptData["rows"] = [];
  for (const pair of buildUpgradePairs(input)) {
    const rule = snapshots.get(pair.caseId)?.jsonRule;
    for (const side of ["baseline", "candidate"] as const) {
      const sample = pair[side],
        ev = sample?.runtimeEvidence;
      const quant = ev?.actualQuantization?.toUpperCase();
      const known = ["Q4_K_M", "Q5_K_M", "Q4_0", "Q8_0", "4BIT", "8BIT"] as const;
      const execution = callState(sample);
      const state = !sample
        ? "missing"
        : execution === "skipped"
          ? "skipped"
          : !sample.ok
            ? isBenchmarkOutOfMemory(sample.warning)
              ? "oom"
              : "failed"
            : sample.finishReason === "length" || sample.outputTruncated
              ? "truncated"
              : sample.passed === false
                ? "wrong"
                : sample.passed === true
                  ? "pass"
                  : "unscored";
      rows.push({
        task: hash(["task-v1", pair.caseId, pair.prompt, pair.sourceGroupId]),
        rule: rule ? hash(rule) : null,
        taskVersion: 1,
        scorerVersion:
          sample?.evaluation?.evaluatorVersion &&
          /^\d{1,3}(?:\.\d{1,3}){0,2}$/.test(sample.evaluation.evaluatorVersion)
            ? sample.evaluation.evaluatorVersion
            : null,
        ruleVersion: rule ? 1 : null,
        round: pair.round,
        side,
        state, execution, grade: ruleGrade(pair, side),
        errors: [...new Set(sample?.evaluation?.checks?.filter((c) => c.status === "fail").map((c) => c.kind))],
        artifact: ev?.actualArtifactRevision ? hash(["artifact", ev.actualArtifactRevision]) : null,
        quantization: quant ? (known.find((x) => x === quant) ?? "OTHER") : null,
        context: ev?.effectiveContextWindow ?? null,
        thinking: ev?.effectiveThinkingMode ?? null,
        inputTokens: ev?.inputTokens ?? null,
        submittedInputTokens: ev?.submittedInputTokens ?? null,
        inputTruncated: ev?.inputTruncated ?? null,
        outputLimit: sample?.outputBudgetTokens ?? null,
        adapter: ev?.actualAdapterDigest ? hash(["adapter", ev.actualAdapterDigest]) : null,
        elapsedMs: measuredWait(sample, execution),
        totalParameters: ev?.totalParameters ?? null,
        activeParameters: ev?.activeParameters ?? null,
      });
    }
  }
  return receiptSchema.parse({
    deviceClass,
    configs: [hash(input.baselineVariantKey), hash(input.candidateVariantKey)],
    rounds: input.runs,
    rows,
  });
}
export function exportUpgradePackage(
  detail: UpgradeDetail,
  kind: PackageKind,
  revisionId?: string,
  deviceClass: (typeof devices)[number] = "unknown",
) {
  const { session, evaluation } = detail;
  if (!evaluation) throw new Error("需要先取得正式答卷。");
  const revision = revisionId ? session.revisions.find((r) => r.id === revisionId) : undefined;
  check(!revisionId || revision, "找不到所选判定版本。");
  const policy = revision?.policy ?? session.policy,
    votes = revision?.votes ?? session.votes;
  const input = reportInput(session, evaluation);
  const report = revision?.report ?? buildUpgradeReport(input, policy, votes);
  if (kind === "summary") {
    const accounting = upgradeAccounting(buildUpgradePairs(input), report);
    return seal(
      kind,
      summarySchema.parse({
        scenarios: report.scenarios.map((s, i) => ({
          number: i + 1,
          verdict: s.verdict,
          pairs: s.pairs,
          scored: s.scoredPairs,
          sources: s.sources,
          reviewed: s.reviewed,
          missing: s.missing,
          improved: s.improved,
          tied: s.tied,
          regressed: s.regressed,
          bothFailed: s.bothFailed,
          rawBothFailed: s.rawBothRuleFailures,
          accounting: accounting[i],
        })),
      }),
    );
  }
  if (kind === "receipt") return seal(kind, anonymized(input, deviceClass));
  const data = privateDataSchema.parse({
    input,
    label: session.plan.input.pack.label,
    scope: session.plan.input.pack.scope,
    seed: session.plan.seed,
    ...session.settings,
    policy,
    votes,
    frozenVerdicts: report.scenarios.map(({ scenario, verdict, reason, decidingIds }) => ({
      scenario,
      verdict,
      reason,
      decidingIds,
    })),
  });
  return seal(kind, data);
}

function validatePrivate(data: PrivateData) {
  const { input } = data;
  const { cases, log } = input;
  check(input.baselineId !== input.candidateId && input.runs === log.runs, "运行配置或轮次不匹配。");
  check(
    log.personalCaseSnapshot.length === cases.length &&
      new Set(cases.map((c) => c.caseId)).size === cases.length,
    "用例清单不匹配。",
  );
  const items = new Map<string, number>();
  const declared = new Map(cases.map((c) => [c.caseId, c]));
  const observed = new Set<string>();
  for (const [i, row] of log.personalCaseSnapshot.entries()) {
    const c = declared.get(row.caseId);
    if (!c || observed.has(c.caseId)) throw new Error("归档包含重复或未知材料。");
    observed.add(c.caseId);
    check(
      row.caseId === c.caseId &&
        row.sourceGroupId === c.sourceGroupId &&
        row.prompt === c.prompt &&
        row.scenario === c.scenario &&
        !items.has(row.itemId),
      "用例与原始题单不匹配。",
    );
    items.set(row.itemId, i);
  }
  const targets = new Set<string>();
  for (const group of log.results) {
    check(
      [input.baselineId, input.candidateId].includes(group.targetId) && !targets.has(group.targetId),
      "配置重复或未知。",
    );
    targets.add(group.targetId);
    const seen = new Set<number>();
    for (const sample of group.samples) {
      check(
        !(sample.ok && (sample.dispatched === false || sample.skipped)) &&
          !(sample.resumedFromCheckpoint && !sample.ok),
        "样本派发与完成状态不一致。",
      );
      check(
        items.get(sample.itemId) === Math.floor((sample.run - 1) / input.runs) && !seen.has(sample.run),
        "答卷题号或轮次不匹配。",
      );
      seen.add(sample.run);
    }
  }
  const validPairs = new Set(
    buildUpgradePairs(input)
      .filter((p) => p.canVote)
      .map((p) => p.id),
  );
  const votes = new Set<string>();
  for (const vote of data.votes) {
    check(validPairs.has(vote.pairId) && !votes.has(vote.pairId), "投票缺少对应的完整原答。");
    votes.add(vote.pairId);
  }
  return data;
}
function validateReceipt(data: ReceiptData) {
  check(data.configs[0] !== data.configs[1] && data.rows.length > 0, "逐项记录缺少配置或题目。");
  const seen = new Set<string>(),
    tasks = new Set<string>();
  const rules = new Map<string, string | null>();
  for (const row of data.rows) {
    const key = [row.task, row.round, row.side].join("/");
    check(!seen.has(key) && row.round <= data.rounds, "逐项记录重复或轮次超出声明。");
    check(!rules.has(row.task) || rules.get(row.task) === row.rule, "同一材料的规则指纹不一致。");
    rules.set(row.task, row.rule);
    if (row.execution !== undefined || row.grade !== undefined) {
      const success = row.execution === "completed" || row.execution === "reused";
      const notSent = row.execution === "missing" || row.execution === "skipped";
      check(
        row.execution !== undefined && row.grade !== undefined &&
          (!notSent || row.execution === row.state) &&
          (success === ["wrong", "pass", "truncated", "unscored"].includes(row.state)) &&
          (notSent || success || row.state === "oom" || row.state === "failed") &&
          (!(notSent || row.execution === "unknown" || row.execution === "reused") || row.elapsedMs === null) &&
          (Boolean(row.rule) === (row.grade !== "preference")) &&
          (success || row.grade === "unverified" || row.grade === "preference"),
        "逐项记录中的派发、耗时或判分不一致。",
      );
    }
    if (row.state === "missing")
      check(
        [
          row.thinking,
          row.elapsedMs,
          row.inputTokens,
          row.context,
          row.artifact,
          row.adapter,
          row.quantization,
          row.totalParameters,
          row.activeParameters,
          row.outputLimit,
          row.inputTruncated,
          row.submittedInputTokens,
        ].every((x) => x === null) && !row.errors.length,
        "缺答卷行含有运行结果。",
      );
    check(new Set(row.errors).size === row.errors.length, "错误类别重复。");
    check(Boolean(row.rule) === (row.ruleVersion !== null), "规则版本缺失。");
    check(
      !row.activeParameters || !row.totalParameters || row.activeParameters <= row.totalParameters,
      "激活参数大于总参数。",
    );
    seen.add(key);
    tasks.add(row.task);
  }
  check(seen.size === tasks.size * 2 * data.rounds, "逐项记录缺少一侧或一轮。");
  return data;
}
export function inspectPackage(value: unknown) {
  shapeBudget(value);
  const envelope = envelopeSchema.parse(value);
  const { sha256, ...body } = envelope;
  check(hash(body) === sha256, "文件校验值不匹配。");
  if (body.kind === "private") {
    const data = privateDataSchema.parse(body.data);
    check(canonical(data) === canonical(body.data), "私有包包含当前版本未定义的字段或参数。");
    return { kind: "private" as const, sha256, data: validatePrivate(data) };
  }
  if (body.kind === "receipt")
    return { kind: "receipt" as const, sha256, data: validateReceipt(receiptSchema.parse(body.data)) };
  const data = summarySchema.parse(body.data);
  for (const [i, s] of data.scenarios.entries())
    check(
      s.number === i + 1 &&
        (!s.accounting || (s.accounting.baseline.planned === s.pairs && s.accounting.candidate.planned === s.pairs &&
          s.accounting.baseline.rulePlanned === s.accounting.candidate.rulePlanned)) &&
        Math.max(s.scored, s.sources, s.missing, s.reviewed, s.rawBothFailed) <= s.pairs &&
        s.sources <= s.scored &&
        s.improved + s.regressed + s.tied + s.bothFailed <= s.pairs,
      "摘要计数不一致。",
    );
  return { kind: "summary" as const, sha256, data };
}
export function replayPrivate(data: PrivateData) {
  const input: UpgradeReportInput = structuredClone(data.input);
  const snapshots = new Map(input.log.personalCaseSnapshot!.map((c) => [c.itemId, c]));
  let rescored = 0,
    unavailable = 0;
  for (const group of input.log.results)
    for (const sample of group.samples) {
      const snap = snapshots.get(sample.itemId!);
      if (!snap?.jsonRule) continue;
      const score = rescorePersonalAnswer(sample, snap.jsonRule, snap.itemId);
      Object.assign(sample, score);
      if (score.evaluation?.status === "scored") rescored++;
      else unavailable++;
    }
  return {
    report: buildUpgradeReport(input, data.policy as UpgradePolicy, data.votes as UpgradeVote[]),
    rescored,
    unavailable,
    inferenceCalls: 0,
  };
}
