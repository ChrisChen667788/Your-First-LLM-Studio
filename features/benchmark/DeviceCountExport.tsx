"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import css from "./DeviceInsight.module.css";

export function DeviceCountExport({
  preview,
  file,
}: {
  preview: string;
  file: "concurrency-counts.json" | "startup-status.json" | "judgement-changes.json";
}) {
  const t = useInterfaceText();
  return (
    <details data-count-preview="" className={css.row}>
      <summary>
        {t(
          "预览并保存状态与计数",
          "Preview and save status and counts",
          "預覽並儲存狀態與計數",
          "상태 및 건수 미리보기와 저장",
          "状態と件数を確認して保存",
        )}
      </summary>
      <p>
        {t(
          "仅包含当前复查的分类与计数。请先确认可以分享。",
          "Only categories and counts from this review are included. Check before sharing.",
          "僅包含本次複查的分類與計數。請先確認可以分享。",
          "현재 검토의 분류와 건수만 포함됩니다. 공유 전에 확인하세요.",
          "現在の確認結果の分類と件数のみです。共有前にご確認ください。",
        )}
      </p>
      <pre dir="ltr" className="my-2 whitespace-pre-wrap break-all">
        {preview}
      </pre>
      <button
        type="button"
        className="analysis-action"
        onClick={() => {
          const href = URL.createObjectURL(new Blob([preview], { type: "application/json" }));
          const link = document.createElement("a");
          link.href = href;
          link.download = file;
          link.click();
          setTimeout(() => URL.revokeObjectURL(href), 1500);
        }}
      >
        {t("保存 JSON", "Save JSON", "儲存 JSON", "JSON 저장", "JSON を保存")}
      </button>
    </details>
  );
}
