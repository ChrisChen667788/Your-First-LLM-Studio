import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import type { AgentRuntimeStatus } from "@/lib/agent/types";
import { RuntimeMetricSparkline } from "./telemetry-components";

export type AdminRuntimeMetricsGridProps = {
  locale: string;
  runtime?: AgentRuntimeStatus;
  liveCostTargetLabel: string | null;
  overviewCards: Array<{ label: string; value: string; detail: string }>;
  cpuHistory: number[];
  rssHistory: number[];
  gpuHistory: number[];
  gpuMemoryHistory: number[];
  energyHistory: number[];
  diskUsedHistory: number[];
};

export function AdminRuntimeMetricsGrid({
  locale,
  runtime,
  liveCostTargetLabel,
  overviewCards,
  cpuHistory,
  rssHistory,
  gpuHistory,
  gpuMemoryHistory,
  energyHistory,
  diskUsedHistory,
}: AdminRuntimeMetricsGridProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {overviewCards.map((card) => (
        <div key={card.label} className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3.5 text-sm text-slate-300">
          <p className="text-xs uppercase tracking-[0.08em] text-slate-500">{card.label}</p>
          <p className="mt-2 text-lg font-semibold text-white">{card.value}</p>
          <p className="mt-2 text-xs leading-5 text-slate-400">{card.detail}</p>
        </div>
      ))}
      <RuntimeMetricSparkline
        title={ui("网关 CPU", "Gateway CPU", "網關 CPU", "게이트웨이 CPU", "ゲートウェイ CPU")}
        latest={typeof runtime?.gatewayCpuPct === "number" ? `${runtime.gatewayCpuPct.toFixed(1)}%` : "--"}
        values={cpuHistory}
        tone="cyan"
        helper={
          liveCostTargetLabel
            ? `${ui("实时进程负载", "Live process usage", "即時處理程序負載", "실시간 프로세스 사용량", "プロセス使用量")} · ${liveCostTargetLabel}`
            : ui("当前未加载模型", "No model loaded", "當前未載入模型", "로드된 모델 없음", "読み込んだモデルなし")
        }
      />
      <RuntimeMetricSparkline
        title={ui("网关常驻内存", "Gateway RSS", "網關常駐記憶體", "게이트웨이 상주 메모리", "ゲートウェイ常駐メモリ")}
        latest={typeof runtime?.gatewayResidentMemoryMb === "number" ? `${runtime.gatewayResidentMemoryMb.toFixed(1)} MB` : "--"}
        values={rssHistory}
        tone="emerald"
        helper={ui("共享网关进程的常驻内存用量", "Resident memory used by the shared gateway process", "共享網關進程的常駐記憶體用量", "공유 게이트웨이 프로세스의 상주 메모리", "共有ゲートウェイプロセスの常駐メモリ")}
      />
      <RuntimeMetricSparkline
        title={ui("网关 GPU", "Gateway GPU", "網關 GPU", "게이트웨이 GPU", "ゲートウェイ GPU")}
        latest={typeof runtime?.gatewayGpuPct === "number" ? `${runtime.gatewayGpuPct.toFixed(1)}%` : "--"}
        values={gpuHistory}
        tone="violet"
        helper={ui("通过 ioreg 读取 Apple AGX 利用率，无需管理员权限。", "Apple AGX usage from ioreg. No administrator access needed.", "通過 ioreg 讀取 Apple AGX 利用率，無需管理員權限。", "ioreg에서 Apple AGX 사용률을 읽습니다. 관리자 권한이 필요 없습니다.", "ioreg で Apple AGX 使用率を取得します。管理者権限は不要です。")}
      />
      <RuntimeMetricSparkline
        title={ui("GPU 显存", "GPU memory", "GPU 顯存", "GPU 메모리", "GPU メモリ")}
        latest={typeof runtime?.gatewayGpuMemoryMb === "number" ? `${runtime.gatewayGpuMemoryMb.toFixed(1)} MB` : "--"}
        values={gpuMemoryHistory}
        tone="amber"
        helper={ui("AGX 当前使用的共享内存", "Shared memory in use by AGX", "AGX 當前使用的共享記憶體", "AGX가 사용하는 공유 메모리", "AGX が使用中の共有メモリ")}
      />
      <RuntimeMetricSparkline
        title={ui("估算能耗", "Estimated energy use", "估算能耗", "추정 에너지 사용량", "推定エネルギー使用量")}
        latest={typeof runtime?.gatewayEnergySignalPct === "number" ? `${runtime.gatewayEnergySignalPct.toFixed(1)}%` : "--"}
        values={energyHistory}
        tone="amber"
        helper={ui("根据 CPU、GPU、繁忙程度及供电方式估算。", "Estimated from CPU, GPU, activity and power source.", "根據 CPU、GPU、繁忙程度及供電方式估算。", "CPU, GPU, 활동 및 전원으로 추정합니다.", "CPU、GPU、稼働状況、電源から推定します。")}
      />
      <RuntimeMetricSparkline
        title={ui("存储占用", "Storage used", "儲存佔用", "저장 공간 사용량", "ストレージ使用量")}
        latest={typeof runtime?.gatewayDiskUsedPct === "number" ? `${runtime.gatewayDiskUsedPct.toFixed(1)}%` : "--"}
        values={diskUsedHistory}
        tone="emerald"
        helper={
          `${ui("系统磁盘占用 · 模型体积", "System disk usage · Model size", "系統磁碟佔用 · 模型大小", "디스크 사용량 · 모델 크기", "ディスク使用率 · モデルサイズ")} ${typeof runtime?.modelStorageFootprintMb === "number" ? `${runtime.modelStorageFootprintMb.toFixed(1)} MB` : "--"}`
        }
      />
    </div>
  );
}
