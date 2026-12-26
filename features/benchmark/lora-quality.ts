import { PERSONAL_JSON_EVALUATOR_VERSION, rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample, BenchmarkModelIdentity, PersonalJsonCheck, PersonalJsonRule } from "@/lib/agent/types";
import { taskLanguages, verifiedChoicePair } from "./decision-insights";
import type { UpgradeDecisionSettings, UpgradePair, UpgradeReportInput } from "./upgrade-report";

type Side = "baseline" | "candidate";
type Outcome = boolean | null;
type Answer = { parse: Outcome; types: Outcome; format: Outcome; value: Outcome; strict: Outcome; note: string };
const unknown = (note: string): Answer => ({ parse: null, types: null, format: null, value: null, strict: null, note });

function outcome(checks: PersonalJsonCheck[]): Outcome {
  if (checks.some(c => c.status === "fail")) return false;
  return checks.length && checks.every(c => c.status === "pass") ? true : null;
}

function diagnose(sample: AgentBenchmarkSample | undefined, verified: boolean, rule?: PersonalJsonRule): Answer {
  if (!sample || sample.dispatched === false || sample.skipped || !sample.ok) return unknown("没有成功完成的答卷");
  if (sample.finishReason === "length" || sample.finishReason === "max_tokens")
    return unknown("已达到输出上限，无法确认完整答卷");
  if (!verified) return unknown("这份答卷的配置或题目待核对");
  const saved = sample.evaluation;
  if (!rule || saved?.evaluatorId !== "personal-json" || saved.evaluatorVersion !== PERSONAL_JSON_EVALUATOR_VERSION ||
      saved.configId !== sample.itemId || saved.status !== "scored" || typeof sample.passed !== "boolean")
    return unknown("缺少同版本的逐题判分");
  // Reuse the frozen rule and the real scorer, including nested values, decimal
  // tolerances and duplicate JSON keys. Never extract an amount from prose.
  const replay = rescorePersonalAnswer(sample, rule, saved.configId);
  if (replay.evaluation?.status !== "scored" || replay.passed !== sample.passed)
    return unknown("原答不完整或复算与原判分不符");
  return describeLoraAnswer(replay.evaluation.checks ?? [], sample.passed);
}

/** Keep parsing, type checks and business values separate, including uncheckable values. */
export function describeLoraAnswer(checks: PersonalJsonCheck[], strict: Outcome): Answer {
  const parse = outcome(checks.filter(c => c.kind === "parse"));
  const types = outcome(checks.filter(c => c.kind === "type"));
  const business = checks.filter(c => c.kind === "value" || c.kind === "amount");
  const format = outcome(checks.filter(c => c.kind !== "value" && c.kind !== "amount"));
  const value = outcome(business);
  const failure = checks.find(c => c.status === "fail");
  const note = failure
    ? (failure.differencePath ?? failure.key ?? (failure.kind === "parse" ? "JSON" : "字段集合")) +
      " · 预期 " + failure.expected + "，实际 " + (failure.actual ?? "缺失")
    : !business.length ? "只设置了格式规则" : value === null ? "业务值待核对" : "业务值和格式均通过";
  return { parse, types, format, value, strict, note };
}

const quant = (s?: string | null) => s?.trim().toUpperCase().replace(/[\s_-]+/g, "");
const digest = (s?: string | null) => !!s && /^[a-f0-9]{64}$/i.test(s);
function confirmedAdapter(identity: BenchmarkModelIdentity, sample?: AgentBenchmarkSample) {
  const e = sample?.runtimeEvidence;
  if (!identity.adapterId) return !identity.adapterDigest && e?.actualAdapterId === null && e.actualAdapterDigest == null;
  return digest(identity.adapterDigest) && identity.adapterId === e?.actualAdapterId &&
    identity.adapterDigest === e.actualAdapterDigest;
}

export function loraControls(input: UpgradeReportInput, pairs: UpgradePair[]) {
  const identity = (id: string) => {
    const entries = input.log.results.filter(g => g.targetId === id);
    return entries.length === 1 ? entries[0].modelIdentity : undefined;
  };
  const a = identity(input.baselineId), b = identity(input.candidateId);
  const problems = new Set<string>();
  const ta = input.loraTemplates?.baseline, tb = input.loraTemplates?.candidate;
  const template = !digest(ta) || !digest(tb) ? "未知" : ta === tb ? "一致" : "不一致";
  if (template === "不一致") problems.add("模板文件不同");
  if (!a?.repository?.trim() || a.repository !== b?.repository || !a.artifactRevision ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(a.artifactRevision) || a.artifactRevision !== b.artifactRevision)
    problems.add("同一基座及修订未核实");
  if (!a?.provider || a.provider !== b?.provider) problems.add("推理服务不同或未知");
  if (!a || !b || (a.adapterDigest ?? null) === (b.adapterDigest ?? null))
    problems.add("没有两份不同的挂载配置");
  const fingerprints = new Set<string>();
  const observedTemplates = new Set<string>();
  for (const pair of pairs) {
    const x = pair.baseline?.runtimeEvidence, y = pair.candidate?.runtimeEvidence;
    if (x?.templateSha256 !== undefined || y?.templateSha256 !== undefined) {
      if (!digest(x?.templateSha256) || x?.templateSha256 !== y?.templateSha256)
        problems.add("两侧实际模板不同或仅有一侧可核实");
      else observedTemplates.add(x!.templateSha256!);
    }
    if (x?.actualOutputBudget !== y?.actualOutputBudget)
      problems.add("输出上限不同或仅有一侧可核实");
    if (!x?.actualArtifactRevision || x.actualArtifactRevision !== a?.artifactRevision ||
        y?.actualArtifactRevision !== b?.artifactRevision)
      problems.add("实际基座与冻结修订不一致");
    if (!a || !b || !confirmedAdapter(a, pair.baseline) || !confirmedAdapter(b, pair.candidate))
      problems.add("实际挂载或适配器摘要未核实");
    if (!quant(x?.actualQuantization) || quant(x?.actualQuantization) !== quant(y?.actualQuantization) ||
        quant(x?.actualQuantization) !== quant(a?.quantization) || quant(y?.actualQuantization) !== quant(b?.quantization))
      problems.add("实际量化不同或未知");
    if (!x?.runtimeFingerprint || x.runtimeFingerprint !== y?.runtimeFingerprint)
      problems.add("运行环境不同或未知");
    else fingerprints.add(x.runtimeFingerprint);
    if (x?.inputTokens !== y?.inputTokens) problems.add("同一题的实际输入长度不同");
    if (!pair.baselineVerified || !pair.candidateVerified || pair.problems.length)
      problems.add(pair.problems[0] ?? "答卷身份未核实");
  }
  if (observedTemplates.size > 1) problems.add("运行期间实际模板变化");
  if (fingerprints.size > 1) problems.add("运行期间引擎指纹变化");
  const label = (m?: BenchmarkModelIdentity) => !m ? "未知" : !m.adapterId ? "基座" :
    "LoRA " + (digest(m.adapterDigest) ? m.adapterDigest!.slice(0, 10) : "摘要未知");
  return { template, problems: [...problems], baseline: label(a), candidate: label(b) };
}

type ChoiceCounts = { planned: number; improved: number; regressed: number; bothPassed: number; bothFailed: number; unknown: number };

// Public translations diagnose language-specific risk. They never count as
// private business fields, or multiply a passage by the number of its translations.
function inspectChoices(input: UpgradeReportInput, pairs: UpgradePair[]) {
  const languages = taskLanguages(input);
  const byShard = new Map<string, ChoiceCounts>();
  const sources = new Set<string>();
  const seen = new Set<string>();
  let unassigned = 0;
  let regressions = 0;
  for (const pair of pairs) {
    if (pair.regressionId) { regressions++; continue; }
    const language = languages.get(pair.caseId);
    if (!language) { unassigned++; continue; }
    const shardId = language.shard.id;
    const group = byShard.get(shardId) ?? { planned:0, improved:0, regressed:0, bothPassed:0, bothFailed:0, unknown:0 };
    byShard.set(shardId,group);
    group.planned++;
    const key = JSON.stringify([shardId,language.itemKey,pair.round]);
    if (seen.has(key) || !verifiedChoicePair(pair, language)) { group.unknown++; continue; }
    seen.add(key);
    sources.add(language.source);
    if (pair.baseline?.passed) {
      if (pair.candidate?.passed) group.bothPassed++;
      else group.regressed++;
    } else if (pair.candidate?.passed) group.improved++;
    else group.bothFailed++;
  }
  return { languages: Array.from(byShard, ([shardId, counts]) => ({shardId,...counts})),
    sources:sources.size, planned:pairs.length, regressions, unassigned };
}

export function inspectLoraQuality(input: UpgradeReportInput, pairs: UpgradePair[]) {
  const conditions = loraControls(input, pairs);
  const choiceIds = new Set([...input.cases, ...input.log.personalCaseSnapshot ?? []].filter(c => c.choiceRule).map(c => c.caseId));
  const choices = inspectChoices(input, pairs.filter(pair => choiceIds.has(pair.caseId)));
  const rules = new Map(input.log.personalCaseSnapshot?.map(c => [c.caseId, c.jsonRule]));
  const rows = pairs.filter(p => !p.preference && !choiceIds.has(p.caseId)).map(pair => {
    const rule = rules.get(pair.caseId);
    return {
      pair,
      baseline: diagnose(pair.baseline, pair.baselineVerified, rule),
      candidate: diagnose(pair.candidate, pair.candidateVerified, rule),
      checksValues: !!rule?.fields.some(f => f.amount || "equals" in f),
    };
  });
  function count(side: Side) {
    const passing = (key: "format" | "value" | "strict") => rows.filter(r => r[side][key] === true).length;
    return {
      format: passing("format"), value: passing("value"), strict: passing("strict"),
      unknownValue: rows.filter(r => r[side].value === null).length,
      unknownStrict: rows.filter(r => r[side].strict === null).length,
    };
  }
  return {
    ...conditions, rows, choices, baselineCounts: count("baseline"), candidateCounts: count("candidate"),
    sources: new Set(rows.map(r => r.pair.sourceGroupId)).size,
    holdoutSources: new Set(rows.filter(r => r.pair.holdout && !r.pair.regressionId).map(r => r.pair.sourceGroupId)).size,
    regressions: rows.filter(r => r.pair.regressionId).length,
    wrongValue: rows.filter(r => r.candidate.format && r.candidate.value === false).length,
  };
}

/** Apply to one scenario only. Preserve v1 archives without a decision scope. */
export function loraAttributionGap(input: UpgradeReportInput, pairs: UpgradePair[], policy: UpgradeDecisionSettings) {
  if (input.changeKind !== "lora" || !policy.decisionScope) return null;
  const choiceIds = new Set([...input.cases, ...input.log.personalCaseSnapshot ?? []].filter(c => c.choiceRule).map(c => c.caseId));
  if (pairs.some(pair => choiceIds.has(pair.caseId)))
    return "公开选择题只用于检查各语言的表现，请另用独立私题验证 LoRA 收益";
  const eligible = pairs.filter(p => !p.regressionId && (!policy.requireHoldout || p.holdout));
  if (!eligible.length) return null;
  const result = inspectLoraQuality(input, eligible);
  if (result.problems.length) return "无法单独归因于 LoRA。请核对" + result.problems[0];
  const { rows } = result;
  if (!rows.length) return null; // Preference-only scenes use blind review.
  if (rows.some(r => !r.checksValues)) return "存在只检查格式的题，请补充预期业务值后再比较 LoRA";
  if (rows.some(r => r.candidate.strict === null || r.baseline.strict === null))
    return "缺少可按相同规则复算的完整原答，请核对 LoRA 两侧的逐题结果";
  if (!rows.some(r => r.candidate.value === true) && rows.some(r => r.candidate.format === true))
    return "候选只通过格式检查，没有一题业务值已确认正确";
  const gains = rows.filter(r => r.candidate.strict && !r.baseline.strict);
  if (gains.length && gains.every(r => r.baseline.value === true))
    return "候选仅修复了格式，未增加业务值正确的样本，请单独核对格式要求";
  if (!gains.length && policy.maxQualityLoss === undefined &&
      (policy.latencyWeight > 0 || policy.maxLatencyMs !== null || policy.maxMemoryGiB !== null))
    return "若仅凭速度或内存收益换用 LoRA，须先设定可接受的质量退让，再比较实测收益";
  return null;
}
