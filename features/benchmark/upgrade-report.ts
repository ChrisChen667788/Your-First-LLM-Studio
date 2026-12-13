import { ruleGrade } from "./upgrade-accounting";
import { loraAttributionGap } from "./lora-quality";
import { citationDiagnosis } from "./long-context";
import { isBenchmarkOutOfMemory } from "./upgrade-performance";
import { compareSources, qualityGates, summarizeSources } from "./upgrade-decision";

import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type {
  AgentBenchmarkResult,
  AgentBenchmarkSample,
  BenchmarkPersonalCase,
  PersonalJsonCheck,
} from "@/lib/agent/types";

export type UpgradeReportCase = {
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
export type UpgradeVote = { pairId: string; choice: UpgradeChoice; reason: string };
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
function outputAvailable(s?: AgentBenchmarkSample) {
  return Boolean(
    s?.ok &&
    !s.skipped &&
    !s.outputTruncated &&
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

function observedAsRequested(group?: AgentBenchmarkResult, sample?: AgentBenchmarkSample) {
  const identity = group?.modelIdentity;
  const evidence = sample?.runtimeEvidence;
  return !!(
    identity &&
    evidence &&
    sample?.ok &&
    !sample.skipped &&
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
function conditionProblems(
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
  if (left.skipped || right.skipped) reasons.push("存在跳过的调用");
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
  const adapterA = evidenceA?.actualAdapterId ?? input.actualAdapters?.baseline;
  const adapterB = evidenceB?.actualAdapterId ?? input.actualAdapters?.candidate;
  const leftAdapter = evidenceA?.actualAdapterId === null ? null : adapterA;
  const rightAdapter = evidenceB?.actualAdapterId === null ? null : adapterB;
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
export function buildUpgradePairs(input: UpgradeReportInput): UpgradePair[] {
  const { log } = input;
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
      !duplicates.has(c.caseId) &&
      snapshot?.item.prompt === c.prompt &&
      snapshot.item.scenario === c.scenario &&
      snapshot.item.sourceGroupId === c.sourceGroupId &&
      snapshot.item.contextProbe === c.contextProbe &&
      input.runs === log.runs;
    return Array.from({ length: input.runs }, (_, i) => {
      const key = snapshot && JSON.stringify([snapshot.item.itemId, snapshot.index * log.runs + i + 1]);
      const a = (key && base.get(key)) || undefined,
        b = (key && candidate.get(key)) || undefined;
      const preference = !snapshot?.item.jsonRule;
      const problems = conditionProblems(input, baseGroup, candidateGroup, a, b);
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
      if (!matches) problems.unshift("题面、来源、场景或轮次与冻结清单不符");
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
        baseline: a,
        candidate: b,
        problems,
        sameCase: matches,
        baseBound: Boolean(matches && bound(baseGroup, input.baselineVariantKey)),
        candidateBound: Boolean(matches && bound(candidateGroup, input.candidateVariantKey)),
        baselineVerified: Boolean(
          matches && bound(baseGroup, input.baselineVariantKey) && observedAsRequested(baseGroup, a),
        ),
        candidateVerified: Boolean(
          matches &&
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
  const choices = ["baseline", "candidate", "tie", "both-bad", "skip"];
  if (
    typeof value.pairId !== "string" ||
    !buildUpgradePairs(input).some((p) => p.id === value.pairId && p.canVote) ||
    typeof value.choice !== "string" ||
    !choices.includes(value.choice) ||
    typeof value.reason !== "string" ||
    value.reason.length > 1000
  ) {
    throw new Error("请选择本次运行中可盲评的完整答卷，理由最多 1000 字");
  }
  return { pairId: value.pairId, choice: value.choice as UpgradeChoice, reason: value.reason.trim() };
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
  const human = Boolean(pair.canVote && vote && vote.choice !== "skip");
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
  quick: boolean,
  attributionGap: string | null,
): UpgradeScenarioReport {
  const rows = pairs.map((p) => measure(p, policy, votes.get(p.id)));
  const pairsById = new Map(pairs.map((p) => [p.id, p]));
  const evaluated = rows.filter(
    (row) => !pairsById.get(row.pairId)?.regressionId && (!policy.requireHoldout || row.holdout),
  );
  const summary = summarizeSources(evaluated);
  const comparison = compareSources(summary, policy);
  const { score, quality } = summary;
  const sources = summary.sources.length;
  const { interval, coverageDependencies } = comparison;
  const confirmation = policy.decisionScope === "confirmation";
  const gaps = new Set<string>();
  if (pairs.some((p) => p.preference) && !rows.some((r) => r.human))
    gaps.add("缺本人偏好票，请盲评已保存的完整原答");
  if (attributionGap) gaps.add(attributionGap);
  if (confirmation && evaluated.some((row) => pairsById.get(row.pairId)?.preference))
    gaps.add("独立确认只适用于有确定判分规则的新材料，请单独查看偏好票");
  if (policy.minimumQuality && !quality) gaps.add("最低严格通过率需要可核实的规则判分");
  if (quick) gaps.add("使用冻结的分层留出题确认快筛结果");
  for (const row of evaluated) for (const issue of row.problems) gaps.add(row.stratum + " · " + issue);
  for (const stratum of new Set([...strata, ...pairs.filter((p) => !p.regressionId).map((r) => r.stratum)])) {
    if (!evaluated.some((r) => r.stratum === stratum && r.delta !== null))
      gaps.add(stratum + " · 补测独立" + (policy.requireHoldout ? "留出" : "") + "材料");
  }
  if (sources < policy.minSources) gaps.add("再补 " + (policy.minSources - sources) + " 个可判分的独立来源");
  for (const row of rows)
    if (row.critical && row.delta === null && row.problems.length)
      gaps.add(row.stratum + " · 关键题仍待核实");
  const completeQuality =
    !!quality && evaluated.every((r) => r.delta !== null) && sources >= policy.minSources;
  const { belowBaseline, belowCandidate, excessiveLoss } = qualityGates(
    completeQuality ? quality : null,
    policy,
  );
  const candidateHard = rows.filter((r) => r.candidateHard);
  const baselineHard = rows.filter((r) => r.baselineHard);
  let verdict: UpgradeVerdict = "insufficient";
  let reason = "先补足覆盖或运行证据";
  // Legacy reports listed only unverified evaluation rows as deciding IDs.
  // Retain that selection for replay while still surfacing every critical gap.
  let deciding = rows.filter(
    (r) =>
      r.delta === null &&
      ((policy.decisionScope !== undefined && r.critical) ||
        (!pairsById.get(r.pairId)?.regressionId && (!policy.requireHoldout || r.holdout))),
  );
  let influence: UpgradeScenarioReport["influence"] = "unverified";
  if ((candidateHard.length || belowCandidate) && (baselineHard.length || belowBaseline)) {
    influence = "hard";
    verdict = "both-fail";
    reason = "两个配置各自触发了本场景的硬门槛";
    deciding = rows.filter(
      (r) =>
        r.baselineHard ||
        r.candidateHard ||
        ((belowBaseline || belowCandidate) && !r.human && r.outcome !== "tied" && r.outcome !== "unknown"),
    );
  } else if (candidateHard.length) {
    // If baseline evidence is itself absent, the candidate failure does not establish that baseline meets the gate.
    const established =
      !belowBaseline &&
      rows.every((r) => !r.critical || r.delta !== null || r.candidateHard) &&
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
      reason = verdict === "replace" ? "来源等权改善达到预设幅度" : "已测差异未达到预设的换用幅度";
      deciding = comparison.representatives;
      influence = comparison.pivotal ? "pivotal" : "representative";
      if (comparison.pivotal) reason += "。去掉标出的任一完整来源，换用判断都会翻转";
      else if (coverageDependencies) reason += "。去掉部分来源后会缺少覆盖，代表题只说明差异";
      else if (deciding.length) reason += "。列出贡献最大的来源代表题";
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
    newHoldoutPairs: pairs.filter((p) => !p.regressionId && p.holdout).length,
    newHoldoutAnswered: pairs.filter(
      (p) =>
        !p.regressionId &&
        p.holdout &&
        p.sameCase &&
        p.baseline?.ok &&
        p.candidate?.ok &&
        !p.baseline.skipped &&
        !p.candidate.skipped,
    ).length,
    regressionPassed,
    regressionFailed,
    regressionUnverified: regressions.length - regressionPassed - regressionFailed,
    calls: pairs.reduce(
      (n, p) =>
        n +
        Number(Boolean(p.baseline && !p.baseline.skipped)) +
        Number(Boolean(p.candidate && !p.candidate.skipped)),
      0,
    ),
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
  const policy = parseUpgradePolicy(policyInput);
  const byScenario = new Map<string, UpgradePair[]>();
  const order = new Map(input.log.personalCaseSnapshot?.map((item, index) => [item.caseId, index]));
  const ordered = buildUpgradePairs(input).sort(
    (a, b) => (order.get(a.caseId) ?? Infinity) - (order.get(b.caseId) ?? Infinity) || a.round - b.round,
  );
  for (const p of ordered) {
    const group = byScenario.get(p.scenario) || [];
    group.push(p);
    byScenario.set(p.scenario, group);
  }
  for (const stratum of input.requiredStrata ?? [])
    if (!byScenario.has(stratum.scenario)) byScenario.set(stratum.scenario, []);
  const byId = new Map(votes.map((v) => [v.pairId, v]));
  return {
    version: 1,
    policy,
    scenarios: [...byScenario].map(([scene, rows]) =>
      evaluateScenario(
        scene,
        rows,
        scenarioPolicy(policy, scene),
        byId,
        (input.requiredStrata ?? []).filter((s) => s.scenario === scene).map((s) => s.stratum),
        input.mode === "quick",
        input.changeKind === "quantization" &&
          input.log.results.some(
            (g) => !/@(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(g.modelIdentity?.repository ?? ""),
          )
          ? "基座仓库没有固定到同一修订，仅显示配置实测，暂不可归因于量化"
          : loraAttributionGap(input, rows, scenarioPolicy(policy, scene)),
      ),
    ),
  };
}
