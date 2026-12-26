"use client";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";

export function AdminBenchmarkRunNotePanel({
  locale,
  entryId,
  runNote,
  summary,
  copyState,
  onCopy,
}: {
  locale: AppLocale;
  entryId: string;
  runNote: string;
  summary: string;
  copyState?: { key: string; tone: "success" | "error" } | null;
  onCopy: (value: string, key: string) => void | Promise<void>;
}) {
  const t = interfaceText(locale);
  const copyKey = `history-run-note:${entryId}`;
  return (
    <details className="rounded-2xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-3 text-sm text-cyan-50">
      <summary className="cursor-pointer list-none">
        <div className="space-y-1">
          <p className="text-xs font-semibold  text-cyan-100">{t("运行备注", "Run note", "執行備註", "실행 메모", "実行メモ")}</p>
          <p className="text-xs leading-5 text-cyan-100/75">{summary}</p>
        </div>
      </summary>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs leading-5 text-cyan-100/75">
          {t("保留并排对比时的审阅记录。", "Review notes saved during comparison.", "保留並排對比時的審閱記錄。", "비교할 때 저장한 검토 메모입니다.", "比較時に保存した確認メモです。")}
        </p>
        <button type="button" aria-live="polite" onClick={() => void onCopy(runNote, copyKey)} className="rounded-lg border border-cyan-200/20 bg-cyan-400/10 px-3 py-1.5 text-xs font-semibold  text-cyan-50 transition hover:border-cyan-200/35 hover:bg-cyan-400/20">
          {copyState?.key === copyKey
            ? copyState.tone === "success"
              ? t("已复制", "Copied", "已複製", "복사됨", "コピー済み")
              : t("复制失败", "Copy failed", "複製失敗", "복사 실패", "コピー失敗")
            : t("复制备注", "Copy run note", "複製備註", "메모 복사", "メモをコピー")}
        </button>
      </div>
      <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-3 text-xs leading-6 text-slate-200">{runNote}</pre>
    </details>
  );
}
