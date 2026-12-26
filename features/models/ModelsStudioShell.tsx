"use client";

import { ModelFileChecks } from "./ModelFileChecks";
import { ModelEvaluationTargets } from "./ModelEvaluationTargets";
import Link from "next/link";
import { DeferredSection } from "@/components/layout/DeferredSection";
import { useLocale } from "@/components/layout/LocaleProvider";
import {
  StudioIdentityBand,
  StudioSurface,
} from "@/components/layout/StudioPageShell";
import { ModelDiscoveryPanel } from "@/features/models/ModelDiscoveryPanel";
import { ModelHubRuntimePanel } from "@/features/models/ModelHubRuntimePanel";
import { LocalServerAcceptancePanel } from "@/features/models/LocalServerAcceptancePanel";
import { ModelHubLifecycleEvidencePanel } from "@/features/models/ModelHubLifecycleEvidencePanel";
import { RuntimeRecoveryPerformanceEvidencePanel } from "@/features/models/RuntimeRecoveryPerformanceEvidencePanel";
import { RuntimeFabricEvidencePanel } from "@/features/models/RuntimeFabricEvidencePanel";
import { ModelSupplyChainOperationsPanel } from "@/features/models/ModelSupplyChainOperationsPanel";

export function ModelsStudioShell() {
  const { locale } = useLocale();
  const isEnglish = locale.startsWith("en");

  return (
    <StudioSurface accent="emerald" className="flex flex-col gap-4">
      <StudioIdentityBand
        accent="emerald"
        className="mb-0"
        eyebrow=""
        title={isEnglish ? "Model catalog and installs" : "模型目录与安装"}
        description={
          isEnglish
            ? "Select a local model to evaluate or search for one to install."
            : "选择本地模型开始评测，或搜索并安装新模型。"
        }
        side={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/agent"
              className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/10"
            >
              {isEnglish ? "Chat" : "开始对话"}
            </Link>
            <Link
              href="/admin"
              className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-400/20"
            >
              {isEnglish ? "Monitor" : "运行监控"}
            </Link>
          </div>
        }
      />
      <ModelEvaluationTargets isEnglish={isEnglish} />
      <ModelFileChecks english={isEnglish} />
      <ModelDiscoveryPanel locale={locale} />
      <DeferredSection title={isEnglish ? "Runtime profiles, API and logs" : "服务配置、接口与日志"}>
        <ModelHubRuntimePanel embedded />
      </DeferredSection>
      <DeferredSection
        title={isEnglish ? "Local service and performance tests" : "本地服务与性能测试"}
        anchors="runtime-fabric-live-performance local-server-live-acceptance"
      >
        <RuntimeFabricEvidencePanel />
        <LocalServerAcceptancePanel />
        <RuntimeRecoveryPerformanceEvidencePanel />
      </DeferredSection>
      <DeferredSection title={isEnglish ? "Download history and integrity checks" : "下载记录与文件校验"}>
        <ModelHubLifecycleEvidencePanel />
        <ModelSupplyChainOperationsPanel />
      </DeferredSection>
    </StudioSurface>
  );
}
