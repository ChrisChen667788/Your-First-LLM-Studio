"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";

export function MonitorRefreshFailure({refreshFailure,pending,retry}: {
  refreshFailure: string;
  pending: boolean;
  retry: () => Promise<void>;
}) {
  const ui = useInterfaceText();
  return (
          <div role="alert" className="break-words rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm leading-6 text-amber-100">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{ui("未能更新监控数据，请检查连接后重试。", "Could not update monitoring data. Check the connection and retry.", "未能更新監控資料，請檢查連線後再試。", "모니터링 데이터를 업데이트하지 못했습니다. 연결을 확인하고 다시 시도하세요.", "監視データを更新できませんでした。接続を確認して再試行してください。")}</span>
              <button type="button" disabled={pending} className="panel-control" onClick={() => void retry()}>
                {ui("重试", "Retry", "重試", "다시 시도", "再試行")}
              </button>
            </div>
            {refreshFailure && <details className="mt-1 text-xs">
              <summary className="cursor-pointer">{ui("原始信息","Original message","原始資訊","원본 메시지","元のメッセージ")}</summary>
              <p dir="auto">{refreshFailure}</p>
            </details>}
          </div>
  );
}
