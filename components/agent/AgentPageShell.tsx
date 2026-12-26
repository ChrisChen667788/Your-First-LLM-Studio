"use client";

import { useLocale } from "@/components/layout/LocaleProvider";

import { useEffect, useState } from "react";
import type { AgentCompareSourceSurface } from "@/lib/agent/types";

type AgentWorkbenchComponent = (typeof import("@/components/agent/AgentWorkbench"))["AgentWorkbench"];

type AgentPageShellProps = {
  initialMode?: "chat" | "compare";
  forceInitialMode?: boolean;
  compareSurface?: AgentCompareSourceSurface;
};

export function AgentPageShell({
  initialMode = "chat",
  forceInitialMode = false,
  compareSurface = "agent-embedded",
}: AgentPageShellProps = {}) {
  const { locale } = useLocale();
  const [AgentWorkbench, setAgentWorkbench] = useState<AgentWorkbenchComponent | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timeoutId: number | null = null;
    let idleCallbackId: number | null = null;

    const loadWorkbench = () => {
      void import("@/components/agent/AgentWorkbench").then((mod) => {
        if (!cancelled) {
          setAgentWorkbench(() => mod.AgentWorkbench);
        }
      });
    };

    const requestIdle = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    if (typeof requestIdle.requestIdleCallback === "function") {
      idleCallbackId = requestIdle.requestIdleCallback(loadWorkbench, { timeout: 1200 });
    } else {
      timeoutId = window.setTimeout(loadWorkbench, 180);
    }

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      if (idleCallbackId !== null && typeof requestIdle.cancelIdleCallback === "function") {
        requestIdle.cancelIdleCallback(idleCallbackId);
      }
    };
  }, []);

  if (!AgentWorkbench) {
    return (
      <main className="min-h-[calc(100vh-4rem)] px-6 py-8 text-sm text-slate-300">
        <p role="status">{locale.startsWith("en") ? "Loading conversations…" : "正在加载会话…"}</p>
      </main>
    );
  }

  return (
    <AgentWorkbench
      initialMode={initialMode}
      forceInitialMode={forceInitialMode}
      compareSurface={compareSurface}
    />
  );
}
