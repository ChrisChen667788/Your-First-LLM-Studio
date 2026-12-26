"use client";

import { explanation } from "./decision-copy";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import { AnswerRepair, SampleTrace, showControl } from "./AnswerRepair";
import { UpgradePairEvidence } from "./UpgradePairEvidence";
import { RegressionOriginals, UpgradeRegressionControl } from "./UpgradeRegressionControl";
import { isClippedAnswer } from "./answer-completeness";
import { InsightFilters, PairCost } from "./DecisionInsights";
import {
  filterInsights, indexInsights, outcomes, reasons, hasCompletedReview,
  type InsightFilter, type Insights, type Translation,
} from "./decision-insights";
import { sides, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReportInput, UpgradeScenarioReport, UpgradeVote } from "./upgrade-report";

const button = "rounded border border-white/20 px-3 py-2 text-sm hover:border-cyan-300 disabled:opacity-50";
const influence = {
  hard: ["硬性要求", "Hard requirement"],
  pivotal: ["改变结论的来源", "Decisive source"],
  representative: ["代表题", "Example"],
  unverified: ["待核实", "Unverified"],
  quality: ["质量底线", "Quality floor"],
};
const choices = {
  baseline: ["偏好当前", "Baseline preferred"], candidate: ["偏好候选", "Candidate preferred"],
  tie: ["都合用", "Both suitable"], "both-bad": ["都不合用", "Neither suitable"], skip: ["已跳过", "Skipped"],
};
type Item = Insights[number];

function Answer({ item, en, side, sessionId, input, showEvidence }: {
  showEvidence: () => void;
  item: Item; en: boolean; side: UpgradeSide; sessionId?: string; input: UpgradeReportInput;
}) {
  const { pair, row, language } = item;
  const isBaseline = side === "baseline";
  const sample = pair[side];
  const t = (zh: string, english: string) => en ? english : zh;
  const title = isBaseline ? t("当前", "Baseline") : t("候选", "Candidate");
  const label = reasons[item[side]][en ? 1 : 0];
  const complete = sample?.ok && sample.dispatched !== false && !sample.skipped && !!sample.outputText?.trim() && !isClippedAnswer(sample)
    && (sample.outputTruncated === false || sample.outputText.length < BENCHMARK_OUTPUT_LIMIT);
  return <div className="my-2 min-w-0 space-y-2 rounded-lg bg-white/5 p-3">
    <strong>{title} · {label}</strong>
    {(isBaseline ? row.baselineHard : row.candidateHard) &&
      <span className="ml-2 text-amber-200">{t("触发硬性要求", "Hard requirement breached")}</span>}
    <p className="break-all text-xs text-slate-300">
      <bdi>{isBaseline ? input.baselineId : input.candidateId}</bdi> · <PairCost pair={pair} side={side} en={en} />
      {sample?.outputText !== undefined && <> · {[...sample.outputText].length} {t("字符", "characters")}</>}
    </p>
    {sample?.warning && <p dir="auto" className="break-words text-xs text-amber-200">{sample.warning}</p>}
    <p dir="auto" className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words">
      {sample?.outputText || sample?.outputPreview || t("无可见原答", "No visible answer")}
    </p>
    {pair.sameCase && (language || pair.choiceRule) && <p className="text-sm">
      {t("答案", "Key")} {language?.answer ?? pair.choiceRule?.answer} · {t("提取结果", "Parsed choice")} {sample?.evaluation?.extractedPrediction?.join(", ") || "—"}
    </p>}
    {sample?.evaluation?.checks?.filter(c => c.status === "fail").map((c, i) =>
      <p key={i} className="break-words text-sm">
        {reasons[c.kind][en ? 1 : 0]} <bdi>{c.differencePath || c.key}</bdi> · {t("预期", "Expected")} <bdi>{c.expected}</bdi>
        {" · "}{t("实际", "Actual")} <bdi>{c.actual ?? t("缺失", "Missing")}</bdi>
      </p>)}
    <AnswerRepair pair={pair} side={side} input={input} en={en} showEvidence={showEvidence}
      hardFailure={isBaseline ? row.baselineHard : row.candidateHard} />
    {sessionId && pair.sameCase && complete && (
      <UpgradeRegressionControl isEnglish={en} source={{ action: "benchmark", sessionId, pairId: row.pairId, side }}
        initialReason={sample.passed === false && sample.evaluation?.status === "scored" ? label : ""} />
    )}
  </div>;
}

export function UpgradeAnswerRows({ sessionId, s, byPair, input, voteById, languages, en, adjusted, reveal, requireHoldout, focusPair, onReview }: {
  focusPair?: { id: string };
  onReview?: (id: string) => void;
  sessionId?: string;
  s: UpgradeScenarioReport;
  byPair: Map<string, UpgradePair>;
  input: UpgradeReportInput;
  voteById: Map<string, UpgradeVote>;
  languages: Map<string, Translation>;
  en: boolean;
  adjusted: boolean;
  reveal: boolean;
  requireHoldout: boolean;
}) {
  const [current, setPage] = useState(1);
  const [handled, setHandled] = useState<{ id: string }>();
  const target = useRef<HTMLDetailsElement>(null);
  const evidence = useRef(new Map<string, HTMLDetailsElement>());
  const [filters, setFilters] = useState<InsightFilter>({});
  const t = (zh: string, english: string) => en ? english : zh;
  const lang = en ? 1 : 0;
  const items = useMemo(() => indexInsights(s, byPair, languages, requireHoldout), [s, byPair, languages, requireHoldout]);
  const matches = useMemo(() => filterInsights(items, filters), [items, filters]);
  const pages = Math.max(1, Math.ceil(matches.length / 10));
  const page = Math.min(current, pages);
  // A new request (even for the same ID) overrides pagination and filters exactly once.
  // Do not use IDs in URL fragments or DOM attributes. They may contain private names.
  if (focusPair && focusPair !== handled) {
    setHandled(focusPair);
    const index = items.findIndex(item => item.pair.id === focusPair.id);
    if (index >= 0) {
      setFilters({});
      setPage(1 + Math.floor(index / 10));
    }
  }
  useEffect(() => {
    if (handled) showControl(target.current);
  }, [handled]);
  const example = matches.slice((page - 1) * 10, page * 10).find(({ row, pair }) =>
    pair.sameCase && !pair.preference && row.delta !== null && pair.baseline?.outputText && pair.candidate?.outputText,
  );
  return <div>
    <InsightFilters value={filters} items={items} count={matches.length} en={en} adjusted={adjusted}
      change={next => { setFilters(next); setPage(1); }} />
    {example && <section className="mb-5 rounded-xl border border-slate-700 bg-slate-900/80 p-4">
      <p className="text-sm font-semibold text-cyan-200">
        {t("原答对照", "Side by side")} #{example.number} · {outcomes[example.row.outcome][lang]} · {t("轮次", "Round")} {example.row.round}
      </p>
      <p dir="auto" className="my-3 line-clamp-3 break-words">{example.row.prompt}</p>
      <div className="grid gap-3 md:grid-cols-2">
        {sides.map((side, i) => {
          const sample = example.pair[side]!;
          const id = i === 0 ? input.baselineId : input.candidateId;
          const label = input.log.results.find(result => result.targetId === id)?.targetLabel || id;
          const passes = s.strictPasses;
          return <div key={side} className="min-w-0 rounded-xl bg-slate-950 p-4">
            <p className="break-words text-sm font-semibold">
              {i === 0 ? t("当前", "Baseline") : t("候选", "Candidate")} · <bdi>{label}</bdi>
            </p>
            {passes && passes.plannedPerSide > 0 && <p className="mt-1 text-xs text-slate-300">
              {t("本场景严格通过（含旧错）", "Scenario passes incl. prior failures")} {passes[side]} / {passes.plannedPerSide}
            </p>}
            <pre dir="auto" className="my-3 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-sm text-slate-100">{sample.outputText}</pre>
            <p className={example[side] === "pass" ? "text-sm text-emerald-300" : "text-sm text-amber-200"}>
              {reasons[example[side]][lang]} · <PairCost pair={example.pair} side={side} en={en} />
            </p>
          </div>;
        })}
      </div>
    </section>}
    {pages > 1 && <div className="flex items-center gap-3">
      <button className={button} type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t("上一页", "Previous")}</button>
      <span>{page} / {pages} · {t("判定依据优先", "Decision evidence first")}</span>
      <button className={button} type="button" disabled={page === pages} onClick={() => setPage(page + 1)}>{t("下一页", "Next")}</button>
    </div>}
    {matches.slice((page - 1) * 10, page * 10).map(item => {
      const { pair, row, language } = item;
      const vote = voteById.get(row.pairId);
      const blind = pair.preference && pair.canVote && !(reveal && hasCompletedReview(pair, vote));
      return <details key={row.pairId} ref={row.pairId === handled?.id ? target : undefined} className="border-t border-white/10 py-2">
        <summary className="cursor-pointer break-words">
          #{item.number} · {item.deciding ? influence[s.influence ?? "representative"][lang] + " · "
            : item.pivotalGroup ? t("同一决定性来源 · ", "Same decisive source · ") : ""}
          {pair.regressionId && t("旧错 · ", "Prior failure · ")}
          {language && language.shard.locale + " · "}
          <bdi>{row.prompt.slice(0, 60)}</bdi> · {t("轮次", "Round")} {row.round} · {outcomes[row.outcome][lang]}
          {row.rawBothRuleFailures && row.outcome !== "both-failed" && t(" · 原答均未过规则", " · Both failed raw checks")}
        </summary>
        {blind ? <div className="my-2 space-y-2 text-sm text-slate-300">
          <p>{t("请在匿名比较区核对。跳过的答卷保持匿名。", "Use the blind review above. Skipped answers stay anonymous.")}</p>
          {onReview && <button type="button" className={button} onClick={() => onReview(pair.id)}>
            {t("匿名核对这两份原答", "Review this pair anonymously")}
          </button>}
        </div> : <>
          <p dir="auto" className="my-3 whitespace-pre-wrap break-words">{row.prompt}</p>
          <div className="space-y-1 break-words text-sm text-slate-300">
            <p><bdi>{row.stratum}</bdi> · {pair.regressionId ? t("旧错", "Prior failure") : row.holdout ? t("留出", "Holdout") : t("开发", "Development")}
              {" · "}{t("来源", "Source")} <bdi>{row.sourceGroupId}</bdi>{" · "}{t("题号", "ID")} <bdi>{row.caseId}</bdi>
            </p>
            <p>
              {t("加权差", "Weighted change")} {row.delta?.toFixed(3) ?? "—"} · {t("质量差", "Quality change")} {row.qualityDelta ?? "—"}
              {" · "}{t("两次原请求之差（当前减候选）", "Original request times (baseline minus candidate)")} {row.latencyDeltaMs === null ? "—" : row.latencyDeltaMs + " ms"}
            </p>
            {item.pivotalGroup && <p className="text-cyan-200">{t(
              "排除这份来源的全部计分答卷，换用判断会翻转。不能归因于单道题。",
              "Omitting this entire source reverses the decision. This is a source-level effect.",
            )}</p>}
            {row.problems.length > 0 && <p className="text-amber-200">{row.problems.map(issue=>explanation(issue,en)).join(" · ")}</p>}
            {vote && <p>{t("本人记录", "Your review")} · {choices[vote.choice][lang]} {vote.reason && <bdi>{vote.reason}</bdi>}</p>}
            {row.rawBothRuleFailures && <p>{t("双方均未通过同一版规则", "Both failed the same rule version")}</p>}
            {row.commonRuleFailures.map((c, i) => <p key={i}>
              {t("共同失败项", "Shared failure")} · {reasons[c.kind][lang]} <bdi>{c.path}</bdi> · {t("预期", "Expected")} <bdi>{c.expected}</bdi>
              {" · "}{t("当前", "Baseline")} <bdi>{c.baselineActual ?? "—"}</bdi> · {t("候选", "Candidate")} <bdi>{c.candidateActual ?? "—"}</bdi>
            </p>)}
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {sides.map(side => <Answer key={side} side={side} item={item} en={en} input={input} sessionId={sessionId}
              showEvidence={() => showControl(evidence.current.get(pair.id) ?? null)} />)}
          </div>
          {pair.regressionId && /^[a-f0-9]{64}$/.test(pair.regressionId) && <RegressionOriginals isEnglish={en} id={pair.regressionId} />}
          <SampleTrace input={input} pair={pair} en={en} />
          <UpgradePairEvidence input={input} pair={pair} isEnglish={en} targetRef={node => {
            if (node) evidence.current.set(pair.id, node);
            else evidence.current.delete(pair.id);
          }} />
        </>}
      </details>;
    })}
  </div>;
}
