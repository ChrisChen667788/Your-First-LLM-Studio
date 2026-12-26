import type { AgentProviderHealthDeskItem } from "@/lib/agent/types";

type NumberPoint = { value: number; timestamp: string };
type TelemetryPoint = {
  timestamp: string;
  memoryUsedPct?: number | null;
  batteryPercent?: number | null;
  gpuProxyPct?: number | null;
  diskUsedPct?: number | null;
  energyProxyPct?: number | null;
  activeForTarget?: number | null;
};

type AdminOperationsSource<TLatestTelemetry> = {
  latestTelemetry?: TLatestTelemetry;
  providerHealthDesk?: AgentProviderHealthDeskItem[];
  series?: {
    requests?: NumberPoint[];
    totalTokens?: NumberPoint[];
    telemetry?: TelemetryPoint[];
    firstTokenLatency?: NumberPoint[];
    totalLatency?: NumberPoint[];
    appOverhead?: NumberPoint[];
    tokenThroughput?: NumberPoint[];
  };
} | null;

export function buildAdminOperationsReadModel<TLatestTelemetry>(
  data: AdminOperationsSource<TLatestTelemetry>,
) {
  const series = data?.series;
  const telemetry = series?.telemetry || [];
  return {
    latestTelemetry: data?.latestTelemetry,
    providerHealthDeskRows: data?.providerHealthDesk || [],
    requestValues: series?.requests || [],
    tokenValues: series?.totalTokens || [],
    memoryValues: telemetry.map((entry) => ({
      timestamp: entry.timestamp,
      value: entry.memoryUsedPct ?? null,
    })),
    batteryValues: telemetry.map((entry) => ({
      timestamp: entry.timestamp,
      value: entry.batteryPercent ?? null,
    })),
    gpuValues: telemetry.map((entry) => ({ timestamp: entry.timestamp, value: entry.gpuProxyPct ?? null })),
    storageValues: telemetry.map((entry) => ({
      timestamp: entry.timestamp,
      value: entry.diskUsedPct ?? null,
    })),
    energyValues: telemetry.map((entry) => ({
      timestamp: entry.timestamp,
      value: entry.energyProxyPct ?? null,
    })),
    concurrencyValues: telemetry.map((entry) => ({
      timestamp: entry.timestamp,
      value: entry.activeForTarget ?? null,
    })),
    firstTokenLatencyValues: series?.firstTokenLatency || [],
    totalLatencyValues: series?.totalLatency || [],
    appOverheadValues: series?.appOverhead || [],
    tokenThroughputValues: series?.tokenThroughput || [],
  };
}
