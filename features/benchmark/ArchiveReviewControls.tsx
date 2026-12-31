import React, { useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { ArchiveItem } from "./archive-review";
import styles from "./AnswerContract.module.css";
import local from "./ArchiveReview.module.css";

export type ReviewProps = { items: readonly ArchiveItem[]; locale: AppLocale; inspect: (id: string) => void };

type NavigationRow = { id: string; number: number; round: number };
export function ResultList<Row extends NavigationRow>({
  locale,
  rows,
  inspect,
  title,
  body,
}: Pick<ReviewProps, "locale" | "inspect"> & {
  rows: Row[];
  title: (row: Row) => React.ReactNode;
  body: (row: Row) => React.ReactNode;
}) {
  const t = interfaceText(locale);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / 5)),
    current = Math.min(page, pages);
  return (
    <>
      <div className={styles.flex}>
        <span role="status" aria-atomic="true">
          {t("符合筛选", "Matches", "符合篩選", "검색 결과", "該当件数")} · {rows.length}
          {pages > 1 && (
            <>
              {" "}
              · {t("页", "Page", "頁", "페이지", "ページ")} {current} / {pages}
            </>
          )}
        </span>
        {pages > 1 && (
          <>
            <button
              className="analysis-action"
              type="button"
              data-review-prev
              disabled={current === 1}
              onClick={() => setPage(current - 1)}
            >
              {t("上一页", "Previous page", "上一頁", "이전 페이지", "前ページ")}
            </button>
            <button
              className="analysis-action"
              type="button"
              data-review-next
              disabled={current === pages}
              onClick={() => setPage(current + 1)}
            >
              {t("下一页", "Next page", "下一頁", "다음 페이지", "次ページ")}
            </button>
          </>
        )}
      </div>
      {rows.slice((current - 1) * 5, current * 5).map((row) => (
        <div key={row.number} className={styles.row} data-review-row>
          <div className={styles.flex}>
            <button type="button" className="analysis-action" data-review-jump onClick={() => inspect(row.id)}>
              {t("查看原答", "Open answers", "查看原答", "원본 답변 보기", "元の回答")} #{row.number}
              {" · "}
              {t("轮次", "Round", "輪次", "회차", "回")} {row.round}
            </button>
            <strong>{title(row)}</strong>
          </div>
          <div className={local.rows}>{body(row)}</div>
        </div>
      ))}
    </>
  );
}

export function CountPreview({
  locale,
  kind,
  counts,
}: {
  locale: AppLocale;
  kind: "delivery" | "identity" | "stability" | "conversation" | "grade-impact";
  counts: Record<string, unknown>;
}) {
  const t = interfaceText(locale);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const label =
    kind === "grade-impact"
      ? t("预览重判统计", "Preview regrade counts", "預覽重判統計", "재채점 집계 미리 보기", "再採点の集計を確認")
      : kind === "conversation"
      ? t(
          "预览导入与选择计数",
          "Preview import and selection counts",
          "預覽匯入與選擇計數",
          "가져오기와 선택 집계 보기",
          "読込と選択の件数を確認",
        )
      : t(
          "预览本场景全部计数",
          "Preview all scenario counts",
          "預覽本情境所有計數",
          "전체 시나리오 집계 미리 보기",
          "シナリオ全件の集計を確認",
        );
  const json = open ? JSON.stringify(counts, null, 2) : "";
  function save() {
    setFailed(false);
    try {
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      try {
        const link = document.createElement("a");
        link.download = kind + "-counts.json";
        link.href = url;
        link.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      }
    } catch {
      setFailed(true);
    }
  }
  return (
    <div className={styles.row}>
      <div className={styles.flex}>
        <button
          type="button"
          className="analysis-action"
          aria-expanded={open}
          data-review-preview
          onClick={() => {
            setOpen(!open);
            setFailed(false);
          }}
        >
          {label}
        </button>
        {open && (
          <button className="analysis-action" data-review-download type="button" onClick={save}>
            {t("保存计数", "Save counts", "儲存計數", "집계 저장", "集計を保存")} · JSON
          </button>
        )}
      </div>
      <span>
        {t(
          "仅含数量，不含题目、原答、编号或模型名称。",
          "Counts only. Tasks, answers, IDs and model names are excluded.",
          "僅含數量，不含題目、原答、編號或模型名稱。",
          "집계 수치만 포함합니다. 문제, 답변, ID, 모델명은 제외됩니다.",
          "件数のみ。問題、回答、ID、モデル名は含みません。",
        )}
      </span>
      {open && (
        <pre data-review-json className={local.preview} role="region" aria-label={label} tabIndex={0}>
          {json}
        </pre>
      )}
      {failed && (
        <p role="alert">
          {t(
            "保存失败，请重试。",
            "Save failed. Try again.",
            "儲存失敗，請重試。",
            "저장에 실패했습니다. 다시 시도하세요.",
            "保存できませんでした。再試行してください。",
          )}
        </p>
      )}
    </div>
  );
}
