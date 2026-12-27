"use client";

import { reviewFencedAnswer } from "./structured-answer-review";
import { reportIndex } from "./report-labels";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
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

const ArchiveReview = React.lazy(() => import("./ArchiveReview"));
const AnswerContract = React.lazy(() => import("./AnswerContract"));
const button = "rounded border border-white/20 px-3 py-2 text-sm hover:border-cyan-300 disabled:opacity-50";
const influence = {
  hard: ["硬性要求", "Hard requirement", "硬性要求", "필수 조건", "必須条件"],
  pivotal: ["改变结论的来源", "Decisive source", "改變結論的來源", "판정을 바꾼 출처", "結論が変わる出典"],
  representative: ["代表题", "Example", "代表題", "대표 문제", "代表問題"],
  unverified: ["待核实", "Unverified", "待覈實", "확인 필요", "要確認"],
  quality: ["质量底线", "Quality floor", "品質底線", "최소 품질", "品質の下限"],
};
const choices = {
  baseline: ["偏好当前", "Baseline preferred", "偏好當前", "현재 선호", "現行を選択"], candidate: ["偏好候选", "Candidate preferred", "偏好候選", "후보 선호", "候補を選択"],
  tie: ["都合用", "Both suitable", "都合用", "둘 다 적합", "どちらも使える"], "both-bad": ["都不合用", "Neither suitable", "都不合用", "둘 다 부적합", "どちらも使えない"], skip: ["已跳过", "Skipped", "已跳過", "건너뜀", "スキップ済み"],
};
type Item = Insights[number];

function Answer({ locale, item, en, side, sessionId, input, showEvidence }: {
  locale?: AppLocale;
  showEvidence: () => void;
  item: Item; en: boolean; side: UpgradeSide; sessionId?: string; input: UpgradeReportInput;
}) {
  const { pair, row, language } = item;
  const isBaseline = side === "baseline";
  const sample = pair[side];
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const title = isBaseline ? t("当前", "Baseline", "當前", "현재", "現行") : t("候选", "Candidate", "候選", "후보", "候補");
  const label = reasons[item[side]][reportIndex(locale, en)];
  const diagnostic = pair.sameCase && pair.jsonRule && sample && !pair.problems.includes("判分规则与冻结清单不符")
    ? reviewFencedAnswer(sample, pair.jsonRule) : undefined;
  const complete = sample?.ok && !sample.dispatchUnknown && sample.dispatched !== false && !sample.skipped && !!sample.outputText?.trim() && !isClippedAnswer(sample)
    && (sample.outputTruncated === false || sample.outputText.length < BENCHMARK_OUTPUT_LIMIT);
  return <div className="answer-sheet my-2 min-w-0 space-y-2" data-side={side}>
    <strong><span aria-hidden="true">{isBaseline ? "A" : "B"}</span>{title} · {label}</strong>
    {(isBaseline ? row.baselineHard : row.candidateHard) &&
      <span className="ml-2 text-amber-200">{t("触发硬性要求", "Hard requirement breached", "觸發硬性要求", "필수 조건 위반", "必須条件に抵触")}</span>}
    <p className="break-all text-xs text-slate-300">
      <bdi>{isBaseline ? input.baselineId : input.candidateId}</bdi> · <PairCost locale={locale} pair={pair} side={side} en={en} />
      {sample?.outputText !== undefined && <> · {[...sample.outputText].length} {t("字符", "characters", "字元", "자", "文字")}</>}
    </p>
    {sample?.warning && <p dir="auto" className="break-words text-xs text-amber-200">{explanation(sample.warning, en, locale)}</p>}
    <p dir="auto" className="answer-copy max-h-72 overflow-y-auto whitespace-pre-wrap break-words">
      {sample?.outputText || sample?.outputPreview || t("无可见原答", "No visible answer", "無可見原答", "표시할 원본 답변 없음", "表示できる元の回答なし")}
    </p>
    {pair.sameCase && (language || pair.choiceRule) && <p className="text-sm">
      {t("答案", "Key", "答案", "답", "解答")} {language?.answer ?? pair.choiceRule?.answer} · {t("提取结果", "Parsed choice", "提取結果", "추출 결과", "抽出結果")} {sample?.evaluation?.extractedPrediction?.join(", ") || "—"}
    </p>}
    {sample?.evaluation?.checks?.filter(c => c.status === "fail").map((c, i) =>
      <p key={i} className="break-words text-sm">
        {reasons[c.kind][reportIndex(locale, en)]} <bdi>{c.differencePath || c.key}</bdi> · {t("预期", "Expected", "預期", "예상", "期待値")} <bdi>{c.expected}</bdi>
        {" · "}{t("实际", "Actual", "實際", "실제", "実際")} <bdi>{c.actual ?? t("缺失", "Missing", "缺失", "누락", "不足")}</bdi>
      </p>)}
    {diagnostic && <div className="rounded-lg border border-amber-400/25 p-3 text-sm leading-6">
      <p>{t("仅移除代码围栏后核对，原判不变。", "Checked without the code fence. Original grade unchanged.", "僅移除程式碼圍欄後核對，原判不變。", "코드 블록 표시만 제거해 확인했습니다. 원래 점수는 유지됩니다.", "コードフェンスだけを外して確認しました。元の採点は変わりません。")}</p>
      {diagnostic.kind === "wrapper"
        ? <p>{t("内部 JSON 符合规则。", "The enclosed JSON meets the rule.", "內部 JSON 符合規則。", "내부 JSON이 규칙을 충족합니다.", "内部の JSON はルールに合致します。")}</p>
        : <>
          <p>{diagnostic.kind === "invented"
            ? t("要求返回 null 的字段被填入了值。", "A field requiring null was filled in.", "應傳回 null 的欄位有值。", "null이어야 하는 필드에 값이 있습니다.", "null が必要な項目に値があります。")
            : t("仍有字段不符合规则。", "Some fields still fail the rule.", "仍有欄位不符合規則。", "일부 필드가 규칙과 일치하지 않습니다.", "ルールに合わない項目があります。")}</p>
          {diagnostic.checks.map((c,i) => <p className="break-all" key={i}>
            <bdi>{c.differencePath || c.key}</bdi> · {t("预期", "Expected", "預期", "예상", "期待値")} <bdi>{c.expected}</bdi>
            {" · "}{t("实际", "Actual", "實際", "실제", "実際")} <bdi>{c.actual ?? "—"}</bdi>
          </p>)}
        </>}
    </div>}
    <AnswerRepair locale={locale} pair={pair} side={side} input={input} en={en} showEvidence={showEvidence}
      hardFailure={isBaseline ? row.baselineHard : row.candidateHard} />
    {sessionId && pair.sameCase && complete && (
      <UpgradeRegressionControl locale={locale} isEnglish={en} source={{ action: "benchmark", sessionId, pairId: row.pairId, side }}
        initialReason={sample.passed === false && sample.evaluation?.status === "scored" ? label : ""} />
    )}
  </div>;
}

export function UpgradeAnswerRows({ activeSession, locale, sessionId, s, byPair, input, voteById, languages, en, adjusted, reveal, requireHoldout, focusPair, onReview }: {
  locale?: AppLocale;
  activeSession?: import("./upgrade-session").UpgradeSession;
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
  const [jump, setJump] = useState<{ id: string }>();
  const [historyMounted, setHistoryMounted] = useState(false);
  const [contractMounted, setContractMounted] = useState(false);
  const target = useRef<HTMLDetailsElement>(null);
  const evidence = useRef(new Map<string, HTMLDetailsElement>());
  const [filters, setFilters] = useState<InsightFilter>({});
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const lang = reportIndex(locale, en);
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
      setJump(focusPair);
      setFilters({});
      setPage(1 + Math.floor(index / 10));
    }
  }
  useEffect(() => {
    if (jump) showControl(target.current);
  }, [jump]);
  function inspect(id: string) {
    const index = items.findIndex(item => item.pair.id === id);
    if (index < 0) return;
    setFilters({});
    setPage(1 + Math.floor(index / 10));
    setJump({ id });
  }
  const visible = matches.slice((page - 1) * 10, page * 10);
  const directory = useRef<HTMLDivElement>(null);
  const text = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  // Only change native disclosure state on this page. Blind answers and nested evidence stay protected.
  function openPage(expand: boolean) {
    directory.current?.querySelectorAll<HTMLDetailsElement>(":scope > .answer-line").forEach(line => {
      line.open = expand;
    });
  }
  const example = visible.find(({ row, pair }) =>
    pair.sameCase && !pair.preference && row.delta !== null && pair.baseline?.outputText && pair.candidate?.outputText,
  );
  return <div>
    {items.some(({ pair }) => pair.sameCase && !pair.preference) && (
      <details className="analysis-pane mb-4" data-archive-review
        onToggle={event => { if (event.currentTarget.open) setHistoryMounted(true); }}>
        <summary className="cursor-pointer">
          <span className="font-semibold text-[var(--ink)]">
            <span className="mr-2 inline-flex align-text-bottom text-[var(--blue)]"><StudioIcon name="activity" size={16} /></span>
            {t("逐轮复查", "Review all rounds", "逐輪複查", "회차별 검토", "各回の確認")}
          </span>
        </summary>
        {historyMounted && <React.Suspense fallback={<span role="status">{t("加载中…", "Loading…", "載入中…", "로딩 중…", "読み込み中…")}</span>}>
          <ArchiveReview session={activeSession} items={items} input={input} locale={locale ?? (en ? "en" : "zh-CN")} inspect={inspect} />
        </React.Suspense>}
      </details>
    )}
    {items.some(({pair}) => pair.jsonRule && !pair.preference && !pair.choiceRule) && (
      <details className="analysis-pane mb-4" data-answer-contract
        onToggle={event => { if (event.currentTarget.open) setContractMounted(true); }}>
        <summary className="cursor-pointer">
          <span className="font-semibold text-[var(--ink)]">
            <span className="mr-2 inline-flex align-text-bottom text-[var(--blue)]"><StudioIcon name="code" size={16} /></span>
            {t("JSON 接入检查", "JSON workflow check", "JSON 串接檢查", "JSON 연동 검사", "JSON 連携の確認")}
          </span>
        </summary>
        {contractMounted && <React.Suspense fallback={<span role="status">{t("加载中…", "Loading…", "載入中…", "로딩 중…", "読み込み中…")}</span>}>
          <AnswerContract items={items} input={input} locale={locale ?? (en ? "en" : "zh-CN")} inspect={inspect} />
        </React.Suspense>}
      </details>
    )}
    <InsightFilters locale={locale} value={filters} items={items} count={matches.length} en={en} adjusted={adjusted}
      change={next => { setFilters(next); setPage(1); }} />
    {example && <section className="mb-5 rounded-xl border border-slate-700 bg-slate-900/80 p-4">
      <p className="text-sm font-semibold text-cyan-200">
        {t("原答对照", "Side by side", "原答對照", "원본 답변 비교", "元の回答を比較")} #{example.number} · {outcomes[example.row.outcome][lang]} · {t("轮次", "Round", "輪次", "회차", "回")} {example.row.round}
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
              {i === 0 ? t("当前", "Baseline", "當前", "현재", "現行") : t("候选", "Candidate", "候選", "후보", "候補")} · <bdi>{label}</bdi>
            </p>
            {passes && passes.plannedPerSide > 0 && <p className="mt-1 text-xs text-slate-300">
              {t("本场景严格通过（含旧错）", "Scenario passes incl. prior failures", "本場景嚴格通過（含舊錯）", "이 시나리오의 엄격 통과(이전 오답 포함)", "この場面の厳密合格（過去の誤答を含む）")} {passes[side]} / {passes.plannedPerSide}
            </p>}
            <pre dir="auto" className="my-3 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-sm text-slate-100">{sample.outputText}</pre>
            <p className={example[side] === "pass" ? "text-sm text-emerald-300" : "text-sm text-amber-200"}>
              {reasons[example[side]][lang]} · <PairCost locale={locale} pair={example.pair} side={side} en={en} />
            </p>
          </div>;
        })}
      </div>
    </section>}
    {visible.length > 0 && <div className="answer-page-tools" lang={locale}>
      <div className="answer-pages">
        {pages > 1 && <button className={button} type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
          <StudioIcon name="left" size={15} />{text("上一页", "Previous", "上一頁", "이전", "前へ")}
        </button>}
        <span role="status">
          {(page - 1) * 10 + 1}–{(page - 1) * 10 + visible.length} / {matches.length}
          {" · "}{text("判定依据优先", "Decision evidence first", "判定依據優先", "판정 근거 우선", "判断根拠を優先")}
        </span>
        {pages > 1 && <button className={button} type="button" disabled={page === pages} onClick={() => setPage(page + 1)}>
          {text("下一页", "Next", "下一頁", "다음", "次へ")}<StudioIcon name="right" size={15} />
        </button>}
      </div>
      {visible.length > 1 && <div className="answer-page-actions">
        <button type="button" onClick={() => openPage(true)}>
          <StudioIcon name="expand" size={15} />{text("展开本页", "Expand page", "展開本頁", "이 페이지 펼치기", "このページを展開")}
        </button>
        <button type="button" onClick={() => openPage(false)}>
          <StudioIcon name="shrink" size={15} />{text("收起本页", "Collapse page", "收合本頁", "이 페이지 접기", "このページを折りたたむ")}
        </button>
      </div>}
    </div>}
    <div ref={directory} className="answer-directory">
    {visible.map(item => {
      const { pair, row, language } = item;
      const vote = voteById.get(row.pairId);
      const blind = pair.preference && pair.canVote && !(reveal && hasCompletedReview(pair, vote));
      return <details key={row.pairId} ref={row.pairId === jump?.id ? target : undefined} className="answer-line border-t border-white/10 py-2">
        <summary className="cursor-pointer break-words">
          <span className="answer-id">#{item.number} </span>
          <span className="answer-task">
            {(item.deciding || item.pivotalGroup || pair.regressionId || language || row.rawBothRuleFailures && row.outcome !== "both-failed") &&
              <span className="answer-flags">
                {item.deciding ? <span>{influence[s.influence ?? "representative"][lang]}</span>
                  : item.pivotalGroup && <span>{t("同一决定性来源", "Same decisive source", "同一決定性來源", "동일한 결정적 출처", "同じ決定的な出典")}</span>}
                {pair.regressionId && <span>{t("旧错", "Prior failure", "舊錯", "이전 오답", "過去の誤答")}</span>}
                {language && <span>{language.shard.locale}</span>}
                {row.rawBothRuleFailures && row.outcome !== "both-failed" && <span>{t("原答均未过规则", "Both failed raw checks", "原答均未過規則", "두 답변 모두 규칙 미통과", "両回答ともルールに不合格")}</span>}
              </span>}
            <bdi>{row.prompt}</bdi>
          </span>
          <span className="answer-round">{t("轮次", "Round", "輪次", "회차", "回")} {row.round}</span>
          <span className="answer-outcome" data-outcome={row.outcome}>{outcomes[row.outcome][lang]}</span>
          <StudioIcon name="right" size={16} />
        </summary>
        {blind ? <div className="my-2 space-y-2 text-sm text-slate-300">
          <p>{t("请在匿名比较区核对。跳过的答卷保持匿名。", "Use the blind review above. Skipped answers stay anonymous.", "請在匿名比較區核對。跳過的答卷保持匿名。", "익명 비교에서 확인하세요. 건너뛴 답변은 계속 익명으로 유지합니다.", "匿名比較で確認してください。スキップした回答は匿名のままです。")}</p>
          {onReview && <button type="button" className={button} onClick={() => onReview(pair.id)}>
            {t("匿名核对这两份原答", "Review this pair anonymously", "匿名核對這兩份原答", "두 답변 익명 검토", "両回答を匿名で確認")}
          </button>}
        </div> : <>
          <p dir="auto" className="my-3 whitespace-pre-wrap break-words">{row.prompt}</p>
          <div className="space-y-1 break-words text-sm text-slate-300">
            <p><bdi>{row.stratum}</bdi> · {pair.regressionId ? t("旧错", "Prior failure", "舊錯", "이전 오답", "過去の誤答") : row.holdout ? t("留出", "Holdout", "留出", "검증", "検証用") : t("开发", "Development", "開發", "개발", "開発用")}
              {" · "}{t("来源", "Source", "來源", "출처", "出典")} <bdi>{row.sourceGroupId}</bdi>{" · "}{t("题号", "ID", "題號", "문제 번호", "問題番号")} <bdi>{row.caseId}</bdi>
            </p>
            <p>
              {t("加权差", "Weighted change", "加權差", "가중 차이", "重み付きの差")} {row.delta?.toFixed(3) ?? "—"} · {t("质量差", "Quality change", "品質差", "품질 차이", "品質差")} {row.qualityDelta ?? "—"}
              {" · "}{t("两次原请求之差（当前减候选）", "Original request times (baseline minus candidate)", "兩次原請求之差（當前減候選）", "원래 요청 시간 차이(현재 − 후보)", "元のリクエストの差（現行 − 候補）")} {row.latencyDeltaMs === null ? "—" : row.latencyDeltaMs + " ms"}
            </p>
            {item.pivotalGroup && <p className="text-cyan-200">{t("排除这份来源的全部计分答卷，换用判断会翻转。不能归因于单道题。", "Omitting this entire source reverses the decision. This is a source-level effect.", "排除這份來源的全部計分答卷，換用判斷會翻轉。不能歸因於單道題。", "이 출처의 채점된 답변을 모두 제외하면 교체 판정이 바뀝니다. 특정 문제 하나의 영향으로 볼 수 없습니다.", "この出典の採点済み回答をすべて除くと判定が逆転します。1問だけの影響とは断定できません。")}</p>}
            {row.problems.length > 0 && <p className="text-amber-200">{row.problems.map(issue=>explanation(issue,en, locale)).join(" · ")}</p>}
            {vote && <p>{t("本人记录", "Your review", "本人記錄", "내 기록", "自分の記録")} · {choices[vote.choice][lang]} {vote.reason && <bdi>{vote.reason}</bdi>}</p>}
            {row.rawBothRuleFailures && <p>{t("双方均未通过同一版规则", "Both failed the same rule version", "雙方均未通過同一版規則", "두 답변 모두 동일한 규칙 버전에서 미통과", "両回答とも同じ版のルールで不合格")}</p>}
            {row.commonRuleFailures.map((c, i) => <p key={i}>
              {t("共同失败项", "Shared failure", "共同失敗項", "공통 실패 항목", "共通の不合格項目")} · {reasons[c.kind][lang]} <bdi>{c.path}</bdi> · {t("预期", "Expected", "預期", "예상", "期待値")} <bdi>{c.expected}</bdi>
              {" · "}{t("当前", "Baseline", "當前", "현재", "現行")} <bdi>{c.baselineActual ?? "—"}</bdi> · {t("候选", "Candidate", "候選", "후보", "候補")} <bdi>{c.candidateActual ?? "—"}</bdi>
            </p>)}
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {sides.map(side => <Answer locale={locale} key={side} side={side} item={item} en={en} input={input} sessionId={sessionId}
              showEvidence={() => showControl(evidence.current.get(pair.id) ?? null)} />)}
          </div>
          {pair.regressionId && /^[a-f0-9]{64}$/.test(pair.regressionId) && <RegressionOriginals locale={locale} isEnglish={en} id={pair.regressionId} />}
          <SampleTrace locale={locale} input={input} pair={pair} en={en} />
          <UpgradePairEvidence locale={locale} input={input} pair={pair} isEnglish={en} targetRef={node => {
            if (node) evidence.current.set(pair.id, node);
            else evidence.current.delete(pair.id);
          }} />
        </>}
      </details>;
    })}
    </div>
  </div>;
}
