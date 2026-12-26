import { providerMessageText } from "./provider-message";
import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import type { AgentProviderHealthDeskItem } from "@/lib/agent/types";
import { readProviderModelContract } from "@/lib/agent/provider-model-lifecycle";

type ProviderHealthTargetGridProps = {
  locale: string;
  entries: AgentProviderHealthDeskItem[];
  labels: {
    model: string;
    firstTokenLatency: string;
    totalLatency: string;
    noData: string;
  };
};

function formatUsd(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
}

function ModelLifecycle({ targetId, model, locale }: { targetId: string; model: string; locale: string }) {
  const ui = interfaceText(preferredLocale(locale, []));
  const record = readProviderModelContract(targetId, model);
  const labels = {
    active: ui("可用", "Active", "可用", "사용 가능", "利用可能"),
    redirect: ui("兼容别名", "Compatibility alias", "相容別名", "호환 별칭", "互換名"),
    retired: ui("已退役", "Retired", "已停用", "지원 종료", "提供終了"),
    unreviewed: ui("未核验", "Not reviewed", "未核驗", "미확인", "未確認"),
  };
  return <div className="mt-2 min-w-0 space-y-1 break-words text-xs" data-testid="provider-model-lifecycle">
    <p className={record.status === "retired" ? "text-rose-300" : record.status === "redirect" ? "text-amber-200" : "text-slate-300"}>{ui("模型生命周期", "Model lifecycle", "模型生命週期", "모델 수명 주기", "モデルのライフサイクル")}: {labels[record.status]}</p>
    {record.status === "redirect" ? <p className="font-mono text-slate-400">{record.canonicalModel} / {record.modelVersion}</p> : null}
    {record.sourceUrl ? <a className="inline-block text-cyan-300 underline" href={record.sourceUrl} target="_blank" rel="noreferrer">{ui("核验日期", "Reviewed", "核驗日期", "확인일", "確認日")}: {record.reviewedAt}</a> : null}
  </div>;
}

function formatOptionalMs(value?: number | null) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value.toFixed(0)} ms`
    : "--";
}

function statusClass(status: AgentProviderHealthDeskItem["status"]) {
  if (status === "healthy") return "border-emerald-300/20 bg-emerald-400/10 text-emerald-100";
  if (status === "degraded") return "border-amber-300/20 bg-amber-300/10 text-amber-100";
  if (status === "unhealthy") return "border-rose-300/20 bg-rose-400/10 text-rose-100";
  return "border-white/10 bg-white/5 text-slate-400";
}

function statusLabel(status: AgentProviderHealthDeskItem["status"], locale: string) {
  const ui = interfaceText(preferredLocale(locale, []));
  if (status === "healthy") return ui("正常", "Healthy", "正常", "정상", "正常");
  if (status === "degraded") return ui("性能下降", "Degraded", "效能下降", "성능 저하", "性能低下");
  if (status === "unhealthy") return ui("需处理", "Needs attention", "需處理", "확인 필요", "要対応");
  return ui("无流量", "No traffic", "無流量", "요청 없음", "通信なし");

}

function policyClass(
  severity: AgentProviderHealthDeskItem["policyRecommendation"]["severity"],
) {
  if (severity === "ok") return "border-emerald-300/20 bg-emerald-400/10 text-emerald-50";
  if (severity === "watch") return "border-amber-300/20 bg-amber-300/10 text-amber-50";
  return "border-rose-300/20 bg-rose-400/10 text-rose-50";
}

export function ProviderHealthTargetGrid({
  locale,
  entries,
  labels,
}: ProviderHealthTargetGridProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  const localized = providerMessageText(locale);
  const requests = ui("请求", "Requests", "請求", "요청", "リクエスト");
  const failed = ui("失败", "Failed", "失敗", "실패", "失敗");
  if (!entries.length) {
    return (
      <p className="mt-3 text-sm text-slate-500">
        {ui("所选时段内没有远端服务请求。", "No remote requests in this time range.", "所選時段內沒有遠端服務請求。", "이 기간에 원격 요청이 없습니다.", "選択した期間にリモートリクエストはありません。")}
      </p>
    );
  }
  return (
    <div className="mt-3 grid gap-3 xl:grid-cols-2">
      {entries.map((entry) => (
        <article key={`provider-health:${entry.targetId}`} className="min-w-0 break-words rounded-xl border border-white/10 bg-slate-950/70 p-4">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="min-w-0">
              <p className="text-base font-semibold text-white">{entry.targetLabel}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-400">
                <span className={`rounded-full border px-2.5 py-1 ${statusClass(entry.status)}`}>
                  {statusLabel(entry.status, locale)}
                </span>
                <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">{entry.providerLabel}</span>
                <span className={`rounded-full border px-2.5 py-1 ${entry.lastConnectionOk === true ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100" : entry.lastConnectionOk === false ? "border-rose-300/20 bg-rose-400/10 text-rose-100" : "border-white/10 bg-white/5 text-slate-400"}`}>
                  {entry.lastConnectionOk === true
                    ? (ui("连接正常", "Connected", "連線正常", "연결됨", "接続済み"))
                    : entry.lastConnectionOk === false
                      ? (ui("连接失败", "Connection failed", "連線失敗", "연결 실패", "接続失敗"))
                      : (ui("连接状态未知", "Connection unknown", "連線狀態未知", "연결 상태 미확인", "接続状態不明"))}
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-500">
                <div>{labels.model}: <span className="font-mono text-slate-300">{entry.resolvedModel || "--"}</span></div>
                <ModelLifecycle targetId={entry.targetId} model={entry.resolvedModel || ""} locale={locale} />
                {entry.lastConnectionAt ? <div>{ui("最近检查", "Last check", "最近檢查", "최근 확인", "最終確認")}: {new Date(entry.lastConnectionAt).toLocaleString(locale)}</div> : null}
              </div>
            </div>
            <div className="grid min-w-0 gap-3 border-y border-white/10 py-3 text-xs tabular-nums text-slate-400 sm:grid-cols-3">
              {[
                [ui("请求数", "Requests", "請求數", "요청 수", "リクエスト数"), String(entry.totalRequests), ""],
                [ui("成功率", "Success rate", "成功率", "성공률", "成功率"), entry.totalRequests ? `${entry.successRatePct.toFixed(1)}%` : "—", entry.totalRequests ? `${entry.successCount} / ${entry.totalRequests}` : ""],
                [ui("估算成本", "Estimated cost", "估算成本", "예상 비용", "推定費用"), formatUsd(entry.estimatedCostUsd), ""],
                [labels.firstTokenLatency, typeof entry.avgFirstTokenLatencyMs === "number" ? `${entry.avgFirstTokenLatencyMs.toFixed(1)} ms` : "--", ""],
                [labels.totalLatency, typeof entry.avgLatencyMs === "number" ? `${entry.avgLatencyMs.toFixed(1)} ms` : "--", ""],
                [ui("令牌用量", "Token usage", "令牌用量", "토큰 사용량", "トークン使用量"), entry.totalTokens.toLocaleString(locale), ui("令牌总数", "Total tokens", "令牌總數", "총 토큰", "総トークン")],
              ].map(([label, value, detail]) => (
                <div key={label}>
                  <p className="uppercase tracking-[0.08em] text-slate-500">{label}</p>
                  <p className="mt-2 text-sm text-white">{value}</p>
                  {detail ? <p className="mt-1 text-[11px] text-slate-500">{detail}</p> : null}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-2.5 py-1 text-amber-100">{ui("超时", "Timeouts", "逾時", "시간 초과", "タイムアウト")} {entry.timeoutCount}</span>
            <span className="rounded-full border border-rose-300/20 bg-rose-400/10 px-2.5 py-1 text-rose-100">429 {entry.rateLimitCount}</span>
            <span className="rounded-full border border-violet-300/20 bg-violet-400/10 px-2.5 py-1 text-violet-100">{ui("认证", "Auth", "驗證", "인증", "認証")} {entry.authFailureCount}</span>
            <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">{ui("网络", "Network", "網路", "네트워크", "ネットワーク")} {entry.networkFailureCount}</span>
          </div>

          <div className="mt-3 rounded-2xl border border-white/10 bg-black/20 p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{ui("每 4 小时趋势", "4-hour intervals", "每 4 小時趨勢", "4시간 단위 추세", "4 時間ごとの推移")}</p>
              <span className="text-[11px] text-slate-500">{ui("失败 / 首字 / 成本", "Failures / first token / cost", "失敗 / 首字 / 成本", "실패 / 첫 토큰 / 비용", "失敗 / 初回トークン / 費用")}</span>
            </div>
            <div className="mt-3 grid grid-cols-6 gap-1.5">
              {entry.trendBuckets.map((bucket) => {
                const failureRate = bucket.totalRequests ? Math.min(100, (bucket.failureCount / bucket.totalRequests) * 100) : 0;
                const height = Math.max(12, Math.min(48, bucket.totalRequests * 6 + failureRate / 3));
                return (
                  <div key={`${entry.targetId}:${bucket.bucketStart}`} className="min-w-0">
                    <div className="flex h-14 items-end rounded-xl border border-white/10 bg-white/[0.035] px-1.5 py-1">
                      <div className={`w-full rounded-lg ${bucket.failureCount ? "bg-gradient-to-t from-rose-500/80 to-amber-300/70" : bucket.totalRequests ? "bg-gradient-to-t from-emerald-500/80 to-cyan-300/70" : "bg-white/10"}`} style={{ height }} title={`${bucket.bucketLabel} · ${requests} ${bucket.totalRequests} · ${failed} ${bucket.failureCount} · ${formatOptionalMs(bucket.avgFirstTokenLatencyMs)} · ${formatUsd(bucket.estimatedCostUsd)}`} />
                    </div>
                    <p className="mt-1 truncate text-center text-[10px] text-slate-500">{bucket.bucketLabel}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{ui("模型成本与延迟", "Cost and latency by model", "模型成本與延遲", "모델별 비용과 지연", "モデル別の費用と遅延")}</p>
              <div className="mt-2 grid gap-2">
                {entry.modelBreakdown.length ? entry.modelBreakdown.map((row) => (
                  <div key={`${entry.targetId}:${row.resolvedModel}`} className="rounded-xl border border-white/10 bg-black/20 px-2.5 py-2 text-xs">
                    <div className="truncate font-mono text-slate-200">{row.resolvedModel}</div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500"><span>{requests} {row.totalRequests}</span><span>{failed} {row.failureCount}</span><span>{formatOptionalMs(row.avgFirstTokenLatencyMs)}</span><span>{formatUsd(row.estimatedCostUsd)}</span></div>
                  </div>
                )) : <p className="text-xs text-slate-500">{labels.noData}</p>}
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{ui("配置策略", "Profile policy", "設定策略", "설정 정책", "設定ポリシー")}</p>
              <div className="mt-2 grid gap-2">
                {entry.profileBreakdown.length ? entry.profileBreakdown.map((row) => (
                  <div key={`${entry.targetId}:${row.providerProfile}:${row.thinkingMode}`} className="rounded-xl border border-white/10 bg-black/20 px-2.5 py-2 text-xs">
                    <div className="text-slate-200">{localized(row.providerProfile)} · {localized(row.thinkingMode)}</div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500"><span>{requests} {row.totalRequests}</span><span>{failed} {row.failureCount}</span><span>{formatOptionalMs(row.avgFirstTokenLatencyMs)}</span><span>{formatUsd(row.estimatedCostUsd)}</span></div>
                  </div>
                )) : <p className="text-xs text-slate-500">{labels.noData}</p>}
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-2xl border border-cyan-300/20 bg-cyan-400/10 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-cyan-100">{ui("重试与超时策略", "Retry and timeout policy", "重試與超時策略", "재시도 및 시간 제한", "再試行とタイムアウト")}</p>
              <span className="rounded-full border border-cyan-200/20 bg-black/20 px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-cyan-100">{entry.retryPolicy.providerKind}</span>
            </div>
            <div className="mt-3 grid gap-2 xl:grid-cols-3">
              {entry.retryPolicy.templates.map((template) => (
                <div key={`${entry.targetId}:${template.id}`} className={`rounded-2xl border px-3 py-2 text-xs ${template.id === entry.retryPolicy.recommendedTemplateId ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-50" : "border-white/10 bg-black/20 text-slate-300"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-white">{localized(template.label)}</p>
                    {template.id === entry.retryPolicy.recommendedTemplateId ? <span className="rounded-full border border-emerald-300/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-emerald-100">{ui("建议", "Suggested", "建議", "권장", "推奨")}</span> : null}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 break-words text-[11px] tabular-nums text-slate-400"><span>{ui("首字", "First token", "首字", "첫 토큰", "初回トークン")} {Math.round(template.firstTokenTimeoutMs / 1000)}s</span><span>{ui("总计", "Total", "總計", "합계", "合計")} {Math.round(template.totalTimeoutMs / 1000)}s</span><span>{ui("空闲", "Idle", "閒置", "유휴", "待機")} {Math.round(template.streamIdleTimeoutMs / 1000)}s</span><span>{ui("重试", "Retry", "重試", "재시도", "再試行")} {Math.round(template.retryBudgetMs / 1000)}s</span></div>
                  <p className="mt-2 text-[11px] leading-5 text-slate-400">{localized(template.providerProfile)} · {localized(template.thinkingMode)} · {ui("备用", "Fallback", "備用", "대체", "代替")} {localized(template.fallbackProfile)}</p>
                </div>
              ))}
            </div>
          </div>

          <div className={`mt-3 rounded-2xl border px-3 py-3 text-xs leading-6 ${policyClass(entry.policyRecommendation.severity)}`}>
            <span className="font-semibold">{ui("服务策略", "Provider policy", "服務策略", "서비스 정책", "サービス方針")}: </span>
            {localized(entry.policyRecommendation.summary)}
            <div className="mt-2 flex flex-wrap gap-2">
              {entry.policyRecommendation.actions.slice(0, 3).map((action) => <span key={action} className="rounded-full border border-white/10 bg-black/20 px-2.5 py-1">{localized(action)}</span>)}
            </div>
          </div>

          {entry.lastFailureSummary || entry.lastConnectionSummary ? (
            <div className="mt-3 rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-xs leading-6 text-slate-400">
              {entry.lastFailureSummary ? <div><span className="text-slate-500">{ui("最近失败", "Latest failure", "最近失敗", "최근 실패", "直近の失敗")}:</span> {entry.lastFailureSummary}</div> : null}
              {entry.lastConnectionSummary ? <div className={entry.lastFailureSummary ? "mt-2" : ""}><span className="text-slate-500">{ui("连接摘要", "Connection summary", "連線摘要", "연결 요약", "接続概要")}:</span> {entry.lastConnectionSummary}</div> : null}
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
