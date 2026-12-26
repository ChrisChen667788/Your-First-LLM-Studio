"use client";

import { useLocale } from "@/components/layout/LocaleProvider";

import { useEffect, useState } from "react";
import { StudioSurface } from "@/components/layout/StudioPageShell";
import { CompareRouteWorkbench } from "@/features/compare/CompareRouteWorkbench";

function CompareStudioSkeleton() {
  const { locale } = useLocale();
  return (
    <StudioSurface>
      <p role="status" className="p-3 text-sm text-slate-300">
        {locale.startsWith("en") ? "Loading models and presets…" : "正在加载模型与对比方案…"}
      </p>
    </StudioSurface>
  );
}

export function CompareStudioShell() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timeoutId: number | null = null;
    let idleCallbackId: number | null = null;

    const markReady = () => {
      if (!cancelled) {
        setReady(true);
      }
    };

    const requestIdle = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    if (typeof requestIdle.requestIdleCallback === "function") {
      idleCallbackId = requestIdle.requestIdleCallback(markReady, {
        timeout: 1200,
      });
    } else {
      timeoutId = window.setTimeout(markReady, 180);
    }

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      if (
        idleCallbackId !== null &&
        typeof requestIdle.cancelIdleCallback === "function"
      ) {
        requestIdle.cancelIdleCallback(idleCallbackId);
      }
    };
  }, []);

  if (!ready) {
    return <CompareStudioSkeleton />;
  }

  return (
    <StudioSurface accent="orange">
      <div className="overflow-hidden rounded-[28px] border border-white/10 bg-slate-950/75 shadow-[0_30px_80px_rgba(2,6,23,0.55)] backdrop-blur">
        <CompareRouteWorkbench sourceSurface="compare-studio" />
      </div>
    </StudioSurface>
  );
}
