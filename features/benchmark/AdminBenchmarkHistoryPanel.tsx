"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { ReactNode } from "react";
import { formatBenchmarkReportMatchSource } from "./release-evidence-formatters";

export type BenchmarkHistorySourceFilter =
  | "all"
  | "recent-window"
  | "full-history";

type AdminBenchmarkHistoryPanelProps = {
  locale: AppLocale;
  title: string;
  trendTitle: string;
  count: number;
  sourceFilter: BenchmarkHistorySourceFilter;
  onSourceFilterChange: (value: BenchmarkHistorySourceFilter) => void;
  children: ReactNode;
};

export function AdminBenchmarkHistoryPanel({
  locale,
  title,
  trendTitle,
  count,
  sourceFilter,
  onSourceFilterChange,
  children,
}: AdminBenchmarkHistoryPanelProps) {
  const t = interfaceText(locale);
  return (
    <section className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-300">{title}</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            {t("历史来源", "History source", "歷程來源", "기록 출처", "履歴の参照先")}
            <select value={sourceFilter} onChange={(event) => onSourceFilterChange(event.target.value as BenchmarkHistorySourceFilter)} className="min-h-8 max-w-full rounded-lg border border-white/10 bg-black/25 px-3 py-1.5 text-xs text-slate-100">
            <option value="all">{t("全部来源", "All sources", "全部來源", "모든 출처", "すべての参照先")}</option>
            <option value="recent-window">{formatBenchmarkReportMatchSource(locale, "recent-window")}</option>
            <option value="full-history">{formatBenchmarkReportMatchSource(locale, "full-history")}</option>
            </select>
          </label>
          <span className="text-[11px] text-slate-500">{trendTitle} · {count}</span>
        </div>
      </div>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}
