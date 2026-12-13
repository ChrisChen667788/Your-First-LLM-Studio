import { prewarmLocalTargetWithRecovery } from "@/features/agent/runtime-prewarm";
import { touchCompareLaneProgress } from "@/lib/agent/compare-progress-store";
import { restartLocalGateway } from "@/lib/agent/local-gateway";
import type { AgentCompareProgress } from "@/lib/agent/types";

const COMPARE_LOCAL_PREWARM_WAIT_MS = 120000;
const COMPARE_LOCAL_PREWARM_POLL_MS = 1500;
const COMPARE_LOCAL_LOADING_STALL_MS = 90000;

type LocalGatewayHealthPayload = {
  loaded_alias?: string | null;
  loading_alias?: string | null;
  loading_elapsed_ms?: number | null;
  loading_error?: string | null;
  busy?: boolean;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function healthUrl(baseUrl: string) {
  return `${baseUrl.replace(/\/v1$/, "")}/health`;
}

async function fetchLocalGatewayHealth(baseUrl: string, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(healthUrl(baseUrl), {
      cache: "no-store",
      signal: controller.signal
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as LocalGatewayHealthPayload;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function ensureCompareLocalLaneReady(params: {
  requestId: string;
  baseUrl: string;
  model: string;
  targetId: string;
  targetLabel: string;
}) {
  const { requestId, baseUrl, model, targetId, targetLabel } = params;
  let recoveryNote = "";
  let restarted = false;

  const setLaneProgress = (
    patch: Partial<AgentCompareProgress["lanes"][number]> & {
      phase: AgentCompareProgress["lanes"][number]["phase"];
      detail: string;
      recordTimeline?: boolean;
    }
  ) => {
    touchCompareLaneProgress(requestId, targetId, patch);
  };

  const runPrewarm = async (allowRetry = true) =>
    prewarmLocalTargetWithRecovery({
      baseUrl,
      model,
      targetId,
      targetLabel,
      allowRetry
    });

  setLaneProgress({
    phase: "prewarming",
    detail: `Checking the local runtime and prewarming ${targetLabel}.`,
    recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
    recordTimeline: true
  });

  let prewarm = await runPrewarm(true);
  if (!prewarm.ok) {
    setLaneProgress({
      phase: "failed",
      detail: prewarm.message,
      warning: prewarm.message,
      recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
      recordTimeline: true
    });
    return { ok: false as const, message: prewarm.message };
  }
  if (prewarm.status === "ready") {
    setLaneProgress({
      phase: "running",
      detail: `${targetLabel} is ready. Starting compare inference.`,
      recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
      recordTimeline: true
    });
    return { ok: true as const, warning: undefined };
  }

  setLaneProgress({
    phase: "loading",
    detail: `${targetLabel} is still loading. Compare will trigger one recovery if loading reaches ${Math.round(
      COMPARE_LOCAL_LOADING_STALL_MS / 1000
    )}s.`,
    recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
    recordTimeline: true
  });

  const startedAt = Date.now();
  while (Date.now() - startedAt < COMPARE_LOCAL_PREWARM_WAIT_MS) {
    const health = await fetchLocalGatewayHealth(baseUrl);
    if (health?.loaded_alias === model && !health.loading_alias) {
      setLaneProgress({
        phase: "running",
        detail: `${targetLabel} finished loading. Starting compare inference.`,
        recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
        recordTimeline: true
      });
      return {
        ok: true as const,
        warning: recoveryNote || (prewarm.status !== "ready" ? prewarm.message : undefined)
      };
    }

    const loadingCurrentTarget = health?.loading_alias === model;
    const loadingStalled =
      loadingCurrentTarget &&
      typeof health?.loading_elapsed_ms === "number" &&
      health.loading_elapsed_ms >= COMPARE_LOCAL_LOADING_STALL_MS;

    if (loadingCurrentTarget) {
      const loadingElapsedMs =
        typeof health?.loading_elapsed_ms === "number" ? health.loading_elapsed_ms : null;
      setLaneProgress({
        phase: "loading",
        detail:
          loadingElapsedMs !== null
            ? `${targetLabel} has been loading for ${Math.max(1, Math.round(loadingElapsedMs / 1000))}s. Compare will restart the gateway once if this lane stays stalled.`
            : `${targetLabel} is still loading. Compare is watching for a stalled local runtime before recovering it.`,
        loadingElapsedMs,
        recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
        recordTimeline: false
      });
    }

    if ((health?.loading_error || loadingStalled) && !restarted) {
      const recoveryTriggerElapsedMs =
        typeof health?.loading_elapsed_ms === "number"
          ? health.loading_elapsed_ms
          : Date.now() - startedAt;
      const recoveryAction = health?.loading_error
        ? `Restarted the local gateway after ${Math.max(1, Math.round(recoveryTriggerElapsedMs / 1000))}s because ${targetLabel} reported a loading error.`
        : `Restarted the local gateway after ${Math.max(1, Math.round(recoveryTriggerElapsedMs / 1000))}s because ${targetLabel} exceeded the compare loading budget.`;
      setLaneProgress({
        phase: "recovering",
        detail: recoveryAction,
        loadingElapsedMs:
          typeof health?.loading_elapsed_ms === "number" ? health.loading_elapsed_ms : null,
        recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
        recoveryAction,
        recoveryTriggeredAt: new Date().toISOString(),
        recoveryTriggerElapsedMs,
        recordTimeline: true
      });
      const restartedOk = await restartLocalGateway(baseUrl, { waitMs: 180000, autoPrewarmModel: "false" });
      if (!restartedOk) {
        setLaneProgress({
          phase: "failed",
          detail: health?.loading_error || `${targetLabel} load recovery timed out after restart.`,
          warning: health?.loading_error || `${targetLabel} load recovery timed out after restart.`,
          recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
          recordTimeline: true
        });
        return {
          ok: false as const,
          message: health?.loading_error || `${targetLabel} load recovery timed out after restart.`
        };
      }
      restarted = true;
      recoveryNote = health?.loading_error
        ? `Recovered after restarting the local gateway because ${targetLabel} reported a loading error.`
        : `Recovered after restarting the local gateway because ${targetLabel} exceeded the compare loading budget.`;
      setLaneProgress({
        phase: "prewarming",
        detail: `Retrying ${targetLabel} after compare recovery.`,
        recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
        recoveryAction,
        recordTimeline: true
      });
      const retryPrewarm = await runPrewarm(false);
      if (!retryPrewarm.ok) {
        setLaneProgress({
          phase: "failed",
          detail: retryPrewarm.message,
          warning: retryPrewarm.message,
          recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
          recoveryAction,
          recordTimeline: true
        });
        return { ok: false as const, message: retryPrewarm.message };
      }
      prewarm = retryPrewarm;
      if (retryPrewarm.status === "ready") {
        setLaneProgress({
          phase: "running",
          detail: `${targetLabel} recovered and is ready. Starting compare inference.`,
          recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
          recoveryAction,
          recordTimeline: true
        });
        return { ok: true as const, warning: recoveryNote };
      }
    }

    await sleep(COMPARE_LOCAL_PREWARM_POLL_MS);
  }

  const timeoutMessage = `${targetLabel} did not finish loading within the compare window (${Math.round(
    COMPARE_LOCAL_PREWARM_WAIT_MS / 1000
  )}s).`;
  setLaneProgress({
    phase: "failed",
    detail: timeoutMessage,
    warning: timeoutMessage,
    recoveryThresholdMs: COMPARE_LOCAL_LOADING_STALL_MS,
    recordTimeline: true
  });
  return {
    ok: false as const,
    message: timeoutMessage
  };
}
