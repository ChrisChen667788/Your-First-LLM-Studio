"use client";

import React, { useEffect, useRef, useState } from "react";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { UpgradeSession } from "./upgrade-session";
import type { CandidateTransition, RetestHistory } from "./retest-history";
import { transitionOf, type RetestTask } from "./retest-coverage";

export const transitions = [
  "relapsed", "still-wrong", "variable", "recovered", "still-pass",
  "conditions", "unverified", "no-match", "ambiguous", "manual",
] as const;
export type TransitionFilter = CandidateTransition["state"] | "all";

export function transitionLabels(locale: AppLocale) {
  const t = interfaceText(locale);
  return {
    all: t("全部变化", "All changes", "全部變化", "모든 변화", "すべての変化"),
    recovered: t("由全错到全对", "All failed → all passed", "由全錯到全對", "모두 오답 → 모두 정답", "全回不合格 → 全回合格"),
    relapsed: t("由全对到全错", "All passed → all failed", "由全對到全錯", "모두 정답 → 모두 오답", "全回合格 → 全回不合格"),
    "still-wrong": t("两次全错", "Failed both times", "兩次全錯", "두 평가 모두 오답", "両評価とも全回不合格"),
    "still-pass": t("两次全对", "Passed both times", "兩次全對", "두 평가 모두 정답", "両評価とも全回合格"),
    variable: t("轮间有波动", "Mixed rounds", "輪次間有波動", "회차별 차이 있음", "回ごとに合否が異なる"),
    manual: t("需人工复核", "Manual check", "需人工複核", "직접 확인 필요", "手動確認が必要"),
    conditions: t("运行条件已变", "Settings changed", "執行條件已變", "실행 조건 변경", "実行条件が変更済み"),
    unverified: t("答卷待核", "Results unverified", "答卷待核", "답변 미확인", "回答が未確認"),
    "no-match": t("上次无相同题目", "No matching task", "上次無相同題目", "일치하는 이전 문제 없음", "前回に同じ問題なし"),
    ambiguous: t("题目重复", "Duplicate task", "題目重複", "중복 문제", "問題が重複"),
  };
}

function bindEntries(data: RetestHistory, session: UpgradeSession, logId: string, items: RetestTask[]) {
  if (data.manifest !== session.plan.manifestDigest || data.logId !== logId ||
      !Array.isArray(data.entries) || data.entries.length !== session.plan.selected.length ||
      !Number.isInteger(data.previousRuns) || data.previousRuns < 1 || data.previousRuns > 10 ||
      data.currentRuns !== session.plan.rounds) return null;
  const positions = new Map(session.plan.selected.map((item, i) => [item.caseId, i]));
  const byCase = new Map<string, CandidateTransition>();
  const counts = new Map<TransitionFilter, number>();
  for (const item of items) {
    const row = data.entries[positions.get(item.caseId) ?? -1];
    if (!row || !transitions.includes(row.state)) return null;
    const scored = ["relapsed", "recovered", "still-pass", "still-wrong", "variable"].includes(row.state);
    if (scored && (!("previous" in row) || !Number.isInteger(row.previous) ||
        row.previous < 0 || row.previous > data.previousRuns || row.current !== item.passed ||
        item.checked !== data.currentRuns || item.state === "human" ||
        row.state !== transitionOf(row.previous, data.previousRuns, row.current, data.currentRuns))) return null;
    if (!scored && ("previous" in row || "current" in row)) return null;
    byCase.set(item.caseId, row);
    counts.set(row.state, (counts.get(row.state) ?? 0) + 1);
  }
  return { byCase, counts, previousRuns: data.previousRuns };
}

type ReadState = "idle" | "reading" | "stale" | "failed";
export function useRetestHistory(session: UpgradeSession | undefined, logId: string | undefined, items: RetestTask[]) {
  const [state, setState] = useState<ReadState>("idle");
  const [view, setView] = useState<ReturnType<typeof bindEntries>>(null);
  const controller = useRef<AbortController | null>(null);
  const job = session?.jobs.evaluation;
  const available = !!(session?.plan.input.reuseOf && session.plan.manifestDigest &&
    job?.status === "completed" && !job.retryable && logId && items.some(row => row.state !== "human"));

  useEffect(() => () => controller.current?.abort(), [session?.id, logId]);
  function reset() {
    controller.current?.abort();
    controller.current = null;
    setState("idle");
    setView(null);
  }
  async function read() {
    if (!available || !session || !logId) return;
    const ctrl = new AbortController();
    controller.current?.abort();
    controller.current = ctrl;
    setState("reading");
    try {
      const url = new URLSearchParams({ view: "retest", id: session.id });
      const res = await fetch("/api/benchmarks/upgrade?" + url, { cache: "no-store", signal: ctrl.signal });
      if (!res.ok) {
        if (!ctrl.signal.aborted) setState(res.status === 409 ? "stale" : "failed");
        return;
      }
      const data = await res.json();
      if (ctrl.signal.aborted) return;
      const bound = bindEntries(data, session, logId, items);
      setView(bound);
      setState(bound ? "idle" : "stale");
    } catch {
      if (!ctrl.signal.aborted) setState("failed");
    } finally {
      if (controller.current === ctrl) controller.current = null;
    }
  }
  return { available, state, view: available ? view : null, reset, read };
}

export function RetestHistoryControl({ history, locale, filter, update }: {
  history: ReturnType<typeof useRetestHistory>; locale: AppLocale; filter: TransitionFilter;
  update: (filter: TransitionFilter) => void;
}) {
  const { available, state, view, read, reset } = history;
  if (!available) return null;
  const t = interfaceText(locale);
  const labels = transitionLabels(locale);
  const error = state === "failed" || state === "stale";
  return <div className="retest-prior">
    <div className="retest-toolbar">
      <button className="analysis-action" type="button" aria-expanded={!!view} onClick={() => {
        if (view || state === "reading") { reset(); update("all"); }
        else void read();
      }}>
        {view ? t("只看本次", "Current comparison only", "只看本次", "이번 평가만 보기", "今回のみ表示")
          : state === "reading" ? t("取消读取", "Cancel loading", "取消讀取", "불러오기 취소", "読み込みを中止")
          : error ? t("重新核对", "Retry comparison", "重新核對", "다시 확인", "再確認")
          : t("与上次候选对照", "Compare with previous candidate", "與上次候選對照", "이전 후보와 비교", "前回の候補と比較")}
      </button>
      {view && <select value={filter} aria-label={t("跨次变化", "Change since last comparison", "跨次變化", "이전 평가 대비 변화", "前回からの変化")}
        onChange={event => update(event.target.value as TransitionFilter)}>
        <option value="all">{labels.all} · {view.byCase.size}</option>
        {transitions.filter(key => view.counts.has(key)).map(key =>
          <option key={key} value={key}>{labels[key]} · {view.counts.get(key)}</option>)}
      </select>}
    </div>
    {state === "reading" && <p role="status" className="analysis-note">
      {t("正在核对两份答卷…", "Checking both runs…", "正在核對兩份答卷…", "두 평가를 확인하는 중…", "両方の回答を確認中…")}
    </p>}
    {error && <p role="alert" className="analysis-note">{state === "stale"
      ? t("记录已变化或原答缺失。请重新打开报告。", "A run changed or answers are missing. Reopen the report.", "記錄已變更或原答缺失。請重新開啟報告。", "기록이 변경되었거나 답변이 없습니다. 보고서를 다시 여세요.", "記録が変わったか元の回答がありません。レポートを開き直してください。")
      : t("暂时无法读取上次记录，请检查本地服务。", "Could not load the previous run. Check the local service.", "暫時無法讀取上次記錄，請檢查本機服務。", "이전 기록을 불러오지 못했습니다. 로컬 서비스를 확인하세요.", "前回の記録を読み込めません。ローカルサービスを確認してください。")}
    </p>}
    {view && <p role="status" className="analysis-note">{t(
      "每题首行是本次两款模型的结果。下方对照上次与本次候选的通过轮数，不计入新题成绩。",
      "Each task starts with this run’s results for both models. Below it, compare candidate passes across runs. These do not count toward new-task scores.",
      "每題首行是本次兩款模型的結果。下方對照上次與本次候選的通過輪數，不計入新題成績。",
      "첫 줄은 이번 평가의 두 모델 결과입니다. 아래는 이전과 이번 후보의 통과 횟수이며 새 문제 점수에서 제외됩니다.",
      "1行目は今回の両モデルの結果です。その下で前回と今回の候補の合格回数を比較できます。新規問題の成績には含めません。",
    )}</p>}
  </div>;
}
