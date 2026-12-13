"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";
import type {
  AgentBenchmarkResponse,
  AgentCompareIntent,
  AgentCompareLaneProgress,
  AgentCompareOutputShape,
  AgentCompareProgress,
  AgentCompareResponse,
  AgentProviderProfile,
  AgentRuntimeStatus,
  AgentTarget,
  AgentThinkingMode
} from "@/lib/agent/types";
import { COMPARE_PROGRESS_API_PATH } from "./contracts";

function pollCompareStatus(load: (signal: AbortSignal) => Promise<void>) {
  const controller = new AbortController();
  let timer: number | undefined;
  async function poll() {
    try {
      await load(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
    } finally {
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 1500);
    }
  }
  void poll();
  return () => { controller.abort(); window.clearTimeout(timer); };
}

type Setter<T> = Dispatch<SetStateAction<T>>;

type UseCompareLifecycleInput = {
  agentTargets: AgentTarget[];
  selectedTargetId: string;
  compareTargetIds: string[];
  compareIntent: AgentCompareIntent;
  compareOutputShape: AgentCompareOutputShape;
  comparePending: boolean;
  compareRequestId: string;
  compareResult: AgentCompareResponse | null;
  contextWindow: number;
  enableRetrieval: boolean;
  enableTools: boolean;
  input: string;
  providerProfile: AgentProviderProfile;
  systemPrompt: string;
  thinkingMode: AgentThinkingMode;
  maxCompareLanes: number;
  setCompareTargetIds: Setter<string[]>;
  setCompareError: Setter<string>;
  setBenchmarkError: Setter<string>;
  setCompareBaseTargetId: Setter<string>;
  setCompareRuntimeByTargetId: Setter<Record<string, AgentRuntimeStatus>>;
  setCompareProgressByTargetId: Setter<Record<string, AgentCompareLaneProgress>>;
};

export function useCompareLifecycle({
  agentTargets,
  selectedTargetId,
  compareTargetIds,
  compareIntent,
  compareOutputShape,
  comparePending,
  compareRequestId,
  compareResult,
  contextWindow,
  enableRetrieval,
  enableTools,
  input,
  providerProfile,
  systemPrompt,
  thinkingMode,
  maxCompareLanes,
  setCompareTargetIds,
  setCompareError,
  setBenchmarkError,
  setCompareBaseTargetId,
  setCompareRuntimeByTargetId,
  setCompareProgressByTargetId
}: UseCompareLifecycleInput) {
  useEffect(() => {
    setCompareError("");
    setBenchmarkError("");
  }, [
    compareIntent,
    compareOutputShape,
    compareTargetIds,
    contextWindow,
    enableRetrieval,
    enableTools,
    input,
    providerProfile,
    setBenchmarkError,
    setCompareError,
    systemPrompt,
    thinkingMode
  ]);

  useEffect(() => {
    if (!compareResult?.results.length) {
      setCompareBaseTargetId("");
      return;
    }
    setCompareBaseTargetId((current) => {
      if (current && compareResult.results.some((lane) => lane.targetId === current)) {
        return current;
      }
      return compareResult.results[0]?.targetId || "";
    });
  }, [compareResult, setCompareBaseTargetId]);

  useEffect(() => {
    setCompareRuntimeByTargetId((current) => {
      const nextEntries = Object.entries(current).filter(([targetId]) => compareTargetIds.includes(targetId));
      return nextEntries.length === Object.keys(current).length ? current : Object.fromEntries(nextEntries);
    });
  }, [compareTargetIds, setCompareRuntimeByTargetId]);

  useEffect(() => {
    setCompareProgressByTargetId((current) => {
      const nextEntries = Object.entries(current).filter(([targetId]) => compareTargetIds.includes(targetId));
      return nextEntries.length === Object.keys(current).length ? current : Object.fromEntries(nextEntries);
    });
  }, [compareTargetIds, setCompareProgressByTargetId]);

  useEffect(() => {
    if (!comparePending) return;
    const localCompareTargetIds = compareTargetIds.filter(
      (targetId) => agentTargets.some((target) => target.id === targetId && target.execution === "local" && target.runtimeOwnership !== "user-managed")
    );
    if (!localCompareTargetIds.length) return;

    async function loadCompareRuntimeStatuses(signal: AbortSignal) {
      try {
        const responses = await Promise.allSettled(
          localCompareTargetIds.map(async (targetId) => {
            const query = new URLSearchParams({
              targetId,
              thinkingMode
            });
            const response = await fetch(`/api/agent/runtime?${query.toString()}`, {
              cache: "no-store", signal
            });
            const payload = (await response.json()) as AgentRuntimeStatus & { error?: string };
            if (!response.ok) {
              throw new Error(payload.error || `Failed to load runtime for ${targetId}.`);
            }
            return [targetId, payload] as const;
          })
        );
        if (!signal.aborted) {
          const entries = responses.flatMap(response => response.status === "fulfilled" ? [response.value] : []);
          if (entries.length) setCompareRuntimeByTargetId(current => ({ ...current, ...Object.fromEntries(entries) }));
        }
      } catch {
        // Keep the latest known runtime snapshot if a polling round fails.
      }
    }

    return pollCompareStatus(loadCompareRuntimeStatuses);
  }, [agentTargets, comparePending, compareTargetIds, setCompareRuntimeByTargetId, thinkingMode]);

  useEffect(() => {
    if (!comparePending || !compareRequestId) return;

    async function loadCompareProgress(signal: AbortSignal) {
      try {
        const query = new URLSearchParams({ requestId: compareRequestId });
        const response = await fetch(`${COMPARE_PROGRESS_API_PATH}?${query.toString()}`, {
          cache: "no-store", signal
        });
        const payload = (await response.json()) as AgentCompareProgress & { error?: string };
        if (!response.ok) {
          throw new Error(payload.error || `Failed to load compare progress for ${compareRequestId}.`);
        }
        if (!signal.aborted) {
          setCompareProgressByTargetId(
            Object.fromEntries(payload.lanes.map((lane) => [lane.targetId, lane]))
          );
        }
      } catch {
        // Keep the latest known compare progress snapshot if a polling round fails.
      }
    }

    return pollCompareStatus(loadCompareProgress);
  }, [comparePending, compareRequestId, setCompareProgressByTargetId]);

  useEffect(() => {
    setCompareTargetIds((current) => {
      const validTargetIds = current.filter((targetId) => agentTargets.some((target) => target.id === targetId));
      const deduped = Array.from(new Set(validTargetIds));
      if (!deduped.includes(selectedTargetId)) {
        deduped.unshift(selectedTargetId);
      }
      const next = deduped.slice(0, maxCompareLanes);
      return next.length === current.length && next.every((id, i) => current[i] === id) ? current : next;
    });
  }, [agentTargets, maxCompareLanes, selectedTargetId, setCompareTargetIds]);
}
