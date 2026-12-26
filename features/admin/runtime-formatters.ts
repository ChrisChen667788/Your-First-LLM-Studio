import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import type { AgentRuntimeStatus, AgentTarget } from "@/lib/agent/types";

export function describeAdminRuntimePhase(
  runtime: AgentRuntimeStatus | null,
  locale: string,
) {
  const phase = runtime?.phase || "offline";
  const ui = interfaceText(preferredLocale(locale, []));
  const values = {
    remote: [ui("远端", "Remote", "遠端", "원격", "リモート"), "border-violet-400/20 bg-violet-400/10 text-violet-100"],
    unloaded: [ui("空载", "Unloaded", "未載入", "로드 안 됨", "未読み込み"), "border-white/10 bg-white/5 text-slate-200"],
    ready: [ui("已就绪", "Ready", "已就緒", "준비됨", "準備完了"), "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"],
    busy: [ui("处理中", "Busy", "處理中", "처리 중", "処理中"), "border-amber-400/20 bg-amber-400/10 text-amber-100"],
    loading: [ui("加载中", "Loading", "載入中", "로드 중", "読み込み中"), "border-amber-400/20 bg-amber-400/10 text-amber-100"],
    recovering: [ui("恢复中", "Recovering", "復原中", "복구 중", "復旧中"), "border-cyan-400/20 bg-cyan-400/10 text-cyan-100"],
    error: [ui("异常", "Error", "異常", "오류", "エラー"), "border-rose-400/20 bg-rose-400/10 text-rose-100"],
    offline: [ui("离线", "Offline", "離線", "오프라인", "オフライン"), "border-white/10 bg-white/5 text-slate-300"],
  } satisfies Record<string, [string, string]>;
  const [label, className] = values[phase] || values.offline;
  return { label, className };
}

export function formatAdminRuntimeDuration(ms: number | null | undefined) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms >= 10_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}

export function formatAdminRuntimeTimestamp(
  timestamp: string | null | undefined,
  locale: string,
) {
  if (!timestamp) return "—";
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString(locale);
}

export function describeAdminRuntimeAlias(
  alias: string | null | undefined,
  targets: AgentTarget[],
) {
  if (!alias) return "—";
  const matched = targets.find((target) => target.id === alias);
  return matched ? matched.label : alias;
}
