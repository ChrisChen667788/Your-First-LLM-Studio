import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { WorkspaceSplit } from "@/components/layout/WorkspaceSplit";
import { useId, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import { AgentGetCodePanel } from "./get-code-panel";
import { AgentWorkbenchMain } from "./workbench-main";
import { AgentWorkbenchSidebar } from "./workbench-sidebar";
import { AgentWorkbenchSidebarContent } from "./workbench-sidebar-content";

export type AgentWorkbenchLayoutProps = {
  sidebarIdentity: ComponentProps<typeof AgentWorkbenchSidebar>["identity"];
  sidebarContentProps: ComponentProps<typeof AgentWorkbenchSidebarContent>;
  mainProps: ComponentProps<typeof AgentWorkbenchMain>;
  getCodeProps: ComponentProps<typeof AgentGetCodePanel>;
};

export function AgentWorkbenchLayout({
  sidebarIdentity,
  sidebarContentProps,
  mainProps,
  getCodeProps,
}: AgentWorkbenchLayoutProps) {
  const ui = useInterfaceText();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const id = useId();
  useLayoutEffect(() => {
    try {
      setCompact(localStorage.getItem("studio.chat.folded") === "1");
    } catch {
      /* Per-tab only. */
    }
  }, []);
  function toggleCompact() {
    setCompact(!folded);
    try {
      if (folded) localStorage.removeItem("studio.chat.folded");
      else localStorage.setItem("studio.chat.folded", "1");
    } catch {
      /* Keep the current tab usable without persistent storage. */
    }
  }
  const trigger = useRef<HTMLButtonElement>(null);
  const english = sidebarContentProps.locale.startsWith("en");
  const { targetCatalogProps, sessionToolsProps } = sidebarContentProps;

  const folded = compact && !sessionToolsProps.sessionSyncConflict;
  const panelLabel = folded
    ? ui("显示模型与历史", "Show models and history", "顯示模型與歷程", "모델 및 기록 표시", "モデルと履歴を表示")
    : ui("隐藏模型与历史", "Hide models and history", "隱藏模型與歷程", "모델 및 기록 숨기기", "モデルと履歴を隠す");
  const togglePanel = !sessionToolsProps.sessionSyncConflict && (
    <button
      type="button"
      className="cc-panel-toggle"
      aria-label={panelLabel}
      title={panelLabel}
      aria-controls={id}
      aria-expanded={!folded}
      onClick={toggleCompact}
    >
      <ConversationIcon name="panel" size={18} />
    </button>
  );

  function closeDrawer() {
    if (open) {
      setOpen(false);
      trigger.current?.focus();
    }
  }

  return (
    <main className="workbench px-3 py-4 sm:px-5 xl:px-6 2xl:px-8">
      <div className="cc-chat">
        <WorkspaceSplit
          layout="chat"
          className="cc-chat-grid"
          collapsed={folded}
          onToggleCollapsed={sessionToolsProps.sessionSyncConflict ? undefined : toggleCompact}
          data-mode={mainProps.mode}
          data-open={open}
          data-compact={folded}
          lead={
            <button
              ref={trigger}
              type="button"
              className="cc-button cc-drawer-switch"
              aria-controls={id}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open
                ? ui("收起面板", "Close panel", "收起面板", "패널 접기", "パネルを折りたたむ")
                : ui("切换模型与查看历史", "Models and history", "切換模型與檢視歷程", "모델 전환 및 기록 보기", "モデル切替と履歴")}
              {sessionToolsProps.sessionSyncConflict && (ui(" · 同步冲突", " · Sync conflict", " · 同步衝突", " · 동기화 충돌", " · 同期の競合"))}
            </button>
          }
        >
          <div
            id={id}
            className="cc-drawer"
            onKeyDown={(event) => {
              if (event.key === "Escape") closeDrawer();
            }}
          >
            <AgentWorkbenchSidebar identity={sidebarIdentity}>
              <AgentWorkbenchSidebarContent
                {...sidebarContentProps}
                targetCatalogProps={{
                  ...targetCatalogProps,
                  onSelectTarget: (target) => {
                    targetCatalogProps.onSelectTarget(target);
                    closeDrawer();
                  },
                }}
                sessionToolsProps={{
                  ...sessionToolsProps,
                  onRestoreSession: (session) => {
                    sessionToolsProps.onRestoreSession(session);
                    closeDrawer();
                  },
                  onStartNewSession: () => {
                    sessionToolsProps.onStartNewSession();
                    closeDrawer();
                  },
                }}
              />
            </AgentWorkbenchSidebar>
          </div>
          <AgentWorkbenchMain {...mainProps} headerProps={{ ...mainProps.headerProps, togglePanel }} />
        </WorkspaceSplit>
      </div>
      <AgentGetCodePanel {...getCodeProps} />
    </main>
  );
}

export function AgentRestoring({ locale }: { locale: string }) {
  const ui = useInterfaceText();
  const english = locale.startsWith("en");
  return (
    <main className="workbench px-3 py-4 sm:px-5 xl:px-6">
      <div className="cc-route cc-card cc-row">
        <p role="status">{ui("正在恢复对话和模型设置…", "Restoring chats and model settings…", "正在復原對話和模型設定…", "대화와 모델 설정을 복원하는 중…", "会話とモデル設定を復元中…")}</p>
        <a href="/agent/rescue" className="cc-link">
          {ui("使用简易对话", "Open quick chat", "使用簡易對話", "간편 채팅 사용", "簡易チャットを使う")}
        </a>
      </div>
    </main>
  );
}
