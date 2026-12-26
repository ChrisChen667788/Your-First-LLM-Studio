import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale, type AppLocale } from "@/lib/i18n";

export type BenchmarkFailureResult = {
  targetLabel: string;
  providerProfile?: string | null;
  thinkingMode?: string | null;
  samples: Array<{
    ok: boolean;
    warning?: string | null;
    workloadId?: string | null;
    itemId?: string | null;
    latencyMs?: number | null;
  }>;
};

function classifyFailure(warning?: string) {
  const raw = (warning || "").trim();
  const normalized = raw.toLowerCase();
  if (!raw) {
    return { key: "unknown", label: "未知失败", detail: "没有记录到明确 warning。", operational: true };
  }
  if (normalized.includes("terminated")) {
    return { key: "terminated", label: "执行被终止", detail: "请求在执行过程中被终止，通常是长时间流式执行后连接被中断或超时。少量可接受，但如果这一类明显偏多，通常不算正常波动，说明执行链稳定性还需要继续加固。", operational: true };
  }
  if (normalized.includes("aborted")) {
    return { key: "aborted", label: "请求中止", detail: "请求被 AbortController 或上游连接中止，属于执行链中断型失败。少量出现通常算正常波动，但如果持续增长，说明 timeout 或中断策略需要复核。", operational: true };
  }
  if (normalized.includes("502 bad gateway")) {
    return { key: "bad-gateway", label: "上游网关 502", detail: "上游网关瞬时错误，属于远端服务或代理抖动。少量出现通常是正常远端波动，但连续增多说明上游或代理链路不稳定。", operational: true };
  }
  if (normalized.includes("fetch failed")) {
    return { key: "fetch-failed", label: "网络请求失败", detail: "网络或连接建立失败，通常不是模型能力问题。少量属于链路抖动，偏多则说明网络或代理环境需要排查。", operational: true };
  }
  return {
    key: raw,
    label: raw.length > 48 ? `${raw.slice(0, 48)}…` : raw,
    detail: raw,
    operational: false,
  };
}

export function classifyBenchmarkFailure(warning?: string, locale?: AppLocale) {
  const value = classifyFailure(warning);
  if (!locale || !value.operational) return value;
  const t = interfaceText(locale);
  const labels: Record<string, [string, string]> = {
    unknown: [
      t("原因未知", "Unknown failure", "原因未知", "원인 미상", "原因不明"),
      t("未记录错误详情。", "No error details were recorded.", "未記錄錯誤詳情。", "오류 세부 기록이 없습니다.", "エラーの詳細がありません。"),
    ],
    terminated: [
      t("执行终止", "Terminated", "執行終止", "실행 종료", "実行終了"),
      t("请检查流式连接和超时设置。", "Check the streaming connection and timeout.", "請檢查串流連線和逾時設定。", "스트림 연결 및 시간 제한을 확인하세요.", "ストリーム接続とタイムアウトを確認してください。"),
    ],
    aborted: [
      t("请求中止", "Aborted", "請求中止", "요청 중단", "リクエスト中断"),
      t("请检查取消操作或上游中断。", "Check for cancellation or an upstream disconnect.", "請檢查取消操作或上游中斷。", "취소 또는 상위 서비스 연결 중단을 확인하세요.", "キャンセルや上流の切断を確認してください。"),
    ],
    "bad-gateway": [
      t("网关错误 502", "Bad gateway 502", "閘道錯誤 502", "게이트웨이 오류 502", "ゲートウェイエラー 502"),
      t("请检查上游服务和代理。", "Check the upstream service and proxy.", "請檢查上游服務和代理。", "상위 서비스와 프록시를 확인하세요.", "上流のサービスとプロキシを確認してください。"),
    ],
    "fetch-failed": [
      t("连接失败", "Connection failed", "連線失敗", "연결 실패", "接続失敗"),
      t("请检查服务地址、网络和代理。", "Check the endpoint, network and proxy.", "請檢查服務位址、網路和代理。", "서비스 주소, 네트워크와 프록시를 확인하세요.", "接続先、ネットワーク、プロキシを確認してください。"),
    ],
  };
  const [label, detail] = labels[value.key];
  return { ...value, label, detail };
}

export function summarizeBenchmarkFailures(
  results: BenchmarkFailureResult[],
  fallbackProfile?: string | null,
  fallbackThinkingMode?: string | null,
  locale?: AppLocale,
) {
  const failedSamples = results.flatMap((result) =>
    result.samples
      .filter((sample) => !sample.ok)
      .map((sample) => ({
        targetLabel: result.targetLabel,
        providerProfile: result.providerProfile || fallbackProfile || "default",
        thinkingMode: result.thinkingMode || fallbackThinkingMode || "standard",
        workloadId: sample.workloadId || "--",
        itemId: sample.itemId || "--",
        latencyMs: sample.latencyMs,
        classified: classifyBenchmarkFailure(sample.warning || undefined, locale),
      })),
  );
  if (!failedSamples.length) return null;
  const grouped = new Map<string, { label: string; detail: string; operational: boolean; count: number }>();
  for (const sample of failedSamples) {
    const current = grouped.get(sample.classified.key) || {
      label: sample.classified.label,
      detail: sample.classified.detail,
      operational: sample.classified.operational,
      count: 0,
    };
    current.count += 1;
    grouped.set(sample.classified.key, current);
  }
  const groups = [...grouped.values()].sort((a, b) => b.count - a.count);
  return {
    total: failedSamples.length,
    mostlyOperational:
      groups
        .filter((group) => group.operational)
        .reduce((sum, group) => sum + group.count, 0) >=
      failedSamples.length * 0.7,
    groups,
    examples: failedSamples.slice(0, 6),
  };
}

export function getFailureSummaryHeadline(
  summary: ReturnType<typeof summarizeBenchmarkFailures>,
  locale: string,
) {
  if (!summary) return "";
  const t = interfaceText(preferredLocale(null, [locale]));
  return t("失败摘要", "Failure summary", "失敗摘要", "실패 요약", "失敗の概要") + " · " + summary.total;
}

export function getFailureSummaryNarrative(
  summary: ReturnType<typeof summarizeBenchmarkFailures>,
  locale: string,
) {
  if (!summary) return "";
  const t = interfaceText(preferredLocale(null, [locale]));
  return summary.mostlyOperational
    ? t("多数失败来自运行或连接问题。请先检查服务，再判断模型质量。", "Most failures relate to execution or connectivity. Check the service before assessing quality.",
      "多數失敗來自執行或連線問題。請先檢查服務，再判斷模型品質。", "대부분 실행 또는 연결 문제입니다. 품질을 평가하기 전에 서비스를 확인하세요.", "多くは実行または接続の問題です。品質評価の前にサービスを確認してください。")
    : t("请逐题核对失败原因，再判断模型质量。", "Review failed items before judging model quality.",
      "請逐題核對失敗原因，再判斷模型品質。", "모델 품질을 평가하기 전에 각 문제의 실패 원인을 확인하세요.", "モデルの品質を判断する前に、問題別に失敗の原因を確認してください。");
}
