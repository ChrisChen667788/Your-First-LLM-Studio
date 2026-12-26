"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";

import { useEffect, useState } from "react";
import { StudioSurface } from "@/components/layout/StudioPageShell";
import { CompareRouteWorkbench } from "@/features/compare/CompareRouteWorkbench";

function CompareStudioSkeleton() {
  const ui = useInterfaceText();
  return (
    <StudioSurface>
      <p role="status" className="p-3 text-sm text-slate-300">
        {ui("正在加载模型与对比方案…", "Loading models and presets…", "正在載入模型與對比方案…", "모델 및 비교 설정을 불러오는 중…", "モデルと比較設定を読み込み中…")}
      </p>
    </StudioSurface>
  );
}

export function CompareStudioShell() {
  const [ready, setReady] = useState(false);

  useEffect(() => { setReady(true); }, []);

  if (!ready) {
    return <CompareStudioSkeleton />;
  }

  return (
    <StudioSurface>
      <div className="cc-route">
        <CompareRouteWorkbench sourceSurface="compare-studio" />
      </div>
    </StudioSurface>
  );
}
