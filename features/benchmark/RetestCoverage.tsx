"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { retestBreakdown, retestCoverage, retestStates, type RetestState } from "./retest-coverage";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradeDecisionRow, UpgradePair } from "./upgrade-report";
import type { UpgradeSession } from "./upgrade-session";
import { ReviewControls, TaskCheck, issueNames, useReviewQueue } from "./RetestReview";
import { reviewDefaults, reviewMatches } from "./retest-review";
import { RetestHistoryControl, transitionLabels, useRetestHistory, type TransitionFilter } from "./RetestHistory";

export function PreviousSample({ locale, prior, current }: {
  locale: AppLocale; prior: UpgradePlan; current: UpgradePlan;
}) {
  const t = interfaceText(locale);
  const [scope, setScope] = useState("all");
  const [failures, setFailures] = useState(false);
  const sample = useMemo(() => retestCoverage(prior, current), [prior, current]);
  if (!sample?.previous) return null;
  const reasons = {
    ambiguous: t("重复题目，需核对","Duplicate task, check manually","重複題目，需核對","중복 문제 확인 필요","重複問題を要確認"),
    outside: t("未抽中", "Outside sample", "未抽中", "표본에서 제외", "抽出対象外"),
    changed: t("内容或规则已变", "Content or rule changed", "內容或規則已變", "내용 또는 규칙 변경", "内容またはルール変更"),
    removed: t("已移出题单", "No longer on worksheet", "已移出題單", "목록에서 제외", "一覧から削除"),
    ordinary: t("已选中，不再标记为旧错", "Selected without a failure tag", "已選中，不再標記為舊錯", "선택됨 · 오답 표시 해제", "選択済み・誤答扱いを解除"),
  };
  const title = t("沿用上次抽样", "Previous sample retained", "沿用上次抽樣", "이전 표본 유지", "前回の抽出分を維持");
  const count = (
    <span className="retest-counts">
      <span>{title} <strong>{sample.retained}/{sample.previous}</strong></span>
      {!!sample.priorFailures && (
        <span>
          {t("仍按旧错复测", "Still marked for retest", "仍按舊錯複測", "이전 오답 재평가", "引き続き誤答として再評価")}{" "}
          <strong>{sample.retainedFailures}/{sample.priorFailures}</strong>
        </span>
      )}
    </span>
  );
  if (!sample.changes.length && !sample.added.length) return <p className="retest-retained"><StudioIcon name="check" size={16} />{count}</p>;
  return <details className="analysis-pane retest-pane">
    <summary className="retest-head">
      {count}
      <StudioIcon name="down" size={16} />
    </summary>
    <p className="analysis-note">{t(
      "按材料、题面、语言和规则核对。题号相同也可能已换题。",
      "Matched by source, prompt, language and rule. A task ID alone can hide an edit.",
      "按材料、題面、語言和規則核對。題號相同也可能已換題。",
      "출처, 질문, 언어, 규칙으로 대조합니다. 같은 번호의 문제도 바뀔 수 있습니다.",
      "出典、設問、言語、ルールで照合します。同じ問題番号でも内容が異なる場合があります。",
    )}</p>
    {!!sample.omittedFailures && <p className="analysis-note">
      {t("未确认继续复测的旧错","Prior failures not confirmed for retest","未確認繼續複測的舊錯","재평가 미확인 오답","再評価を確認できない誤答")} · {sample.omittedFailures}
    </p>}
    {!!sample.added.length && <p className="analysis-note">
      {t("上次抽样之外","Outside the prior sample","上次抽樣之外","이전 표본 외 문제","前回抽出外")} · {sample.added.length} · {sample.extraCalls} {t("次计划调用","planned calls","次計畫呼叫","계획 호출","予定回数")} ·
      {t("不一定是新材料。","May include previously seen material.","不一定是新材料。","이전에 본 자료일 수 있습니다.","既出の資料も含みます。")}
    </p>}
    <div className="retest-toolbar">
      <select aria-label={t("沿用情况","Retention status","沿用情形","유지 상태","引き継ぎ状況")}
        value={scope} onChange={e=>setScope(e.target.value)}>
        <option value="all">{t("全部变化","All changes","全部變化","모든 변경","すべての変更")}</option>
        {Object.entries(reasons).map(([key,reason])=>
          <option key={key} value={key}>{reason} · {sample.changes.filter(row=>row.reason===key).length}</option>)}
        <option value="added">{t("上次抽样之外","Outside the prior sample","上次抽樣之外","이전 표본 외 문제","前回抽出外")} · {sample.added.length}</option>
      </select>
      <label><input type="checkbox" checked={failures} onChange={e=>setFailures(e.target.checked)}/>
        {t("仅旧错","Prior failures only","僅舊錯","이전 오답만","過去の誤答のみ")}</label>
    </div>
    <ul className="retest-changes" tabIndex={0} aria-label={title}>
      {sample.changes.filter(({row,reason})=>(scope==="all" || scope===reason) && (!failures||row.regressionId))
        .map(({row, reason},i) => <li key={row.caseId+"-"+i}>
        <div className="retest-meta">
          <span className="analysis-badge" data-tone={reason === "ordinary" ? "neutral" : "warn"}>{reasons[reason]}</span>
          <bdi>{row.caseId}</bdi>
        </div>
        <bdi>{row.prompt.slice(0,120)}{row.prompt.length > 120 ? "…" : ""}</bdi>
      </li>)}
      {(scope==="added" || scope==="all") && sample.added.filter(row=>!failures||row.regressionId).map((row,i)=>
        <li key={"added-"+row.caseId+"-"+i}>
          <div className="retest-meta">
            <span className="analysis-badge" data-tone="neutral">{t("上次抽样之外","Outside the prior sample","上次抽樣之外","이전 표본 외 문제","前回抽出外")}</span>
            <bdi>{row.caseId}</bdi>
          </div>
          <bdi>{row.prompt.slice(0,120)}{row.prompt.length>120?"…":""}</bdi>
        </li>)}
    </ul>
    {!sample.changes.some(({row,reason})=>(scope==="all"||scope===reason)&&(!failures||row.regressionId)) &&
      !((scope==="added"||scope==="all")&&sample.added.some(row=>!failures||row.regressionId)) &&
      <p role="status" className="analysis-note">{t("没有匹配的变更。","No matching changes.","沒有符合的變更。","일치하는 변경 사항이 없습니다.","該当する変更はありません。")}</p>}
  </details>;
}

const tone = {
  worse: "bad", miss: "bad", mixed: "warn", unknown: "warn", human: "neutral", gain: "good", both: "good",
} as const;

function RetestPrompt({ text, locale }: { text: string; locale: AppLocale }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const t = interfaceText(locale);
  const long = text.length > 80 || text.split("\n", 3).length > 2;
  return <>
    <p dir="auto" className="retest-prompt" id={id} data-collapsed={long && !expanded || undefined}>{text}</p>
    {long && (
      <button type="button" className="retest-expand" aria-controls={id} aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>
        {expanded
          ? t("收起题目", "Collapse prompt", "收合題目", "문제 접기", "問題を折りたたむ")
          : t("查看完整题目", "Show full prompt", "檢視完整題目", "전체 문제 보기", "問題の全文を表示")}
      </button>
    )}
  </>;
}

export function RetestResults({ locale, rows, pairs, runs, inspect, session, logId }: {
  locale: AppLocale; rows: UpgradeDecisionRow[]; pairs: Map<string, UpgradePair>; runs: number;
  session?: UpgradeSession; logId?: string;
  inspect: (id: string) => void;
}) {
  const t = interfaceText(locale);
  const [review, setReview] = useState(reviewDefaults);
  const [showReview, setShowReview] = useState(false);
  const queue = useReviewQueue();
  const issues=issueNames(locale);
  const list = useRef<HTMLUListElement>(null);
  const [filter, setFilter] = useState<RetestState | "all">("all");
  const [limit, setLimit] = useState(8);
  const [query, setQuery] = useState("");
  const [change, setChange] = useState<TransitionFilter>("all");
  const search = useRef<HTMLInputElement>(null);
  const { items, counts } = useMemo(() => retestBreakdown(rows, pairs, runs), [rows, pairs, runs]);
  const history = useRetestHistory(session, logId, items);
  const { view } = history;
  const needle = query.trim().normalize("NFKC").toLowerCase();
  // Index the local prompt once and only when the user actually searches.
  // Do not include answers, the answer key or any identities in the index.
  const searching = !!needle;
  const index = useMemo(() => searching ? new Map(items.map(item => [
    item.caseId, [item.caseId, item.prompt].map(text => text.normalize("NFKC").toLowerCase()),
  ])) : null, [searching, items]);
  if (!items.length) return null;
  const labels: Record<RetestState, string> = {
    worse: t("候选退步", "Candidate regressed", "候選退步", "후보 성능 하락", "候補が悪化"),
    miss: t("双方仍错", "Both failed", "雙方仍錯", "모두 오답", "両方とも不合格"),
    mixed: t("候选不稳定", "Mixed candidate results", "候選不穩定", "후보 결과 불안정", "候補の合否が混在"),
    unknown: t("证据不足", "Inconclusive", "證據不足", "근거 부족", "証拠不足"),
    human: t("人工评阅", "Human review", "人工評閱", "사람 평가", "手動評価"),
    gain: t("候选改善", "Candidate improved", "候選改善", "후보 개선", "候補が改善"),
    both: t("双方通过", "Both passed", "雙方通過", "모두 통과", "両方とも合格"),
  };
  const state = filter === "all" || !counts[filter] ? "all" : filter;
  const changes = transitionLabels(locale);
  const transition = view?.counts.has(change) ? change : "all";
  const options = !view && review.mode==="recurring" ? {...review,mode:"all" as const} : review;
  const filtered = items.filter(item =>
    (state === "all" || state === item.state) &&
    (transition === "all" || view?.byCase.get(item.caseId)?.state === transition) &&
    (!index || index.get(item.caseId)?.some(text => text.includes(needle))));
  const visible = reviewMatches(filtered,runs,options,queue.marked,queue.checked,view?.byCase);
  const title = t("旧错复测", "Retested failures", "舊錯複測", "이전 오답 재평가", "過去の誤答の再評価");
  const all = t("全部", "All", "全部", "전체", "すべて");
  const statuses = retestStates.filter(key => counts[key]);
  const shown = Math.min(limit, visible.length);
  const inspectText = t("查看原答", "Inspect", "檢視原答", "답변 확인", "元の回答を確認");

  function showMore() {
    setLimit(limit + 8);
    // New rows are inserted before the button, which disappears on the final page.
    requestAnimationFrame(() => list.current?.children[limit]?.querySelector<HTMLButtonElement>(".retest-rounds button")?.focus());
  }

  const searchLabel = t("查找题号或题目", "Find by ID or prompt", "查找題號或題目", "번호 또는 문제로 찾기", "番号または問題文で検索");
  return <details className="analysis-pane retest-pane" onToggle={event => {
    if (!event.currentTarget.open && history.state === "reading") history.reset();
  }}>
    <summary className="retest-head">
      <span className="analysis-title">
        <StudioIcon name="history" size={16} />
        <span>{title} · {items.length}</span>
      </span>
      <span className="retest-states">
        {statuses.map(key => (
          <span key={key} className="analysis-badge" data-tone={tone[key]}>{labels[key]} <b>{counts[key]}</b></span>
        ))}
      </span>
      <StudioIcon name="down" size={16} />
    </summary>
    <div className="retest-toolbar">
      <label>
        <StudioIcon name="filter" size={16} />
        <select aria-label={title} value={state}
          onChange={event => { setFilter(event.target.value as typeof filter); setLimit(8); }}>
          <option value="all">{all}</option>
          {statuses.map(key => <option key={key} value={key}>{labels[key]}</option>)}
        </select>
      </label>
      <label className="retest-search">
        <StudioIcon name="search" size={16} />
        <input ref={search} disabled={review.hidePrompts} type="search" value={query} autoComplete="off" dir="auto" maxLength={200}
          aria-label={searchLabel} placeholder={searchLabel}
          onChange={event => { setQuery(event.target.value); setLimit(8); }}/>
      </label>
      <span role="status" aria-atomic="true">
        <span className="sr-only">{state === "all" ? all : labels[state]} · </span>
        {t("已显示", "Shown", "已顯示", "표시", "表示中")} {shown} / {visible.length}
      </span>
    </div>
    <RetestHistoryControl history={history} locale={locale} filter={transition}
      update={next => { setChange(next); setLimit(8);
        if (review.mode==="recurring") setReview({...review,mode:"all"});
      }} />
    {session && <ReviewControls items={items} matches={visible} runs={runs} history={view?.byCase}
      value={options} queue={queue} locale={locale} show={showReview} onShow={setShowReview}
      update={next=>{
        if (next.hidePrompts) setQuery("");
        if (next.mode==="unread") { setFilter("all"); setChange("all"); setQuery(""); }
        setReview(next); setLimit(8);
      }}/>}
    {!visible.length && <div className="retest-empty">
      <p className="analysis-note">{t("没有符合条件的旧错。", "No matching retests.", "沒有符合條件的舊錯。", "일치하는 이전 오답이 없습니다.", "該当する誤答はありません。")}</p>
      <button type="button" className="analysis-action" onClick={() => {
        setFilter("all"); setChange("all"); setQuery(""); setLimit(8);
        setReview({...reviewDefaults,hidePrompts:review.hidePrompts});
        if (review.hidePrompts) list.current?.closest("details")?.querySelector("select")?.focus();
        else search.current?.focus();
      }}>{t("清除筛选", "Clear filters", "清除篩選", "필터 지우기", "絞り込みを解除")}</button>
    </div>}
    <ul ref={list} className="retest-list" onChange={event=>{
      if (options.mode!=="unread" && options.mode!=="flagged") return;
      const origin=event.target as HTMLElement;
      const position=Array.from(event.currentTarget.children).findIndex(row=>row.contains(origin));
      requestAnimationFrame(()=>{
        if (origin.isConnected || document.activeElement!==document.body || !list.current) return;
        const index=Math.min(position,list.current.children.length-1);
        const row=list.current.children[index];
        const target=row?.querySelector<HTMLElement>('input[type="checkbox"]') ??
          list.current.parentElement?.querySelector<HTMLElement>(".retest-empty button");
        target?.focus();
      });
    }}>
      {visible.slice(0,limit).map((item,i) => {
        const displayID = review.hidePrompts ? "#"+(i+1) : item.caseId;
        const prior = view?.byCase.get(item.caseId);
        return <li key={item.caseId}>
          <div className="retest-task">
            <div className="retest-meta">
              <span className="analysis-badge" data-tone={tone[item.state]}>{labels[item.state]}</span>
              <bdi>{displayID}</bdi>
              {item.state !== "human" && <>
                {item.checked > 0 && <span>
                  {t("候选通过", "Candidate passes", "候選通過", "후보 통과", "候補合格")} <b>{item.passed}/{runs}</b>
                </span>}
                {item.checked < runs && <span>{labels.unknown} <b>{runs-item.checked}</b></span>}
              </>}
            </div>
            {!review.hidePrompts && <RetestPrompt text={item.prompt} locale={locale} />}
            {item.issues.length>0 && <div className="retest-meta">
              {item.issues.map(issue=><span className="analysis-badge" data-tone="warn" key={issue}>{issues[issue]}</span>)}
            </div>}
            {session && showReview && <TaskCheck queue={queue} task={item} locale={locale} inspect={inspect} label={displayID}/>}
            {prior && view && <div className="retest-comparison">
              <span>{t("上次 → 本次", "Previous → now", "上次 → 本次", "이전 → 현재", "前回 → 今回")}</span>
              {"previous" in prior && <b>{prior.previous}/{view.previousRuns} → {prior.current}/{runs}</b>}
              <span className="analysis-badge" data-tone={
                prior.state === "recovered" ? "good" : prior.state === "relapsed" ? "bad"
                : prior.state === "variable" ? "warn" : "neutral"
              }>{changes[prior.state]}</span>
            </div>}
          </div>
          <div className="retest-rounds">
            {item.rounds.map(round => (
              <button key={round.id} className="analysis-action" type="button" onClick={() => inspect(round.id)}>
                <span className="sr-only"><bdi>{displayID}</bdi> · </span>
                <span className="shrink-0">{inspectText} {round.round}</span>
                <span className="retest-outcome" data-tone={tone[round.state]}>{round.issue ? issues[round.issue] : labels[round.state]}</span>
                <StudioIcon name="right" size={14} />
              </button>
            ))}
          </div>
        </li>;
      })}
    </ul>
    {shown < visible.length && (
      <button type="button" className="analysis-action retest-more" onClick={showMore}>
        {t("显示更多", "Show more", "顯示更多", "더 보기", "さらに表示")}
        <StudioIcon name="down" size={14} />
      </button>
    )}
    <p className="analysis-note">{t(
      "每题计一次。任一轮当前通过而候选失败，优先标为退步。候选各轮均通过且当前有错，才计为改善。人工评阅单列。",
      "Counted once per task. Any round where only the baseline passes takes priority. Improvement requires the candidate to pass every round and the baseline to miss at least one. Human reviews are separate.",
      "每題計一次。任一輪目前模型通過而候選失敗，優先標為退步。候選各輪均通過且目前模型有錯，才計為改善。人工評閱另列。",
      "문제당 한 번 집계합니다. 한 번이라도 기준 모델만 통과하면 하락입니다. 후보가 매번 통과하고 기준 모델이 한 번 이상 실패해야 개선입니다. 사람 평가는 별도입니다.",
      "1問につき1件です。現行だけが合格した回があれば悪化を優先します。候補が全回合格し現行が1回以上失敗した場合に改善とします。手動評価は別集計です。",
    )}</p>
  </details>;
}
