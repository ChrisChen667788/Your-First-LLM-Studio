"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ReactNode } from "react";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import type { getDictionary } from "@/lib/i18n";
import type { AgentTarget, AgentWorkbenchMode } from "@/lib/agent/types";

type AgentDictionary = ReturnType<typeof getDictionary>;

export type AgentWorkbenchHeaderProps = {
  locale: string;
  dictionary: AgentDictionary;
  target: AgentTarget;
  previousTargetLabel?: string;
  mode: AgentWorkbenchMode;
  togglePanel?: ReactNode;
  actions?: ReactNode;
  messageCount: number;
  turnCount: number;
  activityCount: number;
  onModeChange: (mode: AgentWorkbenchMode) => void;
  onOpenGetCode: () => void;
};

export function AgentWorkbenchHeader({
  locale,
  dictionary,
  target,
  togglePanel,
  actions,
  previousTargetLabel,
  mode,
  messageCount,
  turnCount,
  activityCount,
  onModeChange,
  onOpenGetCode,
}: AgentWorkbenchHeaderProps) {
  const ui = useInterfaceText();
  const isEnglish = locale.startsWith("en");
  return (
    <header className="cc-stack cc-header">
      <div className="cc-row">
        <div className="cc-model-identity">
          {togglePanel}
          <span aria-hidden="true" className="cc-model-glyph">
            <ConversationIcon name={target.execution === "local" ? "models" : "cloud"} size={23} />
          </span>
          <div className="cc-model-info">
            <h1>{target.label}</h1>
            <small title={target.transport}>
              {target.execution === "local" ? dictionary.common.local : dictionary.common.remote}
              {" · "}
              {target.providerLabel}
            </small>
          </div>
        </div>
        <div className="cc-links">
          <button type="button" onClick={onOpenGetCode} className="cc-link">
            <ConversationIcon name="code" /> {ui("调用示例", "API example", "呼叫示例", "API 예시", "API 使用例")}
          </button>
          <div className="cc-segments">
            {(["chat", "compare"] as AgentWorkbenchMode[]).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={mode === item}
                onClick={() => onModeChange(item)}
              >
                {item === "chat" ? ui("对话", "Chat", "對話", "채팅", "チャット") : ui("对比", "Compare", "對比", "비교", "比較")}
              </button>
            ))}
          </div>
        </div>
      </div>
      {mode === "chat" && target.execution !== "local" && (
        <p className="cc-privacy">
          <ConversationIcon name="alert" size={15} />
          {previousTargetLabel
            ? isEnglish
              ? "The last answer came from " +
                previousTargetLabel +
                ". New messages and context go to " +
                target.label +
                ". Charges may apply."
              : "上一轮由 " +
                previousTargetLabel +
                " 回答。本次消息与上下文将发送至 " +
                target.label +
                "，可能产生费用。"
            : ui("消息与上下文将发送至所选服务商，可能产生费用。", "Messages and context go to this provider. Charges may apply.", "消息與上下文將發送至所選服務商，可能產生費用。", "메시지와 컨텍스트가 선택한 제공자에게 전송되며 비용이 발생할 수 있습니다.", "メッセージとコンテキストを選択したプロバイダーに送信します。料金が発生する場合があります。")}
        </p>
      )}
      {mode === "chat" && messageCount > 0 && (
        <div className="cc-row cc-thread-tools">
          <small>
            {dictionary.agent.messages} {messageCount} · {dictionary.agent.turns} {turnCount} ·{" "}
            {dictionary.agent.tools} {activityCount}
          </small>
          {actions}
        </div>
      )}
    </header>
  );
}
