"use client";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";

import type { AgentBenchmarkReleaseEvidence } from "@/lib/agent/types";
import {
  getFailureSummaryHeadline,
  getFailureSummaryNarrative,
  summarizeBenchmarkFailures,
  type BenchmarkFailureResult,
} from "./failure-analysis";
import {
  benchmarkReportMatchSourceClass,
  formatBenchmarkReportMatchSource,
} from "./release-evidence-formatters";

type HistoryEntryHeader = {
  id: string;
  runId?: string;
  matchSource?: AgentBenchmarkReleaseEvidence["matchSource"];
  generatedAt: string;
  prompt: string;
  benchmarkMode?: "prompt" | "dataset" | "suite";
  promptSetLabel?: string;
  datasetLabel?: string;
  suiteLabel?: string;
  contextWindow: number;
  runs: number;
  providerProfile?: string;
  thinkingMode?: string;
  results: BenchmarkFailureResult[];
};

export function AdminBenchmarkHistoryEntryHeader({
  locale,
  entry,
  labels,
  pinned,
  pending,
  onOpenReport,
  onTogglePin,
}: {
  locale: AppLocale;
  entry: HistoryEntryHeader;
  labels: {
    local: string;
    remote: string;
    suite: string;
    dataset: string;
    promptSet: string;
    prompt: string;
    contextWindow: string;
    runs: string;
    providerProfile: string;
    thinkingMode: string;
  };
  pinned: boolean;
  pending: boolean;
  onOpenReport: () => void;
  onTogglePin: () => void | Promise<void>;
}) {
  const t = interfaceText(locale);
  const mixed = t("多种", "Mixed", "多種", "혼합", "混在");
  const profiles = Array.from(
    new Set(
      entry.results.map(
        (result) => result.providerProfile || entry.providerProfile || "default",
      ),
    ),
  );
  const thinkingModes = Array.from(
    new Set(
      entry.results.map(
        (result) => result.thinkingMode || entry.thinkingMode || "standard",
      ),
    ),
  );
  const localCount = entry.results.filter(
    (result) => (result as { execution?: string }).execution !== "remote",
  ).length;
  const remoteCount = entry.results.length - localCount;
  const executionSummary = [
    localCount ? `${labels.local} ${localCount}` : "",
    remoteCount ? `${labels.remote} ${remoteCount}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const failureSummary = summarizeBenchmarkFailures(
    entry.results,
    entry.providerProfile,
    entry.thinkingMode,
    locale,
  );
  const sourceLabel =
    entry.benchmarkMode === "suite"
      ? `${labels.suite}: ${entry.suiteLabel || "--"}`
      : entry.benchmarkMode === "dataset"
        ? `${labels.dataset}: ${entry.datasetLabel || "--"}`
        : entry.promptSetLabel
          ? `${labels.promptSet}: ${entry.promptSetLabel}`
          : `${labels.prompt}: ${entry.prompt}`;

  return (
    <div className="flex flex-col gap-2 xl:flex-row xl:items-start xl:justify-between">
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="text-base font-semibold text-white">
          {new Date(entry.generatedAt).toLocaleString(locale)}
        </p>
        <div className="mt-2 space-y-1 text-xs text-slate-500">
          <p>{sourceLabel}</p>
          <p>
            {labels.contextWindow}: {entry.contextWindow >= 1024 ? `${Math.round(entry.contextWindow / 1024)}K` : entry.contextWindow}
            {" · "}{labels.runs}: {entry.runs}
            {" · "}{labels.providerProfile}: {profiles.length === 1 ? profiles[0] : mixed}
            {" · "}{labels.thinkingMode}: {thinkingModes.length === 1 ? thinkingModes[0] : mixed}
            {executionSummary ? ` · ${executionSummary}` : ""}
          </p>
        </div>
        {failureSummary ? (
          <div className="mt-3 rounded-2xl border border-amber-400/20 bg-amber-400/5 px-3 py-2.5 text-xs text-amber-50/80">
            <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
              <div className="font-medium text-amber-100">{getFailureSummaryHeadline(failureSummary, locale)}</div>
              <div>{getFailureSummaryNarrative(failureSummary, locale)}</div>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {failureSummary.groups.slice(0, 4).map((group) => (
                <span key={`${entry.id}:failure:${group.label}`} className="rounded-lg border border-amber-300/20 bg-black/20 px-2.5 py-1 text-xs text-amber-100" title={group.detail}>
                  {group.label} · {group.count}
                </span>
              ))}
            </div>
            {failureSummary.examples[0] ? (
              <div className="mt-2 text-xs text-amber-50/70">
                {t("示例", "Example", "範例", "예시", "例")}: {failureSummary.examples[0].targetLabel} · {failureSummary.examples[0].providerProfile} · {failureSummary.examples[0].thinkingMode} · {failureSummary.examples[0].workloadId} · {failureSummary.examples[0].classified.label}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-lg border px-2.5 py-1 text-xs ${benchmarkReportMatchSourceClass(entry.matchSource)}`}>
          {formatBenchmarkReportMatchSource(locale, entry.matchSource)}
        </span>
        <span className="text-xs text-slate-500">{t("结果", "Results", "結果", "결과", "結果")} · {entry.results.length}</span>
        <button type="button" onClick={onOpenReport} className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:bg-white/10">
          {t("打开报告", "Report", "開啟報告", "보고서 열기", "レポートを開く")}
        </button>
        <button type="button" aria-pressed={pinned} aria-busy={pending} disabled={!entry.runId || pending} onClick={() => void onTogglePin()} className="rounded-lg border border-violet-400/20 bg-violet-400/10 px-2.5 py-1 text-xs font-semibold text-violet-100 transition hover:bg-violet-400/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-400">
          {pending ? t("保存中…", "Saving…", "儲存中…", "저장 중…", "保存中…") : pinned ? t("已固定", "Pinned", "已固定", "고정됨", "固定済み") : t("固定", "Pin", "固定", "고정", "固定")}
        </button>
      </div>
    </div>
  );
}
