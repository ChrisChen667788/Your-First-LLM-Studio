import { createHash } from "node:crypto";

import { readChatLogs, type StoredChatLog } from "@/lib/agent/log-store";

export const AGENT_INTERACTION_CACHE_SCHEMA_VERSION =
  "agent.interaction-cache-attribution.v1" as const;

type CacheObservation = Pick<
  StoredChatLog,
  "id" | "targetId" | "resolvedModel" | "cacheHit" | "cacheMode" | "latencyMs" | "usage" | "usageSource" | "cachedResponseUsage"
>;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function average(values: number[]) {
  return values.length
    ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
    : null;
}

export function buildInteractionCacheAttribution(rows: CacheObservation[]) {
  const nativeRows = rows.filter((row) => row.cacheHit !== true &&
    row.usageSource !== "local-response-cache" && Boolean(row.usage.nativeUsage?.length));
  const nativeTokens = (field: "cachedInputTokens" | "cacheCreationInputTokens") => {
    const observed = nativeRows.filter((row) => row.usage[field] !== undefined);
    return { observations: observed.length, tokens: observed.length ? observed.reduce((sum, row) => sum + (row.usage[field] ?? 0), 0) : null };
  };
  const attributed = rows.filter((row) => typeof row.cacheHit === "boolean");
  const hits = attributed.filter((row) => row.cacheHit);
  const misses = attributed.filter((row) => !row.cacheHit);
  const byTarget = [...new Set(attributed.map((row) => row.targetId))].map((targetId) => {
    const targetRows = attributed.filter((row) => row.targetId === targetId);
    const targetHits = targetRows.filter((row) => row.cacheHit);
    return {
      targetId,
      observations: targetRows.length,
      hitRatePct: targetRows.length
        ? Number(((targetHits.length / targetRows.length) * 100).toFixed(2))
        : 0,
      observedPromptTokensOnHits: targetHits.reduce(
        (sum, row) => sum + (row.cachedResponseUsage || row.usage).promptTokens,
        0,
      ),
      averageLatencyMs: average(targetRows.map((row) => row.latencyMs)),
    };
  });
  const withoutDigest = {
    localCacheSource: "application-response-cache" as const,
    observations: rows.length,
    attributed: attributed.length,
    hits: hits.length,
    misses: misses.length,
    hitRatePct: attributed.length
      ? Number(((hits.length / attributed.length) * 100).toFixed(2))
      : 0,
    hitLatencyMs: average(hits.map((row) => row.latencyMs)),
    missLatencyMs: average(misses.map((row) => row.latencyMs)),
    observedPromptTokensOnHits: hits.reduce(
      (sum, row) => sum + (row.cachedResponseUsage || row.usage).promptTokens,
      0,
    ),
    byTarget,
    nativeBilling: {
      source: "provider-response-usage" as const,
      observations: nativeRows.length,
      cachedInput: nativeTokens("cachedInputTokens"),
      cacheCreationInput: nativeTokens("cacheCreationInputTokens"),
      fieldCoverage: {
        cachedInputReported: nativeRows.filter((row) => row.usage.cachedInputTokens !== undefined).length,
        cachedInputMissing: nativeRows.filter((row) => row.usage.cachedInputTokens === undefined).length,
        cachedInputZero: nativeRows.filter((row) => row.usage.cachedInputTokens === 0).length,
        cacheCreationReported: nativeRows.filter((row) => row.usage.cacheCreationInputTokens !== undefined).length,
        cacheCreationMissing: nativeRows.filter((row) => row.usage.cacheCreationInputTokens === undefined).length,
        cacheCreationZero: nativeRows.filter((row) => row.usage.cacheCreationInputTokens === 0).length,
      },
      receipts: nativeRows.map((row) => ({
        chatLogId: row.id, targetId: row.targetId, resolvedModel: row.resolvedModel,
        nativeUsage: row.usage.nativeUsage,
      })),
      invoiceReconciled: false as const,
      financialSavings: null,
    },
  };
  return { ...withoutDigest, attributionDigest: digest(withoutDigest) };
}

export function readInteractionCacheEvidence() {
  const attribution = buildInteractionCacheAttribution(readChatLogs({ limit: 500 }));
  return {
    ok: true as const,
    schemaVersion: AGENT_INTERACTION_CACHE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    sourceStatus: "pass" as const,
    localStatus:
      attribution.hits > 0 && attribution.misses > 0
        ? "pass" as const
        : "hold" as const,
    productionStatus: "hold" as const,
    attribution,
    blockers: [
      ...(attribution.hits > 0 && attribution.misses > 0
        ? []
        : ["Both cache-hit and cache-miss observations are required for a local comparison."]),
      "Provider-native cached-token billing receipts are required before observed prompt tokens may be reported as financial savings.",
    ],
  };
}
