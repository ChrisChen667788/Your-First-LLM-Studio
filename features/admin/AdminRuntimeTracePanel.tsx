import { runtimeMessageText } from "./runtime-message";
import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import type { AgentRuntimeStatus } from "@/lib/agent/types";

export function AdminRuntimeTracePanel({
  locale,
  runtime,
  message,
  emptyLabel,
}: {
  locale: string;
  runtime?: AgentRuntimeStatus;
  message: string;
  emptyLabel: string;
}) {
  const ui = interfaceText(preferredLocale(locale, []));
  const localized = runtimeMessageText(locale);
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-4">
      <p className="text-xs uppercase tracking-[0.08em] text-slate-500">{ui("运行记录", "Runtime trace", "執行記錄", "실행 기록", "実行履歴")}</p>
      <p role="status" className="mt-3 break-words text-sm leading-6 text-slate-200">{localized(message || emptyLabel)}</p>
      {runtime?.phaseDetail && runtime.phaseDetail !== message ? (
        <p className="mt-2 text-xs leading-6 text-slate-400">{localized(runtime.phaseDetail)}</p>
      ) : null}
      {message && localized(message) !== message && <details className="mt-2 text-xs leading-5 text-slate-400">
        <summary className="cursor-pointer">{ui("原始信息", "Original message", "原始資訊", "원본 메시지", "元のメッセージ")}</summary>
        <p className="break-words">{message}</p>
      </details>}
      {runtime?.loadingAlias || runtime?.loadingError ? (
        <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-xs text-slate-300">
          {runtime.loadingAlias ? (
            <p>
              {ui("正在加载", "Loading", "正在載入", "로드 중", "読み込み中")} · {runtime.loadingAlias}
              {typeof runtime.loadingElapsedMs === "number"
                ? ` · ${Math.max(1, Math.round(runtime.loadingElapsedMs / 1000))}s`
                : ""}
            </p>
          ) : null}
          {runtime.loadingError ? (
            <p className="mt-2 break-all text-rose-200">{ui("加载失败", "Loading failed", "載入失敗", "로드 실패", "読み込み失敗")} · {runtime.loadingError}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
