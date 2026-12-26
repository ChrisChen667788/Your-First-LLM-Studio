import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import { getBenchmarkContextRecommendationHelper } from "@/lib/agent/context-recommendation";
import type {
  AgentRuntimeLogSummary,
  AgentRuntimeStatus,
  AgentTarget,
} from "@/lib/agent/types";
import { formatRecommendedContextBadge } from "./telemetry-components";
import {
  describeAdminRuntimeAlias,
  describeAdminRuntimePhase,
} from "./runtime-formatters";
import type { AdminRuntimeRecoveryEvidence } from "./runtime-recovery-evidence";

export type AdminRuntimeMetricSample = {
  timestamp: string;
  gatewayCpuPct: number | null;
  gatewayResidentMemoryMb: number | null;
  gatewayGpuPct: number | null;
  gatewayGpuMemoryMb: number | null;
  gatewayEnergySignalPct: number | null;
  gatewayDiskUsedPct: number | null;
  modelStorageFootprintMb: number | null;
};

type RuntimeOverviewText = {
  supervisor: string;
  gateway: string;
  restartCount: string;
  lastExitCode: string;
  lastStart: string;
  lastExit: string;
  ok: string;
  failed: string;
  unknown: string;
};

function numericHistory(
  samples: AdminRuntimeMetricSample[],
  key: keyof AdminRuntimeMetricSample,
) {
  return samples
    .map((entry) => entry[key])
    .filter(
      (value): value is number =>
        typeof value === "number" && Number.isFinite(value),
    );
}

export function buildAdminRuntimeTargetViewModel(input: {
  target: AgentTarget;
  runtime: AgentRuntimeStatus | null | undefined;
  metricHistory: AdminRuntimeMetricSample[];
  localTargets: AgentTarget[];
  locale: string;
  action: string;
  runtimeMessage: string;
  logExcerpt: string;
  logSummary?: AgentRuntimeLogSummary | null;
  runtimeLogQuery: string;
  runtimeLogLimit: number;
  lastSwitchMs: number | null;
  lastSwitchAt: string | null;
  recoveryEvidence?: AdminRuntimeRecoveryEvidence | null;
  text: RuntimeOverviewText;
}) {
  const {
    target,
    metricHistory,
    localTargets,
    locale,
    text,
  } = input;
  const ui = interfaceText(preferredLocale(locale, []));
  const runtime = input.runtime || undefined;
  const runtimeIsIdle = runtime?.phase === "unloaded";
  const loadedAliasForTarget =
    runtime?.loadedAlias === target.id ? runtime.loadedAlias : null;
  const gatewayLoadedOtherAlias =
    runtime?.loadedAlias && runtime.loadedAlias !== target.id
      ? runtime.loadedAlias
      : null;
  const liveCostTargetLabel = loadedAliasForTarget
    ? target.label
    : gatewayLoadedOtherAlias
      ? describeAdminRuntimeAlias(gatewayLoadedOtherAlias, localTargets)
      : null;
  const supervisorValue = runtime?.supervisorPid
    ? String(runtime.supervisorPid)
    : runtimeIsIdle
      ? ui("按需", "On-demand", "隨需", "필요 시", "オンデマンド")
      : "—";
  const supervisorDetail = runtime?.supervisorPid
    ? runtime.supervisorAlive
      ? text.ok
      : text.failed
    : runtimeIsIdle
      ? ui("空载时无需常驻", "Not required while idle", "閒置時無需常駐", "유휴 시 상주 불필요", "待機中は常駐不要")
      : text.unknown;
  const gatewayValue = runtime?.gatewayPid ? String(runtime.gatewayPid) : "—";
  const gatewayDetail = runtime?.gatewayAlive
    ? runtimeIsIdle
      ? ui("空载", "Idle", "閒置", "유휴", "待機中")
      : text.ok
    : runtimeIsIdle
      ? ui("冷启动", "Cold", "冷啟動", "콜드 스타트", "コールドスタート")
      : text.failed;

  return {
    runtime,
    cpuHistory: numericHistory(metricHistory, "gatewayCpuPct"),
    rssHistory: numericHistory(metricHistory, "gatewayResidentMemoryMb"),
    gpuHistory: numericHistory(metricHistory, "gatewayGpuPct"),
    gpuMemoryHistory: numericHistory(metricHistory, "gatewayGpuMemoryMb"),
    energyHistory: numericHistory(metricHistory, "gatewayEnergySignalPct"),
    diskUsedHistory: numericHistory(metricHistory, "gatewayDiskUsedPct"),
    action: input.action,
    runtimeMessage: input.runtimeMessage,
    logExcerpt: input.logExcerpt,
    logSummary: input.logSummary || undefined,
    runtimePhase: describeAdminRuntimePhase(runtime || null, locale),
    runtimeLogQuery: input.runtimeLogQuery,
    runtimeLogLimit: input.runtimeLogLimit,
    loadedAliasForTarget,
    gatewayLoadedOtherAlias,
    liveCostTargetLabel,
    recommendedContextBadge: formatRecommendedContextBadge(
      target.recommendedContextWindow,
    ),
    benchmarkContextHelper:
      target.execution === "local"
        ? getBenchmarkContextRecommendationHelper(locale)
        : "",
    lastSwitchMsForTarget: input.lastSwitchMs,
    lastSwitchAtForTarget: input.lastSwitchAt,
    recoveryEvidence: input.recoveryEvidence || null,
    runtimeIsIdle,
    overviewCards: [
      { label: text.supervisor, value: supervisorValue, detail: supervisorDetail },
      { label: text.gateway, value: gatewayValue, detail: gatewayDetail },
      {
        label: text.restartCount,
        value: String(runtime?.restartCount ?? 0),
        detail: ui("累计网关重启次数", "Gateway restarts observed", "累計閘道重新啟動次數", "누적 게이트웨이 재시작 횟수", "ゲートウェイ再起動回数"),
      },
      {
        label: text.lastExitCode,
        value:
          typeof runtime?.lastExitCode === "number"
            ? String(runtime.lastExitCode)
            : "—",
        detail: ui("最近一次进程退出码", "Latest process exit code", "最近一次處理程序結束碼", "최근 프로세스 종료 코드", "直近の終了コード"),
      },
      {
        label: text.lastStart,
        value: runtime?.lastStartAt
          ? new Date(runtime.lastStartAt).toLocaleString(locale)
          : "—",
        detail: ui("最近一次网关启动", "Last gateway start", "最近一次閘道啟動", "최근 게이트웨이 시작", "前回の起動"),
      },
      {
        label: text.lastExit,
        value: runtime?.lastExitAt
          ? new Date(runtime.lastExitAt).toLocaleString(locale)
          : "—",
        detail: ui("最近一次网关退出", "Last gateway stop", "最近一次閘道停止", "최근 게이트웨이 정지", "前回の停止"),
      },
    ],
  };
}
