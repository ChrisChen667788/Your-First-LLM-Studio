import { validReviewEvidence } from "./review-calibration";
import { lengthMismatch } from "./private-length";
import { languageScore, type TaskLanguage, type LanguageRequirement } from "./task-language";
import { replayChoice, sameChoice } from "@/lib/agent/benchmark-choice";
import { normalizePersonalJsonRule } from "@/lib/agent/benchmark-personal-json";
import { isClippedAnswer, generationClipped } from "./answer-completeness";
import { assessment, canChoose, type SwapCheck, type Assessment } from "./blind-review";
import { countsForDecision, materialKind, scoreBreakdown, type ScoreBreakdown } from "./upgrade-score-breakdown";
import { requestAccounting, ruleGrade } from "./upgrade-accounting";
import { loraAttributionGap } from "./lora-quality";
import { controlGap } from "./controlled-comparison";
import { matchesJsonReceipt } from "./structured-answer-review";
import { citationDiagnosis } from "./long-context";
import { isBenchmarkOutOfMemory } from "./upgrade-performance";
import { compareSources, qualityGates, summarizeSources } from "./upgrade-decision";

import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type {
  AgentBenchmarkResult,
  AgentBenchmarkSample,
  BenchmarkModelIdentity,
  BenchmarkPersonalCase,
  PersonalJsonCheck,
} from "@/lib/agent/types";

export type UpgradeReportCase = {
  renderedInput?: [number | null, number | null];
  language?: TaskLanguage;
  seen?: boolean;
  jsonRule?: BenchmarkPersonalCase["jsonRule"];
  choiceRule?: BenchmarkPersonalCase["choiceRule"];
  source?: string;
  regressionId?: string;
  contextProbe?: "verbatim-v1";
  caseId: string;
  prompt: string;
  sourceGroupId: string;
  scenario: string;
  stratum: string;
  critical: boolean;
  holdout: boolean;
};
export type UpgradeReportInput = {
  /** Older portable reports carry JSON rules only on the answer snapshot. */
  frozen?: { identities: [BenchmarkModelIdentity, BenchmarkModelIdentity]; maxTokens: number };
  log: StoredBenchmarkLog;
  baselineId: string;
  candidateId: string;
  baselineVariantKey: string;
  candidateVariantKey: string;
  cases: UpgradeReportCase[];
  runs: number;
  changeKind?: "model" | "quantization" | "lora";
  loraTemplates?: { baseline: string | null; candidate: string | null };
  mode?: "quick" | "stratified";
  excludedRequired?: { scenario: string; caseId: string }[];
  requiredLanguages?: LanguageRequirement[];
  requiredStrata?: { scenario: string; stratum: string }[];
  /** Observed adapter identifiers (including measured absence); omitted when the runtime cannot attest them. */
  actualAdapters?: { baseline: string | null; candidate: string | null };
};
export type UpgradeDecisionSettings = {
  /** Optional fields must remain absent when parsing a sealed v1 archive. */
  decisionScope?: "pack" | "confirmation";
  maxQualityLoss?: number;
  minimumQuality?: number;
  minSources: number;
  minGain: number;
  qualityWeight: number;
  latencyWeight: number;
  latencyStepMs: number;
  criticalGate: boolean;
  requireHoldout: boolean;
  maxLatencyMs: number | null;
  maxMemoryGiB: number | null;
};
type UpgradeSettings = UpgradeDecisionSettings;
export type UpgradePolicy = UpgradeSettings & { byScenario?: Record<string, UpgradeSettings> };
export function defaultUpgradePolicy(): UpgradePolicy {
  return {
    decisionScope: "pack",
    maxQualityLoss: 0,
    minimumQuality: 0,
    minSources: 3,
    minGain: 0.2,
    qualityWeight: 80,
    latencyWeight: 20,
    latencyStepMs: 2000,
    criticalGate: true,
    requireHoldout: true,
    maxLatencyMs: null,
    maxMemoryGiB: null,
  };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("判定参数格式有误");
  return value as Record<string, unknown>;
}
function parseSettings(raw: unknown): UpgradeSettings {
  const p = object(raw);
  function number(key: string, min: number, max: number, integral = false) {
    const n = p[key];
    if (
      typeof n !== "number" ||
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      (integral && !Number.isInteger(n))
    ) {
      throw new Error("判定参数超出范围 · " + key);
    }
    return n;
  }
  if (typeof p.criticalGate !== "boolean" || typeof p.requireHoldout !== "boolean")
    throw new Error("请选择关键题及留出门槛");
  const qualityWeight = number("qualityWeight", 0, 100);
  const latencyWeight = number("latencyWeight", 0, 100);
  if (!qualityWeight && !latencyWeight) throw new Error("至少一个维度的权重须大于零");
  if (p.decisionScope !== undefined && p.decisionScope !== "pack" && p.decisionScope !== "confirmation")
    throw new Error("请选择本批材料或独立确认");
  if (p.decisionScope === "confirmation" && (!p.requireHoldout || latencyWeight || !qualityWeight))
    throw new Error("独立确认须使用留出来源和纯质量评分，速度可设置每题上限");
  return {
    ...(p.decisionScope !== undefined ? { decisionScope: p.decisionScope } : {}),
    ...(p.maxQualityLoss !== undefined ? { maxQualityLoss: number("maxQualityLoss", 0, 1) } : {}),
    ...(p.minimumQuality !== undefined ? { minimumQuality: number("minimumQuality", 0, 1) } : {}),
    minSources: number("minSources", 1, 10000, true),
    minGain: number("minGain", 0, 1),
    qualityWeight,
    latencyWeight,
    latencyStepMs: number("latencyStepMs", 1, 3600000),
    criticalGate: p.criticalGate,
    requireHoldout: p.requireHoldout,
    maxLatencyMs: p.maxLatencyMs === null ? null : number("maxLatencyMs", 1, 86400000),
    maxMemoryGiB: p.maxMemoryGiB === null ? null : number("maxMemoryGiB", 0.001, 1048576),
  };
}

export function parseUpgradePolicy(raw: unknown): UpgradePolicy {
  const parsed: UpgradePolicy = parseSettings(raw);
  const overrides = object(raw).byScenario;
  if (overrides !== undefined) {
    const entries = Object.entries(object(overrides));
    if (entries.length > 200 || entries.some(([name]) => !name.trim() || name.length > 500))
      throw new Error("场景名称无效");
    parsed.byScenario = Object.fromEntries(
      entries.map(([name, settings]) => [name, parseSettings(settings)]),
    );
  }
  return parsed;
}
export type UpgradeChoice = "baseline" | "candidate" | "tie" | "both-bad" | "skip";
export type UpgradeVote = {
  pairId: string;
  choice: UpgradeChoice;
  reason: string;
  check?: Assessment;
  swap?: SwapCheck;
};
type Side = "baseline" | "candidate";
export type UpgradePair = UpgradeReportCase & {
  id: string;
  round: number;
  preference: boolean;
  baseline?: AgentBenchmarkSample;
  candidate?: AgentBenchmarkSample;
  problems: string[];
  canVote: boolean;
  sameCase: boolean;
  baseBound: boolean;
  candidateBound: boolean;
  baselineVerified: boolean;
  candidateVerified: boolean;
};
export function outputAvailable(s?: AgentBenchmarkSample) {
  return Boolean(
    s?.ok &&
    !s.skipped &&
    !s.dispatchUnknown &&
    s.dispatched !== false &&
    !isClippedAnswer(s) &&
    s.outputText?.trim() &&
    (s.outputTruncated === false || s.outputText!.length < 12000),
  );
}
function bound(result: AgentBenchmarkResult | undefined, expected: string) {
  return Boolean(expected && result?.modelIdentity?.variantKey === expected);
}
function positive(n: number | undefined | null) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function quantization(label?: string | null) {
  return (
    label
      ?.trim()
      .toUpperCase()
      .replace(/[\s_-]+/g, "") || ""
  );
}

// A log can agree with itself even if both its request and its response differ
// from the saved plan. Missing identity and output evidence are handled by
// observedAsRequested, separately from contradictory values.
export function conflictsWithPlan(
  frozen: UpgradeReportInput["frozen"],
  side: number,
  group?: AgentBenchmarkResult,
  sample?: AgentBenchmarkSample,
) {
  if (!frozen || !sample?.ok || sample.skipped || sample.dispatched === false) return false;
  const actual = group?.modelIdentity;
  const expected = frozen.identities[side];
  return (sample.outputBudgetTokens !== undefined && sample.outputBudgetTokens !== frozen.maxTokens) ||
    !!actual && (
      actual.requestedModel !== expected.requestedModel ||
      actual.requestedContextWindow !== expected.requestedContextWindow ||
      actual.requestedThinkingMode !== expected.requestedThinkingMode ||
      quantization(actual.quantization) !== quantization(expected.quantization) ||
      actual.artifactRevision !== expected.artifactRevision ||
      actual.adapterId !== expected.adapterId || actual.adapterDigest !== expected.adapterDigest
    );
}

export function observedAsRequested(group?: AgentBenchmarkResult, sample?: AgentBenchmarkSample) {
  const identity = group?.modelIdentity;
  const evidence = sample?.runtimeEvidence;
  return !!(
    identity &&
    evidence &&
    sample?.ok &&
    !sample.skipped &&
    sample.dispatched !== false &&
    !sample.dispatchUnknown &&
    !generationClipped(sample) &&
    (evidence.actualOutputBudget === undefined || evidence.actualOutputBudget === sample.outputBudgetTokens) &&
    !sample.legacyIdentityUnverified &&
    evidence.actualModel &&
    evidence.actualModel === identity.requestedModel &&
    positive(evidence.inputTokens) &&
    !evidence.inputTruncated &&
    positive(sample.outputBudgetTokens) &&
    evidence.effectiveContextWindow === identity.requestedContextWindow &&
    evidence.effectiveThinkingMode === identity.requestedThinkingMode &&
    evidence.inputTokens! + sample.outputBudgetTokens! <= identity.requestedContextWindow &&
    (!identity.quantization ||
      quantization(identity.quantization) === quantization(evidence.actualQuantization)) &&
    (!identity.artifactRevision || identity.artifactRevision === evidence.actualArtifactRevision) &&
    (!identity.adapterId ||
      (identity.adapterId === evidence.actualAdapterId &&
        !!identity.adapterDigest &&
        identity.adapterDigest === evidence.actualAdapterDigest))
  );
}
export function conditionProblems(
  input: UpgradeReportInput,
  a: AgentBenchmarkResult | undefined,
  b: AgentBenchmarkResult | undefined,
  left?: AgentBenchmarkSample,
  right?: AgentBenchmarkSample,
) {
  const reasons: string[] = [];
  if (
    !bound(a, input.baselineVariantKey) ||
    !bound(b, input.candidateVariantKey) ||
    input.baselineId === input.candidateId ||
    input.baselineVariantKey === input.candidateVariantKey
  )
    reasons.push("配置身份缺失、重复或已变更");
  if (!left || !right) reasons.push(!left && !right ? "两侧都缺答卷" : !left ? "缺基线答卷" : "缺候选答卷");
  if (!a || !b || !left || !right) return reasons;
  if (left.skipped || right.skipped || left.dispatched === false || right.dispatched === false) reasons.push("存在跳过的调用");
  if ((!left.ok && !left.skipped) || (!right.ok && !right.skipped)) reasons.push("存在未完成的推理调用");
  const sides = [
    [a, left],
    [b, right],
  ] as const;
  if (
    sides.some(
      ([g, s]) =>
        !s.runtimeEvidence?.actualModel?.trim() ||
        s.legacyIdentityUnverified ||
        s.runtimeEvidence.actualModel !== g.modelIdentity?.requestedModel,
    )
  )
    reasons.push("实际返回模型未知或与请求不符");
  const evidenceA = left.runtimeEvidence,
    evidenceB = right.runtimeEvidence;
  if (
    !positive(evidenceA?.effectiveContextWindow) ||
    !positive(evidenceB?.effectiveContextWindow) ||
    evidenceA?.effectiveContextWindow !== evidenceB?.effectiveContextWindow ||
    sides.some(
      ([g, s]) => s.runtimeEvidence?.effectiveContextWindow !== g.modelIdentity?.requestedContextWindow,
    )
  )
    reasons.push("实际上下文未确认、被缩窗或两侧不同");
  if (
    !evidenceA?.effectiveThinkingMode ||
    evidenceA.effectiveThinkingMode !== evidenceB?.effectiveThinkingMode ||
    sides.some(
      ([g, s]) => g.modelIdentity?.requestedThinkingMode !== s.runtimeEvidence?.effectiveThinkingMode,
    )
  )
    reasons.push("实际思考模式未知或条件不同");
  if (!positive(left.outputBudgetTokens) || left.outputBudgetTokens !== right.outputBudgetTokens)
    reasons.push("输出预算未知或不同");
  if (sides.some(([,s]) => isClippedAnswer(s) && !s.runtimeEvidence?.inputTruncated)) reasons.push("输出被截断，缺少完整答卷");
  if (sides.some(([,s])=>s.runtimeEvidence?.actualOutputBudget !== undefined &&
    s.runtimeEvidence.actualOutputBudget !== s.outputBudgetTokens))
    reasons.push("输出上限与运行时回执不符");
  if (input.changeKind==="quantization" && (evidenceA?.templateSha256 || evidenceB?.templateSha256)
      && evidenceA?.templateSha256!==evidenceB?.templateSha256)
    reasons.push("量化对照的实测模板不同或仅有单侧回执");
  if (sides.some(([, s]) => !positive(s.runtimeEvidence?.inputTokens))) reasons.push("实际输入 token 数缺失");
  if (sides.some(([, s]) => s.runtimeEvidence?.inputTruncated)) reasons.push("实际输入已被截断");
  if (
    sides.some(
      ([, s]) =>
        s.runtimeEvidence?.inputTokens !== undefined &&
        s.runtimeEvidence.inputTokens + (s.outputBudgetTokens ?? 0) >
          (s.runtimeEvidence.effectiveContextWindow ?? Infinity),
    )
  )
    reasons.push("实际输入与输出预算超过已确认窗口");
  if (
    sides.some(
      ([g, s]) =>
        (g.modelIdentity?.quantization &&
          quantization(g.modelIdentity.quantization) !==
            quantization(s.runtimeEvidence?.actualQuantization)) ||
        (g.modelIdentity?.artifactRevision &&
          g.modelIdentity.artifactRevision !== s.runtimeEvidence?.actualArtifactRevision),
    )
  )
    reasons.push("量化或制品版本未经确认");
  if (
    input.changeKind === "quantization" &&
    (!quantization(evidenceA?.actualQuantization) ||
      !quantization(evidenceB?.actualQuantization) ||
      quantization(evidenceA?.actualQuantization) === quantization(evidenceB?.actualQuantization) ||
      !a.modelIdentity?.quantization ||
      !b.modelIdentity?.quantization ||
      !a.modelIdentity.artifactRevision ||
      !b.modelIdentity.artifactRevision ||
      a.modelIdentity.artifactRevision === b.modelIdentity.artifactRevision ||
      a.modelIdentity.provider !== b.modelIdentity.provider ||
      a.modelIdentity.adapterId !== b.modelIdentity.adapterId ||
      evidenceA?.actualAdapterId !== evidenceB?.actualAdapterId ||
      evidenceA?.actualAdapterDigest !== evidenceB?.actualAdapterDigest ||
      !a.modelIdentity?.repository ||
      a.modelIdentity.repository !== b.modelIdentity?.repository)
  )
    reasons.push("同基座与两份不同的实际量化制品尚未确认");
  if (input.changeKind === "quantization" && positive(evidenceA?.inputTokens) && positive(evidenceB?.inputTokens)
    && evidenceA?.inputTokens !== evidenceB?.inputTokens)
    reasons.push("两侧实际输入长度不同，无法单独判断量化影响");
  if (input.changeKind === "quantization" && (input.frozen || evidenceA?.weightsSha256 || evidenceB?.weightsSha256)
      && controlGap(left,right,"quantization"))
    reasons.push("量化对照缺少一致的输入、模板、后端或权重凭据");
  const adapterA = evidenceA?.actualAdapterId ?? input.actualAdapters?.baseline;
  const adapterB = evidenceB?.actualAdapterId ?? input.actualAdapters?.candidate;
  const leftAdapter = evidenceA?.actualAdapterId === null ? null : adapterA;
  const rightAdapter = evidenceB?.actualAdapterId === null ? null : adapterB;
  if (input.changeKind !== "lora" && sides.some(([group, answer]) => {
    const identity = group.modelIdentity;
    return identity?.adapterId && (!identity.adapterDigest ||
      identity.adapterId !== answer.runtimeEvidence?.actualAdapterId ||
      identity.adapterDigest !== answer.runtimeEvidence?.actualAdapterDigest);
  })) reasons.push("基座与实际适配器尚未确认");
  if (
    input.changeKind === "lora" &&
    (leftAdapter === undefined ||
      rightAdapter === undefined ||
      leftAdapter === rightAdapter ||
      !evidenceA?.actualArtifactRevision ||
      evidenceA.actualArtifactRevision !== evidenceB?.actualArtifactRevision ||
      (a.modelIdentity?.adapterId ?? null) !== leftAdapter ||
      (b.modelIdentity?.adapterId ?? null) !== rightAdapter ||
      sides.some(
        ([g, s]) =>
          g.modelIdentity?.adapterId &&
          (!g.modelIdentity.adapterDigest ||
            g.modelIdentity.adapterDigest !== s.runtimeEvidence?.actualAdapterDigest),
      ))
  )
    reasons.push("基座与实际适配器尚未确认");
  return reasons;
}
function indexSamples(group?: AgentBenchmarkResult) {
  const map = new Map<string, AgentBenchmarkSample | null>();
  for (const s of group?.samples || []) {
    const key = JSON.stringify([s.itemId, s.run]);
    map.set(key, map.has(key) ? null : s);
  }
  return map;
}

// Field order is immaterial. Normalization sorts object members and preserves
// array order, amount tolerances and the exact-keys requirement.
function ruleIdentity(value: NonNullable<BenchmarkPersonalCase["jsonRule"]>) {
  const rule = normalizePersonalJsonRule(value);
  rule.fields.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return JSON.stringify(rule);
}

export function mismatchedJsonRules(input: UpgradeReportInput) {
  const mismatches = new Set<string>();
  if (!input.frozen) return mismatches;
  const tasks = new Map(input.cases.map(row => [row.caseId, row]));
  for (const observed of input.log.personalCaseSnapshot ?? []) {
    const task = tasks.get(observed.caseId);
    if (!task || (task.jsonRule === undefined && observed.jsonRule === undefined)) continue;
    try {
      if (!task.jsonRule || !observed.jsonRule || ruleIdentity(task.jsonRule) !== ruleIdentity(observed.jsonRule))
        mismatches.add(task.caseId);
    } catch {
      mismatches.add(task.caseId);
    }
  }
  return mismatches;
}

// Preserve the original receipt on the log, but keep stale field explanations
// out of the decision, failure grouping and the per-answer view.
function reviewedAnswer(sample: AgentBenchmarkSample | undefined, valid: boolean) {
  if (!sample || valid) return sample;
  return { ...sample, score: null, passed: null, evaluation: undefined, warning: undefined };
}

export function buildUpgradePairs(input: UpgradeReportInput): UpgradePair[] {
  const { log } = input;
  const ruleMismatches = mismatchedJsonRules(input);
  function single(id: string) {
    const matches = log.results.filter((g) => g.targetId === id);
    return matches.length === 1 ? matches[0] : undefined;
  }
  const baseGroup = single(input.baselineId),
    candidateGroup = single(input.candidateId);
  const base = indexSamples(baseGroup),
    candidate = indexSamples(candidateGroup);
  const snapshots = new Map<string, { item: BenchmarkPersonalCase & { itemId: string }; index: number }>();
  const duplicates = new Set<string>();
  const selected = new Set<string>();
  for (const item of input.cases) {
    if (selected.has(item.caseId)) duplicates.add(item.caseId);
    selected.add(item.caseId);
  }
  const itemOwners = new Map<string, string>();
  log.personalCaseSnapshot?.forEach((item, index) => {
    if (snapshots.has(item.caseId)) duplicates.add(item.caseId);
    if (itemOwners.has(item.itemId)) {
      duplicates.add(item.caseId);
      duplicates.add(itemOwners.get(item.itemId)!);
    }
    itemOwners.set(item.itemId, item.caseId);
    snapshots.set(item.caseId, { item, index });
  });
  return input.cases.flatMap((c) => {
    const snapshot = snapshots.get(c.caseId);
    const matches =
      !ruleMismatches.has(c.caseId) &&
      !duplicates.has(c.caseId) &&
      snapshot?.item.prompt === c.prompt &&
      snapshot.item.scenario === c.scenario &&
      snapshot.item.sourceGroupId === c.sourceGroupId &&
      snapshot.item.contextProbe === c.contextProbe &&
      sameChoice(c.choiceRule, snapshot.item.choiceRule) &&
      (!c.choiceRule || (c.source === snapshot.item.source && !snapshot.item.jsonRule && !c.holdout)) &&
      input.runs === log.runs;
    return Array.from({ length: input.runs }, (_, i) => {
      const key = snapshot && JSON.stringify([snapshot.item.itemId, snapshot.index * log.runs + i + 1]);
      const a = (key && base.get(key)) || undefined,
        b = (key && candidate.get(key)) || undefined;
      const preference = input.frozen
        ? !c.jsonRule && !c.choiceRule
        : !snapshot?.item.jsonRule && !snapshot?.item.choiceRule && !c.choiceRule;
      const consistent = (sample?: AgentBenchmarkSample) => {
        if (!c.choiceRule || !sample?.ok || sample.skipped) return true;
        if (sample.evaluation?.evaluatorId !== "choice-v1" || sample.evaluation.evaluatorVersion !== "1") return false;
        if (!snapshot || sample.evaluation.configId !== snapshot.item.itemId) return false;
        const replay = replayChoice(sample,c.choiceRule,snapshot.item.itemId);
        return replay.passed === sample.passed && replay.evaluation?.status === sample.evaluation.status
          && JSON.stringify(replay.evaluation?.extractedGold)===JSON.stringify(sample.evaluation.extractedGold)
          && JSON.stringify(replay.evaluation?.extractedPrediction)===JSON.stringify(sample.evaluation.extractedPrediction);
      };
      // Legacy summaries have no frozen rule. Only the current plan can bind
      // the archived grade to the exact item and its full answer.
      const checkRule = (sample?: AgentBenchmarkSample) =>
        !input.frozen || !c.jsonRule || !snapshot ||
        matchesJsonReceipt(sample, c.jsonRule, snapshot.item.itemId);
      const validA=consistent(a) && checkRule(a),validB=consistent(b) && checkRule(b);
      const driftA = conflictsWithPlan(input.frozen, 0, baseGroup, a);
      const driftB = conflictsWithPlan(input.frozen, 1, candidateGroup, b);
      const problems = conditionProblems(input, baseGroup, candidateGroup, a, b);
      const lengthA = matches && lengthMismatch(a, c.renderedInput?.[0] ?? undefined);
      const lengthB = matches && lengthMismatch(b, c.renderedInput?.[1] ?? undefined);
      if (lengthA || lengthB) problems.push("模板与实跑输入计数不同，需复查");
      if (driftA || driftB) problems.push("运行配置与冻结清单不符");
      if (key && (base.get(key) === null || candidate.get(key) === null))
        problems.push("同一题同一轮存在重复答卷");
      if (c.contextProbe === "verbatim-v1") {
        const sides = [
          ["基线", a, baseGroup],
          ["候选", b, candidateGroup],
        ] as const;
        for (const [label, sample, group] of sides) {
          const issue = citationDiagnosis(sample, group?.modelIdentity?.requestedContextWindow);
          if (issue) problems.push(label + " · " + issue);
        }
      }
      if (c.language?.format === "regional" && !c.language.locale)
        problems.push("日期或小数缺少地区依据，请人工核实");
      if (!validA || !validB) problems.push(c.jsonRule
        ? "JSON 原答、判分结果或版本不一致"
        : "选择题原答和判分版本不一致");
      if (a?.dispatchUnknown || b?.dispatchUnknown) problems.push("请求是否完成尚未核实");
      if (ruleMismatches.has(c.caseId)) problems.unshift("判分规则与冻结清单不符");
      else if (!matches) problems.unshift("题面、来源、场景或轮次与冻结清单不符");
      if (!c.sourceGroupId || c.sourceGroupId === "legacy:unassigned") problems.push("来源未分组");
      return {
        ...c,
        id: JSON.stringify([
          log.id,
          input.baselineVariantKey,
          input.candidateVariantKey,
          c.scenario,
          c.caseId,
          i + 1,
        ]),
        round: i + 1,
        preference,
        baseline: reviewedAnswer(a, validA),
        candidate: reviewedAnswer(b, validB),
        problems,
        sameCase: matches,
        baseBound: Boolean(matches && bound(baseGroup, input.baselineVariantKey)),
        candidateBound: Boolean(matches && bound(candidateGroup, input.candidateVariantKey)),
        baselineVerified: Boolean(
          validA && !driftA && !lengthA && matches && bound(baseGroup, input.baselineVariantKey) && observedAsRequested(baseGroup, a),
        ),
        candidateVerified: Boolean(
          validB && !driftB && !lengthB && matches &&
          bound(candidateGroup, input.candidateVariantKey) &&
          observedAsRequested(candidateGroup, b),
        ),
        canVote: Boolean(
          matches &&
          preference &&
          a &&
          b &&
          outputAvailable(a) &&
          outputAvailable(b) &&
          bound(baseGroup, input.baselineVariantKey) &&
          bound(candidateGroup, input.candidateVariantKey),
        ),
      };
    });
  });
}
export function parseUpgradeVote(raw: unknown, input: UpgradeReportInput): UpgradeVote {
  const value = object(raw);
  const pair=buildUpgradePairs(input).find(p=>p.id===value.pairId && p.canVote);
  const choices = ["baseline", "candidate", "tie", "both-bad", "skip"];
  if (
    typeof value.pairId !== "string" ||
    !pair ||
    typeof value.choice !== "string" ||
    !choices.includes(value.choice) ||
    typeof value.reason !== "string" ||
    value.reason.length > 1000
  ) {
    throw new Error("请选择本次运行中可盲评的完整答卷，理由最多 1000 字");
  }
  const choice = value.choice as UpgradeChoice;
  const check = assessment.optional().safeParse(value.check);
  if (!check.success || (check.data && !canChoose(choice, check.data)))
    throw new Error("关键事实尚未核实，或所选回答有事实错误。");
  const vote = { pairId: value.pairId, choice, reason: value.reason.trim(), ...(check.data && {check: check.data}) };
  if(!validReviewEvidence(pair,vote))throw Error("请填写评审语言，并摘录题中原文或注明跳过原因。 Supply a language and a source quote or skip reason.");
  return vote;
}

function scored(sample?: AgentBenchmarkSample) {
  return sample?.ok && sample.evaluation?.status === "scored" && typeof sample.passed === "boolean"
    ? sample.passed
    : null;
}
function observedLatency(s?: AgentBenchmarkSample) {
  return s?.ok && Number.isFinite(s.latencyMs) && s.latencyMs >= 0 ? s.latencyMs : null;
}
export type UpgradeVerdict = "replace" | "retain" | "both-fail" | "insufficient";
type Outcome = "improved" | "tied" | "regressed" | "both-failed" | "unknown";
export type UpgradeDecisionRow = {
  pairId: string;
  caseId: string;
  prompt: string;
  sourceGroupId: string;
  stratum: string;
  round: number;
  critical: boolean;
  holdout: boolean;
  outcome: Outcome;
  rawBothRuleFailures: boolean;
  commonRuleFailures: Array<{
    kind: PersonalJsonCheck["kind"];
    path?: string;
    expected: string;
    baselineActual?: string;
    candidateActual?: string;
  }>;
  delta: number | null;
  qualityDelta: number | null;
  latencyDeltaMs: number | null;
  human: boolean;
  problems: string[];
  baselineHard: boolean;
  candidateHard: boolean;
  missing: Side | "both" | null;
};
export type UpgradeScenarioReport = {
  languageResults?: ReturnType<typeof languageScore>;
  breakdown?: ScoreBreakdown;
  excludedRequired?: string[];
  scenario: string;
  verdict: UpgradeVerdict;
  reason: string;
  rows: UpgradeDecisionRow[];
  decidingIds: string[];
  pairs: number;
  calls: number;
  scoredPairs: number;
  regressionPairs?: number;
  newHoldoutPairs?: number;
  newHoldoutAnswered?: number;
  regressionPassed?: number;
  regressionFailed?: number;
  regressionUnverified?: number;
  scope?: "pack" | "confirmation";
  quality?: { baseline: number; candidate: number; delta: number } | null;
  influence?: "hard" | "pivotal" | "representative" | "unverified" | "quality";
  coverageDependencies?: number;
  plannedCalls?: number;
  successfulCalls?: number;
  strictPasses?: { baseline: number; candidate: number; plannedPerSide: number };
  sources: number;
  reviewed: number;
  improved: number;
  tied: number;
  regressed: number;
  bothFailed: number;
  rawBothRuleFailures: number;
  missing: number;
  score: number | null;
  interval: [number, number] | null;
  gaps: string[];
};
export type UpgradeReport = { version: 1; scenarios: UpgradeScenarioReport[]; policy: UpgradePolicy };
function measure(pair: UpgradePair, policy: UpgradePolicy, vote?: UpgradeVote): UpgradeDecisionRow {
  const issues = [...pair.problems];
  const a = pair.baseline,
    b = pair.candidate;
  const human = Boolean(pair.canVote && vote && vote.choice !== "skip" &&
    (!vote.check || canChoose(vote.choice,vote.check)) && validReviewEvidence(pair,vote));
  let left = scored(a),
    right = scored(b);
  if (pair.preference) {
    left = human ? vote!.choice === "baseline" || vote!.choice === "tie" : null;
    right = human ? vote!.choice === "candidate" || vote!.choice === "tie" : null;
  } else if (
    a?.evaluation &&
    b?.evaluation &&
    (a.evaluation.evaluatorId !== b.evaluation.evaluatorId ||
      a.evaluation.evaluatorVersion !== b.evaluation.evaluatorVersion ||
      a.evaluation.configId !== b.evaluation.configId)
  ) {
    issues.push("两侧规则版本不一致");
    left = right = null;
  }
  const rawBothRuleFailures = pair.sameCase && !pair.preference && left === false && right === false;
  const commonRuleFailures: UpgradeDecisionRow["commonRuleFailures"] = [];
  if (rawBothRuleFailures) {
    const key = (c: PersonalJsonCheck) => JSON.stringify([c.kind, c.key, c.differencePath, c.expected]);
    const otherChecks = new Map(
      b?.evaluation?.checks?.filter((c) => c.status === "fail").map((c) => [key(c), c]),
    );
    for (const check of a?.evaluation?.checks ?? []) {
      const other = otherChecks.get(key(check));
      if (check.status === "fail" && other)
        commonRuleFailures.push({
          kind: check.kind,
          path: check.differencePath ?? check.key,
          expected: check.expected,
          baselineActual: check.actual,
          candidateActual: other.actual,
        });
    }
  }
  const latA = observedLatency(a),
    latB = observedLatency(b);
  const latencyDeltaMs = latA !== null && latB !== null ? latA - latB : null;
  const qualityDelta = left !== null && right !== null ? Number(right) - Number(left) : null;
  const qualityRequired =
    pair.preference ||
    policy.qualityWeight > 0 ||
    (policy.criticalGate && pair.critical) ||
    policy.maxQualityLoss !== undefined ||
    !!policy.minimumQuality;
  if (qualityRequired && qualityDelta === null)
    issues.push(pair.preference ? "缺本人偏好票或完整原答" : "缺逐题规则判分");
  if ((policy.latencyWeight || policy.maxLatencyMs !== null) && latencyDeltaMs === null)
    issues.push("缺成对总耗时");
  function ceiling(sample: AgentBenchmarkSample | undefined, pass: boolean | null, boundVariant: boolean) {
    const memory = sample?.runtimeEvidence?.mlxPeakBytes;
    if (policy.maxMemoryGiB !== null && !positive(memory)) issues.push("缺实测 MLX 峰值内存");
    // A confirmed load OOM on the frozen target is a deployment failure even when generation never began.
    if (
      policy.maxMemoryGiB !== null &&
      boundVariant &&
      sample &&
      !sample.ok &&
      !sample.skipped &&
      isBenchmarkOutOfMemory(sample.warning)
    )
      return true;
    if (pair.problems.length || !sample?.ok) return false;
    return (
      (policy.criticalGate && pair.critical && pass === false) ||
      (policy.maxLatencyMs !== null && sample.latencyMs > policy.maxLatencyMs) ||
      (policy.maxMemoryGiB !== null && positive(memory) && memory! > policy.maxMemoryGiB * 1024 ** 3)
    );
  }
  const baselineHard = ceiling(a, left, pair.baseBound),
    candidateHard = ceiling(b, right, pair.candidateBound);
  const outcome: Outcome =
    pair.problems.length || qualityDelta === null
      ? "unknown"
      : !left && !right
        ? "both-failed"
        : qualityDelta > 0
          ? "improved"
          : qualityDelta < 0
            ? "regressed"
            : "tied";
  let delta: number | null = null;
  if (!issues.length) {
    const speed = Math.max(-1, Math.min(1, (latencyDeltaMs ?? 0) / policy.latencyStepMs));
    delta =
      ((qualityDelta ?? 0) * policy.qualityWeight + speed * policy.latencyWeight) /
      (policy.qualityWeight + policy.latencyWeight);
  }
  return {
    pairId: pair.id,
    caseId: pair.caseId,
    prompt: pair.prompt,
    stratum: pair.stratum,
    round: pair.round,
    sourceGroupId: pair.sourceGroupId,
    critical: pair.critical,
    holdout: pair.holdout,
    outcome,
    rawBothRuleFailures,
    commonRuleFailures,
    qualityDelta,
    latencyDeltaMs,
    human,
    delta,
    problems: [...new Set(issues)],
    baselineHard,
    candidateHard,
    missing: !a && !b ? "both" : !a ? "baseline" : !b ? "candidate" : null,
  };
}
function evaluateScenario(
  scenario: string,
  pairs: UpgradePair[],
  policy: UpgradeSettings,
  votes: Map<string, UpgradeVote>,
  strata: string[],
  excludedRequired: string[],
  quick: boolean,
  attributionGap: string | null,
  requirements: LanguageRequirement[],
): UpgradeScenarioReport {
  const rows = pairs.map((p) => measure(p, policy, votes.get(p.id)));
  const pairsById = new Map(pairs.map((p) => [p.id, p]));
  const evaluated = rows.filter(
    row => countsForDecision(pairsById.get(row.pairId)!, policy.requireHoldout),
  );
  const summary = summarizeSources(evaluated);
  const languageResults = languageScore(pairs,rows,policy,requirements);
  const weighted = languageResults && languageResults.groups.length > 1;
  const score = languageResults ? languageResults.score : summary.score;
  const quality = languageResults ? languageResults.quality : summary.quality;
  const comparison = weighted ? {
    verdict: score === null || policy.decisionScope === "confirmation" ? "insufficient" as const
      : score > 0 && score >= policy.minGain ? "replace" as const : "retain" as const,
    // The equal-source interval and deletion diagnostics would be misleading here.
    interval: null, coverageDependencies: 0, pivotal:false,
    representatives: languageResults.groups.flatMap(group=>{
      const row=evaluated.find(r=>r.delta!==null&&r.delta!==0&&pairsById.get(r.pairId)?.language?.answer===group.language);
      return row?[row]:[];
    }),
  } : compareSources(summary,policy);
  const sources = summary.sources.length;
  const { interval, coverageDependencies } = comparison;
  const confirmation = policy.decisionScope === "confirmation";
  const gaps = new Set<string>();
  for(const issue of languageResults?.issues ?? []) gaps.add(issue);
  if (excludedRequired.length) gaps.add("有关键题未纳入本次计划");
  if (pairs.some((p) => p.preference) && !rows.some((r) => r.human))
    gaps.add("缺本人偏好票，请盲评已保存的完整原答");
  if (attributionGap) gaps.add(attributionGap);
  if (confirmation && evaluated.some((row) => pairsById.get(row.pairId)?.preference))
    gaps.add("独立确认只适用于有确定判分规则的新材料，请单独查看偏好票");
  if (policy.minimumQuality && !quality) gaps.add("最低严格通过率需要可核实的规则判分");
  if (quick) gaps.add("使用冻结的分层留出题确认快筛结果");
  for (const row of evaluated) for (const issue of row.problems) gaps.add(row.stratum + " · " + issue);
  for (const stratum of new Set([...strata, ...pairs.filter((p) => !p.regressionId && !p.choiceRule).map((r) => r.stratum)])) {
    if (!evaluated.some((r) => r.stratum === stratum && r.delta !== null))
      gaps.add(stratum + " · 补测独立" + (policy.requireHoldout ? "留出" : "") + "材料");
  }
  if (sources < policy.minSources) gaps.add("再补 " + (policy.minSources - sources) + " 个可判分的独立来源");
  // An explicitly retained regression remains a gate, even when it came
  // from a public question. Ordinary public references never decide a switch.
  const decisionRows = rows.filter(r => materialKind(pairsById.get(r.pairId)!) !== "public");
  for (const row of decisionRows)
    if (row.critical && row.delta === null && row.problems.length)
      gaps.add(row.stratum + " · 关键题仍待核实");
  const completeQuality =
    !!quality && evaluated.every((r) => r.delta !== null) && sources >= policy.minSources;
  const { belowBaseline, belowCandidate, excessiveLoss } = qualityGates(
    completeQuality ? quality : null,
    policy,
  );
  const candidateHard = decisionRows.filter((r) => r.candidateHard);
  const baselineHard = decisionRows.filter((r) => r.baselineHard);
  let verdict: UpgradeVerdict = "insufficient";
  let reason = "先补足覆盖或运行证据";
  // Legacy reports listed only unverified evaluation rows as deciding IDs.
  // Retain that selection for replay while still surfacing every critical gap.
  let deciding = decisionRows.filter(
    (r) =>
      r.delta === null &&
      ((policy.decisionScope !== undefined && r.critical) ||
        countsForDecision(pairsById.get(r.pairId)!, policy.requireHoldout)),
  );
  let influence: UpgradeScenarioReport["influence"] = "unverified";
  if ((candidateHard.length || belowCandidate) && (baselineHard.length || belowBaseline)) {
    influence = "hard";
    verdict = "both-fail";
    reason = "两个配置各自触发了本场景的硬门槛";
    deciding = decisionRows.filter(
      (r) =>
        r.baselineHard ||
        r.candidateHard ||
        ((belowBaseline || belowCandidate) && !r.human && r.outcome !== "tied" && r.outcome !== "unknown"),
    );
  } else if (candidateHard.length) {
    // If baseline evidence is itself absent, the candidate failure does not establish that baseline meets the gate.
    const established =
      !belowBaseline &&
      decisionRows.every((r) => !r.critical || r.delta !== null || r.candidateHard) &&
      candidateHard.every((r) => {
        const p = pairsById.get(r.pairId)!;
        return (
          p.baselineVerified &&
          p.baseline?.ok &&
          !p.baseline?.skipped &&
          !r.baselineHard &&
          (r.delta !== null ||
            (policy.maxMemoryGiB !== null &&
              positive(p.baseline.runtimeEvidence?.mlxPeakBytes) &&
              p.baseline.runtimeEvidence!.mlxPeakBytes! <= policy.maxMemoryGiB * 1024 ** 3 &&
              isBenchmarkOutOfMemory(p.candidate?.warning)))
        );
      });
    verdict = established ? "retain" : "insufficient";
    reason = established ? "候选触发硬门槛，保留当前配置" : "候选触发硬门槛，基线的对照证据仍有缺口";
    deciding = candidateHard;
    influence = "hard";
  } else if (evaluated.length && evaluated.every((row) => row.outcome === "both-failed") && gaps.size === 0) {
    verdict = "both-fail";
    reason = "所有纳入判定的答卷，两边均未通过或本人均不接受";
    deciding = evaluated;
    influence = "hard";
  } else if (score !== null && gaps.size === 0) {
    if (belowCandidate || (excessiveLoss && comparison.verdict !== "insufficient")) {
      verdict = baselineHard.length || belowBaseline ? "insufficient" : "retain";
      reason = belowCandidate
        ? "候选未达到本批新材料的严格通过率底线"
        : "候选在新材料上的质量退步超过允许范围";
      if (verdict === "insufficient") reason += "。当前配置也有已证实的硬性失败，暂时无法推荐任一配置";
      deciding = [
        ...baselineHard,
        ...evaluated.filter(
          (r) => !r.human && (r.outcome === "regressed" || (belowCandidate && r.outcome === "both-failed")),
        ),
      ];
      influence = "quality";
    } else if (confirmation && comparison.verdict === "insufficient") {
      reason = "独立来源的差异区间仍跨过换用门槛，无法确认后续任务也会改善";
      gaps.add("保留本次结果。如需继续验证，请另备未参与选优的独立材料并重新冻结计划");
      if (baselineHard.length || belowBaseline) reason += "。当前配置也未通过硬性要求";
    } else if (baselineHard.length || belowBaseline) {
      verdict = confirmation && comparison.verdict !== "replace" ? "insufficient" : "replace";
      reason =
        verdict === "replace"
          ? "当前配置不达标，候选通过关键要求、质量底线和覆盖检查"
          : "当前配置不达标，候选也未能确认所需改善";
      influence = "hard";
      deciding = baselineHard.length
        ? baselineHard
        : evaluated.filter((r) => !r.human && (r.outcome === "improved" || r.outcome === "both-failed"));
    } else {
      verdict = comparison.verdict;
      reason = verdict === "replace" ? weighted ? "按预设语言权重计算的改善达到换用幅度" : "来源等权改善达到预设幅度" : "已测差异未达到预设的换用幅度";
      deciding = comparison.representatives;
      influence = comparison.pivotal ? "pivotal" : "representative";
      if (comparison.pivotal) reason += "。去掉标出的任一完整来源，换用判断都会翻转";
      else if (coverageDependencies) reason += "。去掉部分来源后会缺少覆盖，代表题只说明差异";
      else if (deciding.length && !weighted) reason += "。列出贡献最大的来源代表题";
    }
  } else if (baselineHard.length) {
    reason = "当前配置已有硬性失败，候选是否达标仍需补证";
    deciding = [...baselineHard, ...deciding];
  }
  const regressions = pairs.filter((p) => p.regressionId);
  const rowById = new Map(rows.map((row) => [row.pairId, row]));
  function countVerifiedRegression(pass: boolean) {
    return regressions.filter((p) => {
      const row = rowById.get(p.id)!;
      return !p.preference && row.outcome !== "unknown" && scored(p.candidate) === pass;
    }).length;
  }
  const regressionPassed = countVerifiedRegression(true);
  const regressionFailed = countVerifiedRegression(false);
  const strict = pairs.filter((p) => !p.preference);
  function countStrict(side: Side) {
    return strict.filter(pair => ruleGrade(pair, side) === "pass").length;
  }
  return {
    scenario,
    ...(languageResults && { languageResults }),
    breakdown: scoreBreakdown(pairs, rows),
    ...(excludedRequired.length && { excludedRequired }),
    verdict,
    reason,
    rows,
    decidingIds: [...new Set(deciding.map((r) => r.pairId))],
    influence,
    coverageDependencies,
    scope: policy.decisionScope ?? "pack",
    quality,
    plannedCalls: pairs.length * 2,
    successfulCalls: pairs.reduce(
      (n, p) =>
        n +
        Number(!!p.baseline?.ok && !p.baseline.skipped) +
        Number(!!p.candidate?.ok && !p.candidate.skipped),
      0,
    ),
    strictPasses: {
      baseline: countStrict("baseline"),
      candidate: countStrict("candidate"),
      plannedPerSide: strict.length,
    },
    pairs: rows.length,
    regressionPairs: regressions.length,
    newHoldoutPairs: pairs.filter((p) => countsForDecision(p,true)).length,
    newHoldoutAnswered: pairs.filter(
      (p) =>
        countsForDecision(p,true) &&
        p.sameCase &&
        p.baseline?.ok &&
        p.candidate?.ok &&
        !p.baseline.skipped &&
        !p.candidate.skipped,
    ).length,
    regressionPassed,
    regressionFailed,
    regressionUnverified: regressions.length - regressionPassed - regressionFailed,
    calls: requestAccounting(pairs.flatMap(pair => [pair.baseline, pair.candidate])).attempted,
    scoredPairs: evaluated.filter((r) => r.delta !== null).length,
    sources,
    reviewed: rows.filter((r) => r.human).length,
    score,
    interval,
    gaps: [...gaps],
    improved: rows.filter((r) => r.outcome === "improved").length,
    tied: rows.filter((r) => r.outcome === "tied").length,
    regressed: rows.filter((r) => r.outcome === "regressed").length,
    rawBothRuleFailures: rows.filter((r) => r.rawBothRuleFailures).length,
    bothFailed: rows.filter((r) => r.outcome === "both-failed").length,
    missing: rows.filter((r) => r.missing).length,
  };
}
export function scenarioPolicy(policy: UpgradePolicy, scene: string): UpgradeSettings {
  return Object.hasOwn(policy.byScenario ?? {}, scene) ? policy.byScenario![scene] : policy;
}
export function buildUpgradeReport(
  input: UpgradeReportInput,
  policyInput: UpgradePolicy,
  votes: UpgradeVote[],
): UpgradeReport {
  return prepareUpgradeReview(input).report(policyInput, votes);
}

// Keep the verified pairs local to this immutable report snapshot. Editing a vote
// or trying a different policy must not reparse every stored answer.
export function prepareUpgradeReview(input: UpgradeReportInput) {
  const pairs = buildUpgradePairs(input);
  const order = new Map(input.log.personalCaseSnapshot?.map((item, index) => [item.caseId, index]));
  const ordered = pairs.slice().sort(
    (a, b) => (order.get(a.caseId) ?? Infinity) - (order.get(b.caseId) ?? Infinity) || a.round - b.round,
  );
  return { pairs, report: (policy: UpgradePolicy, votes: UpgradeVote[]) =>
    assembleReport(input, ordered, parseUpgradePolicy(policy), votes),
    preview: (scenario: string, settings: UpgradeDecisionSettings, votes: UpgradeVote[]) => {
      // Only the requested scenario is recomputed. Preserve source order,
      // exclusions, provenance and every guard used by the saved verdict.
      const result = assembleReport(input, ordered, parseSettings(settings), votes, scenario).scenarios[0];
      if (!result) throw Error("unknown scenario");
      return result;
    } };
}

function assembleReport(input: UpgradeReportInput, ordered: UpgradePair[], policy: UpgradePolicy, votes: UpgradeVote[], only?: string): UpgradeReport {
  const byScenario = new Map<string, UpgradePair[]>();
  for (const p of ordered) {
    const group = byScenario.get(p.scenario) || [];
    group.push(p);
    byScenario.set(p.scenario, group);
  }
  for (const lang of input.requiredLanguages ?? [])
    if (!byScenario.has(lang.scenario)) byScenario.set(lang.scenario, []);
  for (const stratum of input.requiredStrata ?? [])
    if (!byScenario.has(stratum.scenario)) byScenario.set(stratum.scenario, []);
  for (const task of input.excludedRequired ?? [])
    if (!byScenario.has(task.scenario)) byScenario.set(task.scenario, []);
  const byId = new Map(votes.map((v) => [v.pairId, v]));
  const publicScenes = new Set([...input.cases, ...input.log.personalCaseSnapshot??[]].filter(c=>c.choiceRule).map(c=>c.scenario));
  return {
    version: 1,
    policy,
    scenarios: [...byScenario].filter(([name]) => only === undefined || only === name).map(([scene, rows]) => {
      const result = evaluateScenario(
        scene,
        rows,
        scenarioPolicy(policy, scene),
        byId,
        (input.requiredStrata ?? []).filter((s) => s.scenario === scene).map((s) => s.stratum),
        (input.excludedRequired ?? []).filter(task => task.scenario === scene).map(task => task.caseId),
        input.mode === "quick",
        input.changeKind === "quantization" &&
          input.log.results.some(
            (g) => !/@(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(g.modelIdentity?.repository ?? ""),
          )
          ? "基座仓库没有固定到同一修订，仅显示配置实测，暂不可归因于量化"
          : loraAttributionGap(input, rows, scenarioPolicy(policy, scene)),
        (input.requiredLanguages ?? []).filter(row => row.scenario === scene),
      );
      if (!publicScenes.has(scene) || rows.some(row => materialKind(row)!=="public" && row.sameCase)) return result;
      return {...result, verdict: "insufficient" as const,
        reason: "公开题展示当前题单的表现。请用自己的任务确认能否换用。",
        decidingIds: [], influence: "unverified" as const};
    }),
  };
}
