import { validateLanguages } from "./task-language";
import { assertReviewBinding } from "./review-binding-server";
import { isClippedAnswer } from "./answer-completeness";
import { readBenchmarkAnswerLog } from "@/lib/agent/log-store";
import { createHash } from "node:crypto";
import { replayChoice, sameChoice } from "@/lib/agent/benchmark-choice";
import { rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  mismatchedJsonRules,
  conflictsWithPlan,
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
    const snapshot = snapshots.get(pair.caseId);
    const rule = snapshot?.jsonRule ?? snapshot?.choiceRule;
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
            : isClippedAnswer(sample)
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
        ...(sample?.priorAttempts?.length && { priorAttempts: sample.priorAttempts }),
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
  const { session } = detail;
  const revision = revisionId ? session.revisions.find((r) => r.id === revisionId) : undefined;
  check(!revisionId || revision, "找不到所选判定版本。");
  const job = session.jobs.evaluation;
  if (revision?.runId && revision.runId !== job?.runId && !job?.previousRuns?.includes(revision.runId))
    throw new Error("旧判定与本次比较记录不匹配。");
  let evaluation = revision?.runId && revision.runId !== (detail.evaluation?.runId ?? detail.evaluation?.id)
    ? readBenchmarkAnswerLog(revision.runId) : detail.evaluation;
  if (revision && !revision.runId && job?.previousRuns?.length) {
    // Pre-retry versions encoded the original log ID in the pair identity.
    // Only search runs owned by this session. Never mix an old verdict with a new log.
    const sourcePair = revision.report.scenarios[0]?.rows[0]?.pairId;
    const originalId = sourcePair && JSON.parse(sourcePair)?.[0];
    if (!originalId) throw new Error("旧判定缺少原始答卷标识。");
    if (evaluation?.id !== originalId) {
      evaluation = undefined;
      for (const runId of job.previousRuns) {
        const log = readBenchmarkAnswerLog(runId);
        if (log?.id === originalId) { evaluation = log; break; }
      }
    }
  }
  if (!evaluation) throw new Error("缺少该判定的原始答卷，不能用其他执行的结果代替。");
  const policy = revision?.policy ?? session.policy,
    votes = revision?.votes ?? session.votes;
  const input = reportInput(session, evaluation);
  // V1 exports retain only the snapshot's JSON rule. Refuse a divergent
  // snapshot here so replay cannot silently endorse a different rule.
  check(!mismatchedJsonRules(input).size, "判分规则与冻结清单不符。请核对原始答卷后再导出。 Scoring rules differ from the original plan.");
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
          ...(s.breakdown && { breakdown: s.breakdown }),
          accounting: accounting[i],
        })),
      }),
    );
  }
  if (kind === "receipt") return seal(kind, anonymized(input, deviceClass));
  // A private v1 replay has no separate frozen identities to detect drift.
  for (const group of input.log.results) {
    const side = group.targetId === input.baselineId ? 0 : 1;
    check(!group.samples.some(sample => conflictsWithPlan(input.frozen, side, group, sample)),
      "运行配置与冻结清单不符。请核对原始答卷。 Runtime settings differ from the original plan.");
  }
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
    check(!(c.seen && c.holdout), "已见材料不能同时作为新留出题。");
    check(
      row.caseId === c.caseId && row.localOnly === c.localOnly &&
        row.sourceGroupId === c.sourceGroupId &&
        row.prompt === c.prompt &&
        row.scenario === c.scenario &&
        sameChoice(row.choiceRule,c.choiceRule) && (!c.choiceRule || (row.source===c.source && !c.holdout)) &&
        !items.has(row.itemId),
      "用例与原始题单不匹配。",
    );
    items.set(row.itemId, i);
  }
  // Historical regression items may point to a source outside this export.
  // Current translations must still be attached to their original material.
  const tags = log.personalCaseSnapshot.flatMap(row => {
    const item = declared.get(row.caseId)!;
    return item.regressionId ? [] : [{ ...item, jsonRule: row.jsonRule }];
  });
  validateLanguages(tags);
  const requirements = new Map((input.requiredLanguages ?? []).map(row =>
    [JSON.stringify([row.scenario, row.answer]), row.weight] as const));
  check(requirements.size === (input.requiredLanguages?.length ?? 0) &&
    tags.every(c => !c.language || requirements.get(JSON.stringify([c.scenario,c.language.answer])) === c.language.weight),
    "语言权重与题单不一致。 Language weights do not match this worksheet.");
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
  const validPairs = new Map(
    buildUpgradePairs(input)
      .filter((p) => p.canVote)
      .map((p) => [p.id,p] as const),
  );
  const votes = new Set<string>();
  for (const vote of data.votes) {
    check(validPairs.has(vote.pairId) && !votes.has(vote.pairId), "投票缺少对应的完整原答。");
    assertReviewBinding(validPairs.get(vote.pairId),vote);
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
    if (row.execution !== undefined || row.grade !== undefined || row.priorAttempts !== undefined) {
      const success = row.execution === "completed" || row.execution === "reused";
      const notSent = row.execution === "missing" || row.execution === "skipped";
      check(
        row.execution !== undefined && row.grade !== undefined &&
          (!notSent || row.execution === row.state) &&
          (row.execution !== "missing" || !row.priorAttempts?.length) &&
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
  for (const [i, s] of data.scenarios.entries()) {
    if (s.breakdown) {
      const values = Object.values(s.breakdown);
      const sum = (key: keyof typeof values[number]) => values.reduce((n, row) => n + row[key], 0);
      const decided = s.improved + s.tied + s.regressed + s.bothFailed;
      check(sum("planned") === s.pairs && sum("reviewed") === s.reviewed &&
        sum("comparable") <= decided && decided <= sum("comparable") + sum("reviewed") &&
        (!s.accounting || (sum("rules") === s.accounting.baseline.rulePlanned &&
          sum("baseline") <= s.accounting.baseline.strictPassed &&
          sum("candidate") <= s.accounting.candidate.strictPassed)) &&
        s.breakdown.public.rules === s.breakdown.public.planned,
        "题目分类与总计不一致。");
    }
    check(
      s.number === i + 1 &&
        (!s.accounting || (s.accounting.baseline.planned === s.pairs && s.accounting.candidate.planned === s.pairs &&
          s.accounting.baseline.rulePlanned === s.accounting.candidate.rulePlanned)) &&
        Math.max(s.scored, s.sources, s.missing, s.reviewed, s.rawBothFailed) <= s.pairs &&
        s.sources <= s.scored &&
        s.improved + s.regressed + s.tied + s.bothFailed <= s.pairs,
      "摘要计数不一致。",
    );
  }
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
      if (!snap?.jsonRule && !snap?.choiceRule) continue;
      const score = snap.choiceRule ? replayChoice(sample, snap.choiceRule, snap.itemId)
        : rescorePersonalAnswer(sample, snap.jsonRule!, snap.itemId);
      Object.assign(sample, score);
      if (score.evaluation?.status === "scored") rescored++;
      else unavailable++;
    }
  const report = buildUpgradeReport(input, data.policy as UpgradePolicy, data.votes as UpgradeVote[]);
  return {
    report,
    accounting: upgradeAccounting(buildUpgradePairs(input), report),
    rescored,
    unavailable,
    inferenceCalls: 0,
  };
}
