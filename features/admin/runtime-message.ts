import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";

// Keep unexpected backend responses intact. Only translate known system messages.
export function runtimeMessageText(locale: string) {
  const ui = interfaceText(preferredLocale(locale, []));
  const labels: Record<string, string> = {
    "Configured gateway is unreachable at its own address.": ui("无法连接网关。请检查服务地址和端口，再刷新状态。", "Check the gateway address and port, then refresh its status.", "無法連線網關。請檢查服務地址和端口，再重新整理狀態。", "게이트웨이에 연결할 수 없습니다. 주소와 포트를 확인한 후 새로고침하세요.", "ゲートウェイに接続できません。アドレスとポートを確認して更新してください。"),
    "Gateway health endpoint is already reachable.": ui("网关已连接。", "Gateway connected.", "網關已連線。", "게이트웨이 연결됨.", "ゲートウェイに接続しました。"),
    "Failed to load runtime status.": ui("无法读取运行状态。请检查服务后刷新。", "Check the service and refresh its status.", "無法讀取執行狀態。請檢查服務後重新整理。", "서비스를 확인하고 상태를 새로고침하세요.", "サービスを確認し、状態を更新してください。"),
    "Prewarm failed.": ui("预热失败。请核对模型文件和可用内存。", "Warmup failed. Check model files and memory.", "預熱失敗。請核對模型檔案和可用記憶體。", "예열 실패. 모델 파일과 여유 메모리를 확인하세요.", "ウォームアップ失敗。モデルと空きメモリを確認してください。"),
    "Runtime action failed.": ui("操作失败。请先刷新状态并查看日志。", "Action failed. Refresh status and review the logs.", "操作失敗。請先重新整理狀態並檢視記錄。", "작업 실패. 상태와 로그를 확인하세요.", "操作失敗。状態を更新してログを確認してください。"),
  };
  return (source: string) => Object.hasOwn(labels, source) ? labels[source] : source;
}
