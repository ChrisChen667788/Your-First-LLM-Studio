"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import type { AgentProviderHealthDeskItem } from "@/lib/agent/types";
import type { ProviderOpsEvidenceSummary } from "./contracts";
import { ProviderHealthTargetGrid } from "./ProviderHealthTargetGrid";
import { ProviderOpsEvidencePanel } from "./ProviderOpsEvidencePanel";

type ProviderOpsAdminShellProps = {
  locale: string;
  summary?: ProviderOpsEvidenceSummary;
  entries: AgentProviderHealthDeskItem[];
  labels: {
    model: string;
    firstTokenLatency: string;
    totalLatency: string;
    noData: string;
  };
  onRefresh?: () => void | Promise<void>;
};

export function ProviderOpsAdminShell({
  locale,
  summary,
  entries,
  labels,
  onRefresh,
}: ProviderOpsAdminShellProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  return (
    <section className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="text-sm text-slate-300">
            {ui("远端服务状态", "Remote services", "遠端服務狀態", "원격 서비스 상태", "リモートサービスの状態")}
          </p>
          <p className="mt-1 text-xs leading-6 text-slate-500">
            {ui("核对请求成功率、费用、失败原因和重试策略。", "Review success rates, cost, failure causes and retries.", "核對請求成功率、費用、失敗原因和重試策略。", "성공률, 비용, 실패 원인과 재시도 정책을 확인하세요.", "成功率、費用、失敗の原因、再試行設定を確認します。")}
          </p>
        </div>
        <span className="text-[11px] text-slate-500">
          {ui("过去 24 小时", "Last 24 hours", "過去 24 小時", "지난 24시간", "過去 24 時間")} · {entries.length}
        </span>
      </div>
      {summary ? (
        <ProviderOpsEvidencePanel
          locale={locale}
          initialSummary={summary}
          targets={entries.map((entry) => ({
            targetId: entry.targetId,
            targetLabel: entry.targetLabel,
            providerLabel: entry.providerLabel,
          }))}
          onRefresh={onRefresh}
        />
      ) : null}
      <ProviderHealthTargetGrid locale={locale} entries={entries} labels={labels} />
    </section>
  );
}
