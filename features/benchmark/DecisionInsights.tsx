"use client";

import React, { useMemo, useState } from "react";
import {
  diagnosticSummary, languageInsights, outcomes, reasons,
  type InsightFilter, type Insights, type Translation,
} from "./decision-insights";
import { callState, requestAccounting, sides } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReport } from "./upgrade-report";

const control = "max-w-full rounded-lg border border-white/20 bg-slate-950 px-2 py-1.5 text-sm";
const link = "text-cyan-200 underline underline-offset-4 hover:text-white disabled:text-slate-400";
const ms = (value: number | null) => value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + " ms";

export function LanguageComparison({ pairs, report, languages, en }: {
  pairs: UpgradePair[]; report: UpgradeReport; languages: Map<string, Translation>; en: boolean;
}) {
  const { scores, comparison } = useMemo(() => languageInsights(pairs, report, languages), [pairs, report, languages]);
  const [example, setExample] = useState(0);
  if (!scores.length) return null;
  const t = (zh: string, english: string) => en ? english : zh;
  const left = scores[0].shard.locale, right = scores[1]?.shard.locale;
  const changes = comparison?.discrepancies ?? [];
  const index = Math.min(example, changes.length - 1);
  return <section className="my-3 space-y-3 rounded-xl border border-white/10 bg-slate-950/40 p-4 text-sm">
    <h4 className="font-semibold">{t("公开题的分语言表现", "Public tasks by language")}</h4>
    <table className="w-full table-fixed text-left text-xs tabular-nums sm:text-sm">
      <thead className="text-slate-300">
        <tr>
          <th className="w-1/4">{t("题库", "Dataset")}</th>
          <th>{t("可比 / 计划", "Verified / planned")}</th>
          <th>{t("来源", "Sources")}</th>
          <th>{t("当前通过", "Baseline passes")}</th>
          <th>{t("候选通过", "Candidate passes")}</th>
        </tr>
      </thead>
      <tbody>{scores.map(({ shard, planned, comparable, sources, baseline, candidate }) =>
        <tr key={shard.id} className="border-t border-white/10">
          <th className="break-words py-2 pr-2"><bdi>{shard.name}</bdi> · {shard.family}</th>
          <td>{comparable} / {planned}</td><td>{sources}</td>
          <td>{comparable ? baseline + " / " + comparable : "—"}</td>
          <td>{comparable ? candidate + " / " + comparable : "—"}</td>
        </tr>)}</tbody>
    </table>
    <p className="text-xs text-slate-300">{t(
      "仅统计两侧均可核对的公开选择题，旧错另计。每轮单列，同材料的译本不增加独立来源数。只描述这批答卷。",
      "Both models must be verified. Prior failures are separate. Each round counts once. Translations share a source. Results apply only to this sample.",
    )}</p>
    {comparison && <details className="space-y-3">
      <summary className="cursor-pointer text-cyan-200">
        {t("跨语言同题核对", "Matched translations")} · {comparison.comparable} {t("对可比", "comparable")} · {changes.length} {t("对判分不同", "with different grades")}
      </summary>
      <p className="text-xs text-slate-300">{t(
        "按题号和轮次核对，检查材料与答案标签。译文语义仍需人工复核。",
        "Matched by item key and round. Sources and labels must agree. Translation quality requires human review.",
      )}</p>
      {sides.map((side, i) => {
        const counts = comparison.aligned[side];
        return <p className="tabular-nums" key={side}>
          {i ? t("候选", "Candidate") : t("当前", "Baseline")} · {t("都通过", "Both")} {counts.both}
          {" · "}{t("仅", "Only ")}{left} {counts.first} · {t("仅", "Only ")}{right} {counts.second}
          {" · "}{t("都未通过", "Neither")} {counts.neither}
        </p>;
      })}
      <p className="text-xs text-slate-300">
        {t("排除", "Excluded")} · {t("缺译本", "Missing")} {comparison.excluded.missing}
        {" · "}{t("重复键", "Duplicate keys")} {comparison.excluded.duplicate}
        {" · "}{t("来源不同", "Source mismatch")} {comparison.excluded.source}
        {" · "}{t("答案标签不同", "Different labels")} {comparison.excluded.answer}
        {" · "}{t("待核实", "Unverified")} {comparison.excluded.unverified}
      </p>
      {index >= 0 && <>
        <div className="flex flex-wrap gap-x-4">
          <span>{t("判分不同的题", "Different grades")} {index + 1} / {changes.length}</span>
          <button type="button" disabled={index === 0} className={link} onClick={() => setExample(index - 1)}>{t("上一对", "Previous pair")}</button>
          <button type="button" disabled={index + 1 === changes.length} className={link} onClick={() => setExample(index + 1)}>{t("下一对", "Next pair")}</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {[changes[index].first, changes[index].second].map((pair, i) =>
            <div key={pair.id} className="min-w-0 space-y-1 rounded-lg bg-white/5 p-3">
              <strong>{i ? right : left} · {t("轮次", "Round")} {pair.round} · {t("答案", "Key")} {languages.get(pair.caseId)?.answer}</strong>
              <p dir="auto" className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words">{pair.prompt}</p>
              {sides.map((side, j) => <div key={side} className="border-t border-white/10 pt-1">
                <span className={pair[side]?.passed ? "text-emerald-300" : "text-amber-200"}>
                  {j ? t("候选", "Candidate") : t("当前", "Baseline")} · {pair[side]?.passed ? t("通过", "Pass") : t("未通过", "Fail")}
                </span>
                <p dir="auto" className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words">{pair[side]?.outputText || t("未保存原答", "No saved answer")}</p>
              </div>)}
            </div>)}
        </div>
      </>}
    </details>}
  </section>;
}

export function InsightFilters({ items, count, en, value, change, adjusted }: {
  items: Insights; count: number; en: boolean;
  value: InsightFilter; change: (value: InsightFilter) => void; adjusted: boolean;
}) {
  const summary = useMemo(() => diagnosticSummary(items, adjusted), [items, adjusted]);
  const languages = new Set(items.flatMap(item => item.language ? [item.language.shard.locale] : []));
  const priors = summary.priorFailures;
  const lang = en ? 1 : 0;
  const t = (zh: string, english: string) => en ? english : zh;
  const subsets = {
    deciding: t("判定依据", "Decision evidence"), critical: t("必过题", "Required"),
    regression: t("旧错复测", "Prior failures"), holdout: t("新留出", "New holdout"),
    unstable: t("多轮判分变化", "Inconsistent grades"), retried: t("含重试记录", "Retried"),
    unverified: t("未判定", "Not assessed"),
  };
  const update = (key: keyof InsightFilter, option: string) => change({ ...value, [key]: option || undefined });
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(summary, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "comparison-diagnostics.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="mb-4 space-y-3 border-t border-white/10 pt-3 text-sm">
    <h4 className="font-semibold">{t("逐题复核", "Inspect pairs")}</h4>
    {Object.values(priors).some(Boolean) && <button type="button" className="text-left text-cyan-100 hover:underline"
      onClick={() => change({ subset: "regression" })}>
      {t("只看旧错复测", "Inspect prior failures")} · {t("候选改对", "Candidate fixed")} {priors.improved}
      {" · "}{t("候选退步", "Candidate regressed")} {priors.regressed}
      {" · "}{t("都通过", "Both passed")} {priors.tied} · {t("都失败", "Both failed")} {priors["both-failed"]}
      {" · "}{t("待核实或偏好题", "Unverified or subjective")} {priors.unknown}
    </button>}
    {summary.unstableCases > 0 && <button type="button" className={link} onClick={() => change({ subset: "unstable" })}>
      {t("查看多轮判分有变化的规则题", "Tasks with inconsistent grades across rounds")} · {summary.unstableCases}
    </button>}
    <div className="flex flex-wrap gap-2">
      <input type="search" className={control} value={value.search ?? ""} onChange={e => update("search", e.target.value)}
        placeholder={t("搜索题面、题号或来源", "Search questions, IDs or sources")} aria-label={t("搜索本场景", "Search this scenario")} />
      <select className={control} aria-label={t("题目范围", "Task subset")} value={value.subset ?? ""} onChange={e => update("subset", e.target.value)}>
        <option value="">{t("所有题目", "All tasks")}</option>
        {Object.entries(subsets).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select className={control} aria-label={t("质量变化", "Quality change")} value={value.outcome ?? ""} onChange={e => update("outcome", e.target.value)}>
        <option value="">{t("所有结果", "All outcomes")}</option>
        {Object.entries(outcomes).map(([key, label]) => <option key={key} value={key}>{label[lang]}</option>)}
      </select>
      {languages.size > 0 && <select className={control} aria-label={t("题目语言", "Task language")} value={value.language ?? ""} onChange={e => update("language", e.target.value)}>
        <option value="">{t("所有语言", "All languages")}</option>
        {[...languages].map(locale => <option key={locale}>{locale}</option>)}
      </select>}
      <select className={control} aria-label={t("首要原因", "Primary reason")} value={value.reason ?? ""} onChange={e => update("reason", e.target.value)}>
        <option value="">{t("全部原因", "All reasons")}</option>
        {Object.entries(reasons).filter(([key]) => key in summary.baseline.primary || key in summary.candidate.primary)
          .map(([key, label]) => <option key={key} value={key}>{label[lang]}</option>)}
      </select>
      {value.reason && <select className={control} aria-label={t("原因归属", "Affected side")} value={value.side ?? ""} onChange={e => update("side", e.target.value)}>
        <option value="">{t("任意一侧", "Either side")}</option>
        <option value="baseline">{t("当前", "Baseline")}</option><option value="candidate">{t("候选", "Candidate")}</option>
      </select>}
      <button className={link} type="button" onClick={() => change({})}>{t("清空筛选", "Clear filters")}</button>
    </div>
    <p role="status" className="text-xs text-slate-300">
      {count ? t("符合筛选", "Matching pairs") : t("没有符合条件的答卷，请清空筛选", "No matches. Clear filters to see all pairs.")}
      {" · "}{count} / {items.length}　{t("筛选不会改变原判定。", "Filters do not change the verdict.")}
    </p>
    <details className="text-xs text-slate-300">
      <summary className="cursor-pointer text-cyan-200">{t("本场景全部答卷的原因分布与脱敏摘要", "All pairs in this scenario · reasons and redacted summary")}</summary>
      <p className="mt-2">{t("每侧每轮按首个未通过项归类，优先检查格式和字段名。请求耗时包括重试，缺失时显示 —。", "Each answer counts once. Formatting and keys are checked before values. Wait includes retries. A dash means unavailable.")}</p>
      {sides.map((side, i) => <p key={side} className="mt-2">
        <strong>{i ? t("候选", "Candidate") : t("当前", "Baseline")}</strong>
        {Object.entries(summary[side].primary).map(([name, n]) =>
          <button type="button" key={name} className={"ml-3 " + link} onClick={() => change({ side, reason: name as keyof typeof reasons })}>
            {reasons[name as keyof typeof reasons][lang]} {n}
          </button>)}
        {" · "}{t("累计等待", "Total wait")} {ms(summary[side].requests.attemptedRequestMs)}
        {" · "}{t("失败等待", "Failed requests")} {ms(summary[side].requests.failedRequestMs)}
      </p>)}
      <p className="mt-2">{t("只导出本场景全部答卷的计数和等待，省略题文、原答、模型与个人记录。", "All pairs in this scenario. Includes counts and wait times. Omits tasks, answers, model names and personal records.")}</p>
      <button type="button" className={"mt-2 " + link} onClick={download}>{t("下载诊断摘要", "Download diagnostics")} · JSON</button>
    </details>
  </section>;
}

export function PairCost({ pair, side, en }: { pair: UpgradePair; side: typeof sides[number]; en: boolean }) {
  const sample = pair[side];
  const cost = requestAccounting([sample]);
  const visible = sample?.firstVisibleTokenLatencyMs;
  return <span className="text-xs text-slate-300">
    {callState(sample) === "reused" ? (en ? "Reused answer" : "复用旧答") :
      (en ? "Wait incl. retries " : "含重试等待 ") + ms(cost.attemptedRequestMs)}
    {cost.failed > 0 && <> · {en ? "Failed requests" : "失败请求"} {cost.failed} · {ms(cost.failedRequestMs)}</>}
    {visible != null && Number.isFinite(visible) && visible >= 0 && callState(sample) === "completed" &&
      <> · {en ? "First visible text" : "首个可见字"} {ms(visible)}</>}
  </span>;
}
