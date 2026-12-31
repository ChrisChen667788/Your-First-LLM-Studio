"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";

import { useEffect, useState } from "react";
import type { AgentCompareSourceSurface } from "@/lib/agent/types";

type AgentWorkbenchComponent = (typeof import("@/components/agent/AgentWorkbench"))["AgentWorkbench"];

type AgentPageShellProps = {
  triageScope?: string;
  initialMode?: "chat" | "compare";
  forceInitialMode?: boolean;
  compareSurface?: AgentCompareSourceSurface;
};

export function AgentPageShell({
  triageScope,
  initialMode = "chat",
  forceInitialMode = false,
  compareSurface = "agent-embedded",
}: AgentPageShellProps = {}) {
  const ui = useInterfaceText();
  const [AgentWorkbench, setAgentWorkbench] = useState<AgentWorkbenchComponent | null>(null);

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void import("@/components/agent/AgentWorkbench").then((mod) => {
      if (!cancelled) setAgentWorkbench(() => mod.AgentWorkbench);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [attempt]);

  if (failed) {
    return (
      <main className="workbench px-6 py-8">
        <p role="alert">{ui("无法加载对话界面。", "Could not load conversations.", "無法載入對話界面。", "채팅 화면을 불러올 수 없습니다.", "チャット画面を読み込めません。")}</p>
        <button className="cc-button" type="button" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>
          {ui("重试", "Retry", "重試", "다시 시도", "再試行")}
        </button>
      </main>
    );
  }

  if (!AgentWorkbench) {
    return (
      <main className="workbench min-h-[calc(100vh-4rem)] px-6 py-8 text-sm text-slate-300">
        <p role="status">{ui("正在加载会话…", "Loading conversations…", "正在載入會話…", "대화를 불러오는 중…", "会話を読み込み中…")}</p>
      </main>
    );
  }

  return (
    <AgentWorkbench
      triageScope={triageScope}
      initialMode={initialMode}
      forceInitialMode={forceInitialMode}
      compareSurface={compareSurface}
    />
  );
}
