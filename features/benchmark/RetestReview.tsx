"use client";

import React, { useState } from "react";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { CandidateTransition } from "./retest-history";
import { reviewIssues, type RetestTask } from "./retest-coverage";
import { reviewSummary, wrongRound, type ReviewOptions } from "./retest-review";

export function issueNames(locale: AppLocale) {
  const t = interfaceText(locale);
  return {
    dispatch:t("派发待核","Dispatch unknown","派發待核","전송 미확인","送信未確認"),
    incomplete:t("缺答或缺轮次","Missing answer or round","缺答或缺輪次","답변 또는 회차 누락","回答・回数の不足"),
    truncated:t("回答截断","Truncated answer","回答截斷","답변 잘림","回答の切り詰め"),
    failed:t("请求失败","Request failed","請求失敗","요청 실패","リクエスト失敗"),
    grading:t("未能判分","Unscored","未能判分","미채점","未採点"),
    conflict:t("记录不一致","Conflicting records","記錄不一致","기록 불일치","記録の不一致"),
    checkpoint:t("含复用答卷","Includes a saved answer","含沿用答卷","저장 답변 포함","保存済み回答あり"),
  };
}

export function useReviewQueue() {
  const [marked, setMarked] = useState(new Set<string>());
  const [checked, setChecked] = useState(new Set<string>());
  function add(ids: string[]) {
    setMarked(prior=>new Set([...prior,...ids]));
  }
  function remove(ids: string[]) {
    const next = (prior:Set<string>) => {
      const copy = new Set(prior);
      ids.forEach(id=>copy.delete(id));
      return copy;
    };
    setMarked(next);
    setChecked(next);
  }
  function mark(id:string) {
    setChecked(prior=>{
      const copy = new Set(prior);
      if (copy.has(id)) copy.delete(id);
      else copy.add(id);
      return copy;
    });
  }
  return { marked, checked, add, remove, mark };
}
type Queue = ReturnType<typeof useReviewQueue>;

export function TaskCheck({queue, task, locale, label, inspect}: {
  queue:Queue; task:RetestTask; locale:AppLocale; label:string; inspect:(id:string)=>void;
}) {
  const t = interfaceText(locale);
  const id = task.caseId;
  const first = wrongRound(task);
  return <div className="retest-meta">
    <label className="inline-flex min-h-9 items-center gap-2">
      <input type="checkbox" checked={queue.marked.has(id)} onChange={e=>e.target.checked?queue.add([id]):queue.remove([id])}/>
      {t("加入复核","Flag","加入複核","검토에 추가","確認対象に追加")}
      <span className="sr-only"> · <bdi>{label}</bdi></span>
    </label>
    {queue.marked.has(id) && <label className="inline-flex min-h-9 items-center gap-2">
      <input type="checkbox" checked={queue.checked.has(id)} onChange={()=>queue.mark(id)}/>
      {t("已复核","Reviewed","已複核","검토 완료","確認済み")}
      <span className="sr-only"> · <bdi>{label}</bdi></span>
    </label>}
    {first && task.rounds.length>1 && <button type="button" className="analysis-action" onClick={()=>inspect(first.id)}>
      {t("首轮失分","First miss","首次失分","첫 오답","最初の失点")} · {first.round}
      <span className="sr-only"> · <bdi>{label}</bdi></span>
    </button>}
  </div>;
}

export function ReviewControls({items, matches, runs, history, value, update, queue, locale, show, onShow}: {
  items:RetestTask[]; matches:RetestTask[]; runs:number; history?:Map<string,CandidateTransition>;
  value: ReviewOptions; update:(options:ReviewOptions)=>void; queue:Queue; locale:AppLocale;
  show:boolean; onShow:(show:boolean)=>void;
}) {
  const t = interfaceText(locale);
  const issues=issueNames(locale);
  const modes = {
    all:t("全部题目","All tasks","全部題目","전체 문제","すべての問題"),
    wrong:t("候选至少错一轮","Any candidate miss","候選至少錯一輪","후보 오답 1회 이상","候補に誤答あり"),
    mixed:t("候选有对有错","Candidate passed and missed","候選有對有錯","후보 정답과 오답 혼재","候補の合否が混在"),
    gaps:t("需要核验","Needs verification","需要核驗","확인 필요","要検証"),
    required:t("必过题失分或缺答","Required task at risk","必過題失分或缺答","필수 문제 오답 또는 누락","必須問題の失点・欠落"),
    recurring:t("前后候选都全错","Failed every round both times","前後候選皆全錯","두 평가 모두 전 회차 오답","前回も今回も全回不合格"),
    flagged:t("已加入复核","Flagged","已加入複核","검토 대상","確認対象"),
    unread:t("尚未复核","Awaiting review","尚未複核","검토 대기","未確認"),
  };
  const orders = {
    risk:t("风险优先","Risk first","風險優先","위험 우선","リスク順"),
    misses:t("失分轮次最多","Most misses","失分輪次最多","오답 많은 순","失点が多い順"),
    "first-miss":t("最早失分","Earliest miss","最早失分","첫 오답 순","初回失点順"),
    identifier:t("题号","Task ID","題號","문제 번호","問題番号"),
  };
  const result = reviewSummary(matches,runs,history);
  const delta = result.previousCandidate;
  const status = t("复核清单","Review checklist","複核清單","검토 목록","確認リスト");
  return <details className="retest-prior" open={show} onToggle={e=>onShow(e.currentTarget.open)}>
    <summary className="cursor-pointer text-sm">{status} · {queue.checked.size}/{queue.marked.size}
      {value.mode!=="all" && " · "+modes[value.mode]}{value.issue!=="all" && " · "+issues[value.issue]}</summary>
    {show && <>
      <div className="retest-toolbar mt-2">
        <label>{t("范围","Scope","範圍","범위","範囲")}
          <select className="min-w-0" value={value.mode} onChange={e=>update({...value,mode:e.target.value as ReviewOptions["mode"]})}>
            {Object.entries(modes).filter(([key])=>key!=="recurring" || !!history)
              .map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>{t("记录问题","Record issue","記錄問題","기록 문제","記録の問題")}
          <select className="min-w-0" value={value.issue} onChange={e=>update({...value,issue:e.target.value as ReviewOptions["issue"]})}>
            <option value="all">{t("不限","Any","不限","모두","すべて")}</option>
            {reviewIssues.filter(i=>items.some(task=>task.issues.includes(i))).map(i=>
              <option key={i} value={i}>{issues[i]}</option>)}
          </select>
        </label>
        <label>{t("排序","Order","排序","정렬","並び順")}
          <select className="min-w-0" value={value.order} onChange={e=>update({...value,order:e.target.value as ReviewOptions["order"]})}>
            {Object.entries(orders).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      <div className="retest-meta mt-3">
        <label className="inline-flex min-h-9 items-center gap-2">
          <input type="checkbox" checked={value.hidePrompts} onChange={e=>update({...value,hidePrompts:e.target.checked})}/>
          {t("本列表隐藏题号和题目","Hide IDs and prompts in this list","本清單隱藏題號和題目","이 목록에서 번호와 문제 숨기기","この一覧で問題番号・設問を隠す")}
        </label>
      </div>
      <p className="analysis-note">
        {t("匹配题目","Matching tasks","符合題目","일치 문제","該当する問題")} {result.tasks} · {t("来源组","Source groups","來源群組","출처 그룹","出典グループ")} {result.sourceGroups} · {t("判分轮次","Scored rounds","判分輪次","채점 회차","採点済み回数")} {result.scoredRounds} · {t("候选失分轮次","Candidate misses","候選失分輪次","후보 오답 횟수","候補の失点回数")} {result.candidateMisses}
      </p>
      {delta && <p className="analysis-note">
        {t("前后可比","Comparable","前後可比","비교 가능","比較可能")} {delta.matched}/{result.tasks} · {t("修复","Recovered","修復","개선","改善")} {delta.fixed} · {t("两次全错","Still wrong","兩次全錯","모두 오답","両方で全回不合格")} {delta.persistent} · {t("复发","Relapsed","復發","재발","再発")} {delta.relapsed} · {t("波动","Mixed","波動","변동","変動")} {delta.mixed}
      </p>}
      <div className="retest-toolbar mt-3">
        <button type="button" className="analysis-action" disabled={!matches.some(task=>!queue.marked.has(task.caseId))}
          onClick={()=>queue.add(matches.map(task=>task.caseId))}>
          {t("加入所有匹配题","Flag all matches","加入所有符合題目","일치 문제 모두 추가","該当項目をすべて追加")} · {matches.length}
        </button>
        {queue.marked.size>0 && <button type="button" className="analysis-action" onClick={()=>update({...value,mode:"unread",issue:"all"})}>
          {t("只看待复核","Review remaining","只看待複核","남은 항목 검토","未確認のみ")} · {queue.marked.size-queue.checked.size}
        </button>}
        {queue.checked.size>0 && <button type="button" className="analysis-action" onClick={()=>queue.remove([...queue.checked])}>
          {t("移出已复核","Remove reviewed","移出已複核","완료 항목 제외","確認済みを除外")}
        </button>}
      </div>
      <p className="analysis-note">{t(
        "仅保留在当前页面。不会更改评分、错例库或下次抽样。",
        "This page only. Scores, saved failures and future sampling stay unchanged.",
        "僅保留在目前頁面。不會變更評分、錯例庫或下次抽樣。",
        "현재 페이지에서만 유지됩니다. 점수, 저장된 오답, 다음 표본은 변경되지 않습니다.",
        "この画面のみ。採点、保存済みの誤答、次回の抽出には影響しません。")}</p>
      <details className="mt-2">
        <summary className="cursor-pointer">{t("查看仅含计数的摘要","Inspect counts only","檢視僅含計數的摘要","집계만 보기","集計のみ表示")}</summary>
        <textarea readOnly dir="ltr" spellCheck={false} className="mt-2 w-full min-w-0 font-mono text-xs" rows={8}
          aria-label={t("筛选结果计数","Filtered counts","篩選結果計數","필터 집계","絞り込み件数")}
          value={JSON.stringify(result,null,2)} onFocus={e=>e.target.select()}/>
      </details>
    </>}
  </details>;
}
