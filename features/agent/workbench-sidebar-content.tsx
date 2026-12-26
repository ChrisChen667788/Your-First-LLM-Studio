import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState, type ComponentProps } from "react";
import type { AppLocale } from "@/lib/i18n";
import { AgentSessionToolsPanel } from "./session-tools-panel";
import { AgentTargetProfilePanel } from "./target-profile-panel";
import { TargetCatalogPanel } from "./target-catalog-panel";
import { AgentToolRegistryPanel } from "./tool-registry-panel";

export type AgentWorkbenchSidebarContentProps = {
  locale: AppLocale;
  targetCatalogProps: ComponentProps<typeof TargetCatalogPanel>;
  targetProfileProps: ComponentProps<typeof AgentTargetProfilePanel>;
  sessionToolsProps: ComponentProps<typeof AgentSessionToolsPanel>;
};

export function AgentWorkbenchSidebarContent({
  locale,
  targetCatalogProps,
  targetProfileProps,
  sessionToolsProps,
}: AgentWorkbenchSidebarContentProps) {
  const ui = useInterfaceText();
  const [history, setHistory] = useState(false);
  return (
    <>
      <div className="cc-segments">
        <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>
          {ui("模型", "Models", "模型", "모델", "モデル")} · {targetCatalogProps.targets.length}
        </button>
        <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>
          {ui("历史", "History", "歷程", "기록", "履歴")} · {sessionToolsProps.savedSessions.length}
        </button>
      </div>
      {sessionToolsProps.sessionSyncConflict && !history && (
        <button type="button" className="cc-notice" data-tone="warning" onClick={() => setHistory(true)}>
          {ui("处理会话同步冲突", "Review sync conflict", "處理會話同步衝突", "대화 동기화 충돌 해결", "会話の同期競合を解決")}
        </button>
      )}
      <div hidden={history}>
        <TargetCatalogPanel {...targetCatalogProps} />
        <details className="cc-disclosure">
          <summary>{ui("模型设置", "Model settings", "模型設定", "모델 설정", "モデル設定")}</summary>
          <AgentTargetProfilePanel {...targetProfileProps} />
        </details>
        <AgentToolRegistryPanel locale={locale} />
      </div>
      <div hidden={!history}>
        <AgentSessionToolsPanel {...sessionToolsProps} />
      </div>
    </>
  );
}
