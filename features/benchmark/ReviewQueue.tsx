"use client";
import { useMemo, useRef, useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { UpgradePair, UpgradeVote } from "./upgrade-report";
import { reviewIndex, reviewStates, selectReviews, type ReviewState } from "./review-queue";

export function ReviewQueue({
  pairs,
  votes,
  locale,
  active,
  saving,
  onReview,
}: {
  pairs: UpgradePair[];
  votes: ReadonlyMap<string, UpgradeVote>;
  locale: AppLocale;
  active: string;
  saving: boolean;
  onReview: (id: string) => void;
}) {
  const t = interfaceText(locale);
  const index = useMemo(() => reviewIndex(pairs, votes), [pairs, votes]);
  const languages = useMemo(() => Array.from(new Set(index.map((r) => r.language).filter(Boolean))), [index]);
  const [state, filter] = useState<ReviewState | "">("");
  const [query, search] = useState("");
  const [language, choose] = useState("");
  const [critical, requireCritical] = useState(false);
  const [page, setPage] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const lead = useRef<HTMLButtonElement>(null);
  const result = useMemo(
    () => selectReviews(index, language, critical, query, state),
    [index, language, critical, query, state],
  );
  const size = 6;
  const last = Math.max(0, Math.ceil(result.rows.length / size) - 1);
  const current = Math.min(last, page);
  const go = (next: number) => {
    setPage(next);
    requestAnimationFrame(() => lead.current?.focus());
  };
  const labels: Record<ReviewState, string> = {
    pending: t("待评", "Pending", "待評", "미평가", "未評価"),
    skipped: t("已跳过", "Skipped", "已跳過", "건너뜀", "スキップ済み"),
    unchecked: t("待核事实", "Facts unchecked", "待核事實", "사실 미확인", "事実未確認"),
    facts: t("有事实错误", "Factual error", "有事實錯誤", "사실 오류", "事実誤認"),
    changed: t("换边改选", "Order flip", "換邊改選", "순서 변경 후 번복", "入れ替え後に変更"),
    disagree: t("人机分歧", "Judge disagreed", "人機分歧", "심사 모델과 불일치", "判定モデルと不一致"),
    missed: t(
      "裁判漏判事实错误",
      "Judge missed an error",
      "裁判漏判事實錯誤",
      "심사 모델이 놓친 오류",
      "判定モデルの見逃し",
    ),
    unbound: t("待对照裁判", "No judge comparison", "待對照裁判", "심사 대조 전", "判定と未照合"),
    locked: t("已锁定", "Locked", "已鎖定", "잠김", "確定済み"),
  };
  const all = t("全部", "All", "全部", "전체", "すべて");
  if (index.length < 2) return null;
  return (
    <details className="analysis-pane review-queue">
      <summary>
        <span className="analysis-title">
          <StudioIcon name="filter" size={16} />
          {t("筛选盲评答卷", "Filter blind reviews", "篩選盲評答卷", "익명 평가 필터", "匿名評価を絞り込む")}
        </span>
      </summary>
      <div className="audit-tools">
        <label>
          {t(
            "查找题干或场景",
            "Prompt or scenario",
            "尋找題幹或場景",
            "문제 또는 시나리오",
            "問題文または場面",
          )}
          <input
            type="search"
            ref={field}
            autoComplete="off"
            value={query}
            maxLength={256}
            dir="auto"
            onChange={(e) => {
              search(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <label>
          {t("评阅状态", "Review status", "評閱狀態", "평가 상태", "評価状況")}
          <select
            value={state}
            onChange={(e) => {
              filter(e.target.value as ReviewState | "");
              setPage(0);
            }}
          >
            <option value="">
              {all} · {result.total}
            </option>
            {reviewStates.map((s) => (
              <option value={s} key={s}>
                {labels[s]} · {result.counts.get(s) ?? 0}
              </option>
            ))}
          </select>
        </label>
        {!!languages.length && (
          <label>
            {t("回答语言", "Answer language", "回答語言", "응답 언어", "回答言語")}
            <select
              value={language}
              onChange={(e) => {
                choose(e.target.value);
                setPage(0);
              }}
            >
              <option value="">{all}</option>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="analysis-head">
        <label>
          <input
            type="checkbox"
            checked={critical}
            onChange={(e) => {
              requireCritical(e.target.checked);
              setPage(0);
            }}
          />{" "}
          {t("只看关键题", "Critical only", "只看關鍵題", "핵심 문제만", "重要問題のみ")}
        </label>
        <span role="status">
          {result.rows.length
            ? result.rows.length + " / " + index.length
            : t(
                "没有符合条件的答卷",
                "No matching pairs",
                "沒有符合條件的答卷",
                "조건에 맞는 답변 없음",
                "該当する回答なし",
              )}
        </span>
        <button
          className="analysis-action"
          type="button"
          onClick={() => {
            search("");
            choose("");
            filter("");
            requireCritical(false);
            setPage(0);
            field.current?.focus();
          }}
        >
          {t("重置筛选", "Reset filters", "重設篩選", "필터 초기화", "絞り込みを解除")}
        </button>
      </div>
      {result.rows.slice(current * size, (current + 1) * size).map((r, i) => (
        <button
          key={r.id}
          type="button"
          className="review-jump"
          ref={i === 0 ? lead : undefined}
          disabled={saving}
          aria-current={active === r.id ? "true" : undefined}
          onClick={() => onReview(r.id)}
        >
          <span>
            <b>#{r.number}</b> · {t("轮次", "Round", "輪次", "회차", "回")} {r.round}
            {r.language && (
              <>
                {" "}
                · <bdi>{r.language}</bdi>
              </>
            )}
          </span>
          <bdi>
            {Array.from(r.prompt.slice(0, 124)).slice(0, 60).join("")}
            {r.prompt.length > 60 ? "…" : ""}
          </bdi>
          <span>
            {r.flags.map((f) => (
              <span key={f} className="analysis-badge" data-tone={f === "missed" ? "bad" : undefined}>
                {labels[f]}
              </span>
            ))}
            <StudioIcon name="arrow" size={14} />
          </span>
        </button>
      ))}
      {last > 0 && (
        <div className="analysis-head">
          <button
            type="button"
            className="analysis-action"
            disabled={!current || saving}
            onClick={() => go(current - 1)}
          >
            {t("上一页", "Previous page", "上一頁", "이전 페이지", "前のページ")}
          </button>
          <span>
            {current + 1} / {last + 1}
          </span>
          <button
            type="button"
            className="analysis-action"
            disabled={current === last || saving}
            onClick={() => go(current + 1)}
          >
            {t("下一页", "Next page", "下一頁", "다음 페이지", "次のページ")}
          </button>
        </div>
      )}
    </details>
  );
}
