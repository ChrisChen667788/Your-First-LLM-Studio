"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";

export function DiagnosticNotice({ detail }: { detail: string }) {
  const ui = useInterfaceText();
  return (
    <div role="alert" className="mt-4 rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-sm leading-6 text-amber-100">
      <div className="flex items-start gap-2">
        <StudioIcon name="alert" size={16} />
        <p>{ui("检查未完成。请确认服务状态和访问权限，再刷新记录。", "Check incomplete. Confirm service availability and permissions, then refresh the records.", "檢查未完成。請確認服務狀態與存取權限，再重新整理記錄。", "검사가 끝나지 않았습니다. 서비스와 접근 권한을 확인한 후 기록을 새로고침하세요.", "確認が完了しませんでした。サービスとアクセス権を確認し、記録を更新してください。")}</p>
      </div>
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer">{ui("查看原始信息", "Show original message", "檢視原始資訊", "원본 메시지 보기", "元のメッセージを表示")}</summary>
        <p dir="auto" className="mt-1 whitespace-pre-wrap break-words">{detail}</p>
      </details>
    </div>
  );
}
