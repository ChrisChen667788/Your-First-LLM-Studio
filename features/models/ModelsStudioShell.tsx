"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { ModelFileChecks } from "./ModelFileChecks";
import { ModelEvaluationTargets } from "./ModelEvaluationTargets";
import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { DeferredSection } from "@/components/layout/DeferredSection";
import { StudioIdentityBand, StudioSurface } from "@/components/layout/StudioPageShell";
import { ModelDiscoveryPanel } from "@/features/models/ModelDiscoveryPanel";
import { ModelHubRuntimePanel } from "@/features/models/ModelHubRuntimePanel";
import { LocalServerAcceptancePanel } from "@/features/models/LocalServerAcceptancePanel";
import { ModelHubLifecycleEvidencePanel } from "@/features/models/ModelHubLifecycleEvidencePanel";
import { RuntimeRecoveryPerformanceEvidencePanel } from "@/features/models/RuntimeRecoveryPerformanceEvidencePanel";
import { RuntimeFabricEvidencePanel } from "@/features/models/RuntimeFabricEvidencePanel";
import { ModelSupplyChainOperationsPanel } from "@/features/models/ModelSupplyChainOperationsPanel";

const CatalogView = dynamic(() => import("./CatalogView").then(m => m.CatalogView));

type ModelView = "library" | "discover" | "runtime";

function viewForHash(hash: string): ModelView {
  if (["#model-runtime", "#runtime-fabric-live-performance", "#local-server-live-acceptance"].includes(hash))
    return "runtime";
  return hash === "#model-discover" ? "discover" : "library";
}

export function ModelsStudioShell() {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const isEnglish = locale.startsWith("en");

  const [view, setView] = useState<ModelView>("library");
  const [visited, setVisited] = useState({ discover: false, runtime: false });

  useEffect(() => {
    function reveal() {
      const hash = window.location.hash;
      const next = viewForHash(hash);
      setView(next);
      if (next !== "library") setVisited((previous) => ({ ...previous, [next]: true }));
      if (hash === "#model-file-checks") {
        const checks = document.querySelector<HTMLDetailsElement>(hash);
        if (checks) checks.open = true;
      }
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  return (
    <StudioSurface accent="emerald" className="models-studio flex flex-col gap-4">
      <StudioIdentityBand
        accent="emerald"
        className="mb-0"
        eyebrow=""
        title={ui("模型库", "Models", "模型庫", "모델", "モデル")}
        description={
          ui("选择本地模型开始评测，也可以搜索新模型或检查运行环境。", "Choose a local model, find a new one or check your runtime.", "選擇本地模型開始評測，也可以搜尋新模型或檢查執行環境。", "로컬 모델을 선택해 평가하거나 새 모델을 찾고 실행 환경을 확인하세요.", "ローカルモデルの選択、新しいモデルの検索、実行環境の確認ができます。")
        }
        side={
          <div className="flex flex-wrap gap-2">
            <Link href="/agent" className="mw-action">
              <StudioIcon name="chat" size={15} />
              {ui("开始对话", "Chat", "開始對話", "채팅 시작", "チャットを開始")}
            </Link>
            <Link href="/admin" className="mw-action">
              <StudioIcon name="monitor" size={15} />
              {ui("运行监控", "Monitor", "執行監控", "모니터링", "稼働状況")}
            </Link>
          </div>
        }
      />
      <nav className="mw-tabs" aria-label={ui("模型管理", "Model workspace", "模型管理", "모델 관리", "モデル管理")}>
        <a href="#model-library" aria-current={view === "library" ? "page" : undefined}>
          <StudioIcon name="models" size={16}/>{ui("本地模型", "Local models", "本地模型", "로컬 모델", "ローカルモデル")}
        </a>
        <a href="#model-discover" aria-current={view === "discover" ? "page" : undefined}>
          <StudioIcon name="search" size={16}/>{ui("发现与安装", "Find and install", "發現與安裝", "검색 및 설치", "検索とインストール")}
        </a>
        <a href="#model-runtime" aria-current={view === "runtime" ? "page" : undefined}>
          <StudioIcon name="device" size={16}/>{ui("运行服务与测试", "Runtime and tests", "執行服務與測試", "런타임 및 테스트", "実行環境とテスト")}
        </a>
      </nav>
      <div hidden={view !== "library"}>
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <ModelEvaluationTargets isEnglish={isEnglish} />
          {view === "library" && <CatalogView />}
          <ModelFileChecks english={isEnglish} />
        </div>
      </div>
      <div hidden={view !== "discover"}>
        <div className="grid min-w-0 grid-cols-1 gap-4">
          {visited.discover && <ModelDiscoveryPanel locale={locale} />}
          <DeferredSection title={ui("下载记录与文件校验", "Download history and integrity checks", "下載記錄與檔案驗證", "다운로드 기록 및 파일 검증", "ダウンロード履歴とファイル検証")}>
            <ModelHubLifecycleEvidencePanel />
            <ModelSupplyChainOperationsPanel />
          </DeferredSection>
        </div>
      </div>
      <div hidden={view !== "runtime"}>
        <div className="grid min-w-0 grid-cols-1 gap-4">
          {visited.runtime && <ModelHubRuntimePanel embedded english={isEnglish} />}
          <DeferredSection
            title={ui("本地服务与性能测试", "Local service and performance tests", "本地服務與性能測試", "로컬 서비스 및 성능 테스트", "ローカルサービスと性能テスト")}
            anchors="runtime-fabric-live-performance local-server-live-acceptance"
          >
            <RuntimeFabricEvidencePanel />
            <LocalServerAcceptancePanel />
            <RuntimeRecoveryPerformanceEvidencePanel />
          </DeferredSection>
        </div>
      </div>
    </StudioSurface>
  );
}
