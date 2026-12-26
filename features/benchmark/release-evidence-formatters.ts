import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import type { AgentBenchmarkReleaseEvidence } from "@/lib/agent/types";

export function formatBenchmarkReportMatchSource(
  locale: string,
  value: AgentBenchmarkReleaseEvidence["matchSource"] | undefined,
) {
  const t = interfaceText(preferredLocale(null, [locale]));
  if (value === "exact-run-id") {
    return t("匹配运行编号", "Exact run", "符合執行編號", "실행 ID 일치", "実行 ID 一致");
  }
  if (value === "full-history") {
    return t("全部历史记录", "Full history fallback", "完整歷程", "전체 기록", "全履歴");
  }
  return t("最近记录", "Recent window", "最近記錄", "최근 기록", "最近の記録");
}

export function benchmarkReportMatchSourceClass(
  value: AgentBenchmarkReleaseEvidence["matchSource"] | undefined,
) {
  if (value === "exact-run-id") {
    return "border-violet-300/20 bg-violet-400/10 text-violet-100";
  }
  if (value === "full-history") {
    return "border-amber-300/20 bg-amber-300/10 text-amber-100";
  }
  return "border-cyan-300/20 bg-cyan-400/10 text-cyan-100";
}
