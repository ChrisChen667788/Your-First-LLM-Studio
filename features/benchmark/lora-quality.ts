import { PERSONAL_JSON_EVALUATOR_VERSION, rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample, BenchmarkModelIdentity, PersonalJsonCheck, PersonalJsonRule } from "@/lib/agent/types";
import type { UpgradeDecisionSettings, UpgradePair, UpgradeReportInput } from "./upgrade-report";

type Side = "baseline" | "candidate";
type Outcome = boolean | null;
type Answer = { format: Outcome; value: Outcome; strict: Outcome; note: string };
const unknown = (note: string): Answer => ({ format: null, value: null, strict: null, note });

function outcome(checks: PersonalJsonCheck[]): Outcome {
  if (checks.some(c => c.status === "fail")) return false;
  return checks.length && checks.every(c => c.status === "pass") ? true : null;
}

function diagnose(sample: AgentBenchmarkSample | undefined, verified: boolean, rule?: PersonalJsonRule): Answer {
  if (!sample || sample.skipped || !sample.ok) return unknown("没有成功完成的答卷");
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
  const checks = replay.evaluation.checks ?? [];
  const business = checks.filter(c => c.kind === "value" || c.kind === "amount");
  const format = outcome(checks.filter(c => c.kind !== "value" && c.kind !== "amount"));
  const value = outcome(business);
  const failure = checks.find(c => c.status === "fail");
  const note = failure
    ? (failure.differencePath ?? failure.key ?? (failure.kind === "parse" ? "JSON" : "字段集合")) +
      " · 预期 " + failure.expected + "，实际 " + (failure.actual ?? "缺失")
    : !business.length ? "只设置了格式规则" : value === null ? "业务值待核对" : "业务值和格式均通过";
  return { format, value, strict: sample.passed, note };
}

const quant = (s?: string | null) => s?.trim().toUpperCase().replace(/[\s_-]+/g, "");
const digest = (s?: string | null) => !!s && /^[a-f0-9]{64}$/i.test(s);
function confirmedAdapter(identity: BenchmarkModelIdentity, sample?: AgentBenchmarkSample) {
  const e = sample?.runtimeEvidence;
  if (!identity.adapterId) return !identity.adapterDigest && e?.actualAdapterId === null && e.actualAdapterDigest == null;
  return digest(identity.adapterDigest) && identity.adapterId === e?.actualAdapterId &&
    identity.adapterDigest === e.actualAdapterDigest;
}

function controls(input: UpgradeReportInput, pairs: UpgradePair[]) {
  const identity = (id: string) => {
    const entries = input.log.results.filter(g => g.targetId === id);
    return entries.length === 1 ? entries[0].modelIdentity : undefined;
  };
  const a = identity(input.baselineId), b = identity(input.candidateId);
  const problems = new Set<string>();
  const ta = input.loraTemplates?.baseline, tb = input.loraTemplates?.candidate;
  const template = !digest(ta) || !digest(tb) ? "未知" : ta === tb ? "一致" : "不一致";
  if (template === "不一致") problems.add("模板文件不同");
  if (!a?.repository || a.repository !== b?.repository || !a.artifactRevision || a.artifactRevision !== b.artifactRevision)
    problems.add("同一基座及修订未核实");
  if (!a?.provider || a.provider !== b?.provider) problems.add("推理服务不同或未知");
  if (!a || !b || (a.adapterDigest ?? null) === (b.adapterDigest ?? null))
    problems.add("没有两份不同的挂载配置");
  const fingerprints = new Set<string>();
  for (const pair of pairs) {
    const x = pair.baseline?.runtimeEvidence, y = pair.candidate?.runtimeEvidence;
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
  if (fingerprints.size > 1) problems.add("运行期间引擎指纹变化");
  const label = (m?: BenchmarkModelIdentity) => !m ? "未知" : !m.adapterId ? "基座" :
    "LoRA " + (digest(m.adapterDigest) ? m.adapterDigest!.slice(0, 10) : "摘要未知");
  return { template, problems: [...problems], baseline: label(a), candidate: label(b) };
}

export function inspectLoraQuality(input: UpgradeReportInput, pairs: UpgradePair[]) {
  const conditions = controls(input, pairs);
  const rules = new Map(input.log.personalCaseSnapshot?.map(c => [c.caseId, c.jsonRule]));
  const rows = pairs.filter(p => !p.preference).map(pair => {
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
    ...conditions, rows, baselineCounts: count("baseline"), candidateCounts: count("candidate"),
    sources: new Set(rows.map(r => r.pair.sourceGroupId)).size,
    wrongValue: rows.filter(r => r.candidate.format && r.candidate.value === false).length,
  };
}

/** Apply to one scenario only. Preserve v1 archives without a decision scope. */
export function loraAttributionGap(input: UpgradeReportInput, pairs: UpgradePair[], policy: UpgradeDecisionSettings) {
  if (input.changeKind !== "lora" || !policy.decisionScope) return null;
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
