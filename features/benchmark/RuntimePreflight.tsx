"use client";

import React, { useMemo } from "react";
import type { AgentBenchmarkSample, AgentTarget } from "@/lib/agent/types";
import type { UpgradePlan } from "./upgrade-planner";
import { buildUpgradePairs, conflictsWithPlan, observedAsRequested, outputAvailable } from "./upgrade-report";
import { reportInput, type UpgradeDetail, type UpgradeSettings } from "./upgrade-session";

type Props = {
  plan: UpgradePlan;
  settings: UpgradeSettings;
  targets?: AgentTarget[];
  detail?: UpgradeDetail;
  isEnglish: boolean;
};

const fields = {
  model: ["模型标识", "model ID"],
  context: ["实际上下文", "context window"],
  thinking: ["思考模式", "thinking mode"],
  tokens: ["输入 token 数", "input token count"],
  quantization: ["量化", "quantization"],
  revision: ["制品版本", "artifact revision"],
  adapter: ["LoRA 加载状态与校验值", "LoRA status and checksum"],
  mismatch: ["与计划不符或身份无法确认", "plan mismatch or unverified identity"],
} as const;

function runtimeSummary(detail?: UpgradeDetail) {
  const stage = detail?.session.jobs.evaluation ? "evaluation" : "pilot";
  const job = detail?.session.jobs[stage];
  const log = detail?.[stage];
  if (!detail || !job || job.status === "running" || !log?.runId || log.runId !== job.runId) return null;
  const { session } = detail;
  const { plan, identities, settings } = session;
  let answers = 0;
  let verified = 0;
  let reused = 0;
  const gaps = [new Set<keyof typeof fields>(), new Set<keyof typeof fields>()];
  function count(side: number, sample: AgentBenchmarkSample | undefined, matches: boolean) {
    if (!sample || sample.dispatched === false || !outputAvailable(sample)) return;
    answers++;
    if (sample.resumedFromCheckpoint) reused++;
    const expected = identities[side];
    const ev = sample.runtimeEvidence;
    const missing: (keyof typeof fields)[] = [];
    if (!ev?.actualModel) missing.push("model");
    if (!ev?.effectiveContextWindow) missing.push("context");
    if (!ev?.effectiveThinkingMode) missing.push("thinking");
    if (!ev?.inputTokens) missing.push("tokens");
    if ((expected.quantization || settings.changeKind === "quantization") && !ev?.actualQuantization)
      missing.push("quantization");
    if ((expected.artifactRevision || settings.changeKind !== "model") && !ev?.actualArtifactRevision)
      missing.push("revision");
    if ((settings.changeKind === "lora" || expected.adapterId) &&
        (ev?.actualAdapterId === undefined || (expected.adapterId && !ev.actualAdapterDigest)))
      missing.push("adapter");
    if (missing.length) missing.forEach(key => gaps[side].add(key));
    else if (!matches || sample.outputBudgetTokens !== settings.maxTokens ||
      ev?.effectiveContextWindow !== settings.contextWindow || ev.effectiveThinkingMode !== settings.thinkingMode ||
      (settings.changeKind === "lora" && ev.actualAdapterId !== (expected.adapterId ?? null)))
      gaps[side].add("mismatch");
    else verified++;
  }

  if (stage === "pilot") {
    // The pilot is a single synthetic case per side, independent of the frozen task pack.
    [plan.baselineId, plan.candidateId].forEach((id, side) => {
      const groups = log.results.filter(g => g.targetId === id);
      if (groups.length !== 1 || groups[0].samples.length !== 1) return;
      const group = groups[0];
      const sample = group.samples[0];
      if (sample.run !== 1 || (log.personalCaseSnapshot && (log.personalCaseSnapshot.length !== 1 ||
        log.personalCaseSnapshot[0].itemId !== sample.itemId || log.personalCaseSnapshot[0].caseId !== "timing-probe"))) return;
      count(side, sample, !!identities[side].variantKey &&
        !conflictsWithPlan({ identities, maxTokens: settings.maxTokens }, side, group, sample) &&
        group.modelIdentity?.variantKey === identities[side].variantKey && observedAsRequested(group, sample));
    });
  } else {
    for (const pair of buildUpgradePairs(reportInput(session, log))) {
      count(0, pair.baseline, pair.baselineVerified);
      count(1, pair.candidate, pair.candidateVerified);
    }
  }
  return { answers, verified, reused, gaps: gaps.map(row => [...row]) };
}

export function RuntimePreflight({ plan, settings, targets, detail, isEnglish }: Props) {
  const t = (zh: string, en: string) => isEnglish ? en : zh;
  const summary = useMemo(() => runtimeSummary(detail), [detail]);
  const stage = detail?.session.jobs.evaluation ? "evaluation" : "pilot";
  const job = detail?.session.jobs[stage];
  const expected = stage === "pilot" ? 2 : plan.totalCalls;
  const catalog = [plan.baselineId, plan.candidateId].map((id, side) => {
    const target = targets?.find(target => target.id === id);
    const frozen = detail?.session.identities[side];
    return {
      id,
      label: frozen?.requestedModel || target?.label || t("未找到", "Unavailable"),
      quantization: frozen?.quantization || target?.quantizationLabel,
      revision: frozen?.artifactRevision || target?.artifactRevision,
      managed: target ? target.runtimeOwnership === "user-managed" : id.startsWith("user-endpoint-"),
    };
  });
  const managed = catalog.some(row => row.managed);
  const incomplete = summary && summary.answers < expected;
  const hasGaps = summary?.gaps.some(row => row.length > 0);
  return (
    <section aria-label={t("配置核实", "Runtime checks")} className="min-w-0 space-y-2 rounded-xl border border-white/10 px-4 py-3 text-sm text-slate-300">
      <p className="font-medium text-slate-100" role="status">
        {job ? <>
          {stage === "pilot" ? t("试跑", "Pilot") : t("正式评测", "Evaluation")} · {" "}
          {summary ? t(`完整回答 ${summary.answers} 份 · 已核实 ${summary.verified} 份运行配置`,
            `${summary.answers} complete answer${summary.answers === 1 ? "" : "s"} · ${summary.verified} verified against runtime details`)
            : job.status === "running" ? t("等待本次回答", "Waiting for answers")
            : t("没有匹配本次运行的记录", "No matching run record")}
        </> : t("目录可见 · 尚未实测", "Catalog listed · No inference yet")}
      </p>
      {!job && <p>{t("可先试跑内置题，额外调用 2 次。正式评测计划调用 " + plan.totalCalls + " 次，确认后才发送。",
        `An optional pilot uses a built-in task (2 extra calls). The evaluation plans ${plan.totalCalls} calls. Each run starts only on confirmation.`)}</p>}
      {!!summary?.reused && <p>{t(`其中 ${summary.reused} 份来自已核实的断点，不增加推理次数。`,
        `Includes ${summary.reused} reused from a checkpoint, with no additional requests.`)}</p>}
      {incomplete && <p className="text-amber-200">{t(`计划 ${expected} 份。检查遗漏、失败或截断的回答。`,
        `Expected ${expected} answers. Check for missing, failed or truncated calls.`)}</p>}
      {summary?.gaps.map((row, i) => row.length > 0 && (
        <p key={i} className="text-amber-200">
          {i ? t("候选", "Candidate") : t("当前", "Baseline")} · {t("仍需核实", "Check")} · {row.map(key => fields[key][isEnglish ? 1 : 0]).join(t("、", ", "))}
        </p>
      ))}
      {!job && <p>{t("待实测 · 实际模型、输入 token 数、上下文和思考模式。",
        "Check at run time · Model ID, input token count, context window and thinking mode.")}</p>}
      {(!job || hasGaps) && <p>{t(
        "关键字段缺失或不符时仍可查看回答，无法做严格对照。",
        "Missing or conflicting fields limit strict comparisons. Answers remain available.")}</p>}
      {managed && <p>{t("兼容接口不提供模板摘要、LoRA 校验值和峰值内存。请在服务端核对上下文与思考模式。",
        "This connector cannot report the template hash, LoRA checksum or peak memory. Check context and thinking mode on the server.")}</p>}
      {settings.changeKind !== "model" && <p>{settings.changeKind === "quantization"
        ? t("判断量化影响还需核实相同基座、不同量化和制品版本。", "To isolate quantization, verify a shared base and distinct quantizations and revisions.")
        : t("判断 LoRA 影响还需核实同一基座、实际适配器和模板。", "To isolate LoRA, verify the same base, the loaded adapters and the template.")}</p>}
      <details>
        <summary className="cursor-pointer text-cyan-200">{t("已知配置与请求参数", "Catalog and requested settings")}</summary>
        {catalog.map((row, i) => <p className="mt-2 break-all" key={row.id}>
          {i ? t("候选", "Candidate") : t("当前", "Baseline")} · <bdi>{row.label}</bdi>
          {row.quantization && <> · {row.quantization}</>}
          {row.revision && <> · {row.revision.slice(0, 12)}</>}
        </p>)}
        <p className="mt-2">{t("计划上下文", "Planned context")} {settings.contextWindow} · {t("输出上限", "Output limit")} {settings.maxTokens} · {" "}
          {settings.thinkingMode === "thinking" ? t("思考", "Thinking") : t("标准", "Standard")}</p>
        <p className="mt-2 text-xs text-slate-400">{t("目录与计划无法证明实际加载情况。配置核实按每份回答统计，换模建议见正式报告。",
          "Catalog settings do not prove what ran. Checks apply to individual answers. See the evaluation report for the decision.")}</p>
      </details>
    </section>
  );
}
