"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import type { AgentRuntimeLogSummary } from "@/lib/agent/types";

export type AdminRuntimeLogPanelProps = {
  locale: string;
  action: string;
  query: string;
  limit: number;
  summary?: AgentRuntimeLogSummary;
  excerpt: string;
  text: {
    title: string;
    refreshing: string;
    readLog: string;
    noLog: string;
  };
  onQueryChange: (value: string) => void;
  onLimitChange: (value: number) => void;
  onSearch: () => void | Promise<void>;
};

export function AdminRuntimeLogPanel({
  locale,
  action,
  query,
  limit,
  summary,
  excerpt,
  text,
  onQueryChange,
  onLimitChange,
  onSearch,
}: AdminRuntimeLogPanelProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-4 text-sm text-slate-300">
      <p className="text-xs uppercase tracking-[0.08em] text-slate-500">{text.title}</p>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        if (!action) void onSearch();
      }}>
        <input
          aria-label={ui("日志关键词", "Log keywords", "記錄關鍵字", "로그 키워드", "ログのキーワード")}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={ui("按关键词筛选日志", "Filter logs by keyword", "按關鍵詞篩選記錄", "키워드로 로그 필터링", "キーワードでログを絞り込む")}
          className="min-w-0 flex-1 basis-40 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500"
        />
        <select
          aria-label={ui("显示行数", "Line limit", "顯示行數", "표시할 줄 수", "表示行数")}
          value={limit}
          onChange={(event) => onLimitChange(Number(event.target.value))}
          className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-100 outline-none"
        >
          {[80, 120, 200].map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <button
          type="submit"
          disabled={Boolean(action)}
          className="rounded-full border border-white/10 bg-transparent px-3 py-2 text-[11px] text-slate-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:text-slate-500"
        >
          {action === "read_log" ? text.refreshing : text.readLog}
        </button>
      </form>
      {summary ? (
        <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-300">
          <LogChip>{ui("匹配", "Matched", "匹配", "일치", "一致")} {summary.matchedLines}/{summary.totalLines}</LogChip>
          <LogChip>{ui("错误", "Errors", "錯誤", "오류", "エラー")} {summary.errorLines}</LogChip>
          <LogChip>{ui("警告", "Warnings", "警告", "경고", "警告")} {summary.warningLines}</LogChip>
          <LogChip>{ui("重启", "Restarts", "重啓", "다시 시작", "再起動")} {summary.restartMentions}</LogChip>
          <LogChip>{ui("加载", "Loads", "載入", "로드", "読み込み")} {summary.loadingMentions}</LogChip>
        </div>
      ) : null}
      {excerpt ? (
        <pre tabIndex={0} role="region" aria-label={text.title} dir="auto" className="mt-3 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/20 p-3 text-xs leading-6 text-slate-200">{excerpt}</pre>
      ) : (
        <p className="mt-3 text-sm text-slate-500">{text.noLog}</p>
      )}
    </div>
  );
}

function LogChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full border border-white/10 bg-black/20 px-2.5 py-1">
      {children}
    </span>
  );
}
