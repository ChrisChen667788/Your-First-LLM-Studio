"use client";

import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { BenchmarkReleaseEvidenceSummary } from "./contracts";
import {
  benchmarkReportMatchSourceClass,
  formatBenchmarkReportMatchSource,
} from "./release-evidence-formatters";
import type { AgentBenchmarkReleaseEvidence } from "@/lib/agent/types";

type AdminBenchmarkReleaseEvidencePanelProps = {
  locale: AppLocale;
  entries: AgentBenchmarkReleaseEvidence[];
  summary?: BenchmarkReleaseEvidenceSummary;
  pendingRunId: string;
  contextWindowLabel: string;
  onOpenMarkdown: (entry: AgentBenchmarkReleaseEvidence) => void;
  onRemovePin: (entry: AgentBenchmarkReleaseEvidence) => void | Promise<void>;
};

export function AdminBenchmarkReleaseEvidencePanel({
  locale,
  entries,
  summary,
  pendingRunId,
  contextWindowLabel,
  onOpenMarkdown,
  onRemovePin,
}: AdminBenchmarkReleaseEvidencePanelProps) {
  const t = interfaceText(locale);
  const modes = {
    prompt: t("提示词", "Prompt", "提示詞", "프롬프트", "プロンプト"),
    dataset: t("数据集", "Dataset", "資料集", "데이터셋", "データセット"),
    suite: t("评测集", "Suite", "評測集", "평가 모음", "評価セット"),
  };
  return (
    <section className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="text-sm text-slate-300">{t("发布依据", "Release evidence", "發布依據", "출시 근거", "リリースの根拠")}</p>
          <p className="mt-1 text-xs leading-6 text-slate-400">
            {t("已固定的评测记录用于发布审阅和来源摘要。", "Pinned runs support release review and source notes.", "已固定的評測記錄用於發布審閱與來源摘要。", "고정한 평가 기록은 출시 검토 및 출처 요약에 사용됩니다.", "固定した評価記録をリリースの確認と出典のまとめに使用します。")}
          </p>
        </div>
        <span className="text-xs text-slate-400">{entries.length}</span>
      </div>
      {summary ? (
        <div className="mt-3 rounded-2xl border border-cyan-300/15 bg-cyan-300/10 p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
            <div>
              <p className="text-xs text-cyan-200">{t("发布说明摘要", "Release note summary", "發布說明摘要", "출시 노트 요약", "リリースノートの概要")}</p>
              <p className="mt-2 text-sm leading-6 text-slate-300">
                {t("成功样本", "Successful samples", "成功樣本", "성공한 표본", "成功したサンプル")} · {summary.totals.okRuns}/{summary.totals.totalRuns} · {t("评测对象", "Targets", "評測對象", "평가 대상", "評価対象")} {summary.totals.targetCount}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 xl:min-w-[440px]">
              {[
                [t("已匹配", "Matched", "已配對", "일치", "一致"), `${summary.totals.matchedRunCount}/${summary.totals.evidenceCount}`],
                [t("分组", "Groups", "群組", "그룹", "グループ"), String(summary.totals.groupCount)],
                [t("成功率", "Success", "成功率", "성공률", "成功率"), `${summary.totals.successRatePct}%`],
                [t("失败 / 跳过", "Failed / skipped", "失敗 / 跳過", "실패 / 건너뜀", "失敗 / スキップ"), `${summary.totals.failedRuns}/${summary.totals.skippedRuns}`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                  <p className="text-xs text-slate-400">{label}</p>
                  <p className="mt-1 text-sm font-semibold text-white">{value}</p>
                </div>
              ))}
            </div>
          </div>
          {!!summary.totals.missingRunCount && <p className="mt-3 text-xs text-amber-100">
            {t("找不到对应历史记录", "Missing historical runs", "找不到對應歷程記錄", "해당 기록 없음", "対応する履歴なし")} · {summary.totals.missingRunCount}
          </p>}
          {!!summary.releaseNoteDraft.length && <details className="mt-3 text-xs text-slate-300">
            <summary className="cursor-pointer">{t("查看发布说明草稿原文", "View original release note draft", "檢視發布說明草稿原文", "출시 노트 초안 원문 보기", "リリースノート原稿を表示")}</summary>
            <ul className="mt-2 space-y-1 leading-5 [overflow-wrap:anywhere]" lang="en">
              {summary.releaseNoteDraft.map((line, index) => <li key={index} dir="auto">{line}</li>)}
            </ul>
          </details>}
        </div>
      ) : null}
      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        {entries.length ? entries.map((entry) => (
          <article key={`release-evidence:${entry.id}`} className="min-w-0 rounded-xl border border-white/10 bg-slate-950/70 p-4 [overflow-wrap:anywhere]">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-base font-semibold text-white">{entry.title || entry.suiteLabel || entry.datasetLabel || entry.promptSetLabel || entry.prompt}</p>
                  <span className={`rounded-lg border px-2.5 py-1 text-xs ${benchmarkReportMatchSourceClass(entry.matchSource)}`}>
                    {formatBenchmarkReportMatchSource(locale, entry.matchSource)}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-xs text-slate-400">
                  <p>{t("固定时间", "Pinned at", "固定時間", "고정 시각", "固定日時")}: {new Date(entry.pinnedAt).toLocaleString(locale)}</p>
                  <p>{t("生成时间", "Run generated at", "產生時間", "생성 시각", "作成日時")}: {new Date(entry.generatedAt).toLocaleString(locale)}</p>
                  <p>{t("运行编号", "Run ID", "執行編號", "실행 ID", "実行 ID")} · <span className="font-mono text-slate-300">{entry.runId}</span></p>
                </div>
              </div>
              <div className="grid gap-3 text-xs text-slate-400 sm:grid-cols-2 xl:min-w-[300px] xl:grid-cols-3">
                <div><p className="text-slate-400">{t("模式", "Mode", "模式", "모드", "モード")}</p><p className="mt-2 text-sm text-white">{entry.benchmarkMode ? modes[entry.benchmarkMode] : "—"}</p></div>
                <div><p className="text-slate-400">{contextWindowLabel}</p><p className="mt-2 text-sm text-white">{entry.contextWindow >= 1024 ? `${Math.round(entry.contextWindow / 1024)}K` : entry.contextWindow}</p></div>
                <div><p className="text-slate-400">{t("结果数", "Results", "結果數", "결과 수", "結果数")}</p><p className="mt-2 text-sm text-white">{entry.results.length}</p></div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => onOpenMarkdown(entry)} className="rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-300/20">{t("打开 Markdown", "Open Markdown", "開啟 Markdown", "Markdown 열기", "Markdown を開く")}</button>
              <button type="button" aria-busy={pendingRunId === entry.runId} disabled={pendingRunId === entry.runId} onClick={() => void onRemovePin(entry)} className="rounded-lg border border-rose-300/20 bg-rose-400/10 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-400/20 disabled:opacity-40">{pendingRunId === entry.runId ? t("处理中…", "Updating…", "處理中…", "처리 중…", "処理中…") : t("取消固定", "Unpin", "取消固定", "고정 해제", "固定解除")}</button>
            </div>
          </article>
        )) : (
          <p className="text-sm text-slate-400">{t("暂无固定记录。可在评测历史中固定报告。", "No pinned runs. Pin a report from evaluation history.", "尚未固定記錄。可在評測歷程中固定報告。", "고정된 기록이 없습니다. 평가 기록에서 보고서를 고정하세요.", "固定した記録はありません。評価履歴からレポートを固定してください。")}</p>
        )}
      </div>
    </section>
  );
}
