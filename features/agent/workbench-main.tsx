import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import type { ComponentProps } from "react";
import type { AgentWorkbenchMode } from "@/lib/agent/types";
import { RuntimeStatusRail } from "./runtime-status-rail";
import { AgentConversationActions } from "./agent-composer-form";
import { AgentWorkbenchHeader } from "./workbench-header";
import { AgentWorkbenchModeContent, type AgentWorkbenchModeContentProps } from "./workbench-mode-content";
import { AgentWorkbenchPromptStrip } from "./workbench-prompt-strip";
import { AgentWorkbenchStatusBand } from "./workbench-status-band";
import { AgentActionTrustRecoveryPanel } from "./AgentActionTrustRecoveryPanel";

export type AgentWorkbenchMainProps = {
  mode: AgentWorkbenchMode;
  headerProps: ComponentProps<typeof AgentWorkbenchHeader>;
  statusBandProps: ComponentProps<typeof AgentWorkbenchStatusBand>;
  promptStripProps: ComponentProps<typeof AgentWorkbenchPromptStrip>;
  modeContentProps: AgentWorkbenchModeContentProps;
  runtimeRailProps: ComponentProps<typeof RuntimeStatusRail>;
};

export function AgentWorkbenchMain({
  mode,
  headerProps,
  statusBandProps,
  promptStripProps,
  modeContentProps,
  runtimeRailProps,
}: AgentWorkbenchMainProps) {
  const ui = useInterfaceText();
  const { composerProps, transcriptProps } = modeContentProps;
  const previousTurn = transcriptProps.turns.at(-1);
  return (
    <div className="cc-card cc-stack cc-main">
      <AgentWorkbenchHeader
        {...headerProps}
        actions={
          composerProps.turnsLength ? (
            <AgentConversationActions
              dictionary={composerProps.dictionary}
              onStartNewSession={composerProps.onStartNewSession}
              onExportTurns={composerProps.onExportTurns}
            />
          ) : undefined
        }
        previousTargetLabel={
          previousTurn?.targetId !== headerProps.target.id ? previousTurn?.targetLabel : undefined
        }
      />
      {mode === "chat" && !transcriptProps.turns.length && (
        <AgentWorkbenchPromptStrip {...promptStripProps} draft={composerProps.input} />
      )}
      <AgentWorkbenchModeContent {...modeContentProps} />
      <details className="cc-disclosure cc-diagnostics">
        <summary>
          <ConversationIcon name="device" />
          {ui("服务与工具检查", "Service and tool diagnostics", "服務與工具檢查", "서비스 및 도구 진단", "サービスとツールの診断")}
          <span>
            {statusBandProps.contextWindowLabel} · {headerProps.target.providerLabel}
          </span>
        </summary>
        <AgentWorkbenchStatusBand {...statusBandProps} />
        <p className="px-5 py-2">
          <small>
            {composerProps.dictionary.common.endpoint} {headerProps.target.baseUrlEnv} ·{" "}
            {composerProps.dictionary.common.model} {headerProps.target.modelEnv}
          </small>
        </p>
        <AgentActionTrustRecoveryPanel />
        <RuntimeStatusRail {...runtimeRailProps} />
      </details>
    </div>
  );
}
