import type { AdminDashboardResponse } from "@/features/admin/dashboard-contract";

const TREND_TONES = ["cyan", "emerald", "amber", "violet"] as const;

export function buildAdminBenchmarkTrendLines(
  trends?: AdminDashboardResponse["benchmarkTrends"] | null,
) {
  return (trends ?? []).map((entry, index) => {
    const { targetLabel, providerProfile, thinkingMode, resolvedModel, points } = entry;
    const latest = points.at(-1);
    const label = [targetLabel];
    if (providerProfile !== "default" || thinkingMode !== "standard") {
      label.push(providerProfile);
      if (thinkingMode === "thinking") label.push("thinking");
    }
    if (resolvedModel) label.push(resolvedModel);

    return {
      label: label.join(" · "),
      tone: TREND_TONES[index % TREND_TONES.length],
      firstTokenValues: points.map((point) => point.avgFirstTokenLatencyMs),
      totalLatencyValues: points.map((point) => point.avgLatencyMs),
      throughputValues: points.map((point) => point.avgTokenThroughputTps),
      latestFirstTokenLatencyMs: latest?.avgFirstTokenLatencyMs ?? null,
      latestTotalLatencyMs: latest?.avgLatencyMs ?? null,
      latestThroughputTps: latest?.avgTokenThroughputTps ?? null,
    };
  });
}
