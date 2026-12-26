"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import type { ComponentProps } from "react";
import { CompareLanePreviewPanel, CompareRunHandoffPanel } from "@/features/compare/components";

type CompareWorkbenchSidebarProps = ComponentProps<typeof CompareLanePreviewPanel> &
  ComponentProps<typeof CompareRunHandoffPanel>;

export function CompareWorkbenchSidebar(props: CompareWorkbenchSidebarProps) {
  const ui = useInterfaceText();
  const english = props.locale.startsWith("en");
  const remote = props.compareTargets.filter((target) => target.execution !== "local");
  return (
    <div
      className="cc-run cc-card"
      tabIndex={-1}
      role="region"
      aria-label={ui("对比操作", "Compare controls", "對比操作", "비교 작업", "比較操作")}
    >
      {remote.length > 0 && (
        <p className="cc-privacy" role="status">
          <ConversationIcon name="alert" />
          {ui("请移除敏感信息。内容将发送至 ", "Remove private data before sending to ", "請移除敏感資訊。內容將發送至 ", "민감한 정보를 삭제하세요. 전송 대상 · ", "機密情報を削除してください。送信先 · ")}
          {remote.map((target) => target.label).join(english ? ", " : "、")}
        </p>
      )}
      <CompareRunHandoffPanel {...props} />
      <details className="cc-disclosure" open={props.comparePending || Boolean(props.compareError)}>
        <summary>
          <ConversationIcon name="device" />
          {ui("模型状态与恢复", "Model status & recovery", "模型狀態與復原", "모델 상태 및 복구", "モデルの状態と復旧")}
          <span>{props.compareTargets.map((target) => target.label).join(" · ")}</span>
        </summary>
        <CompareLanePreviewPanel {...props} />
      </details>
    </div>
  );
}
