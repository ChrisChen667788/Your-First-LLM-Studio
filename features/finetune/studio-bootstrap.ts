"use client";

import { useCallback, useEffect } from "react";
import type { AgentTarget } from "@/lib/agent/types";
import { normalizeFineTuneActionResponse, type FineTuneActionResponse } from "./actions";
import type { useFineTuneSurfaceState } from "./state";
import type {
  FineTuneStudioRunViewModel,
  FineTuneStudioSetupViewModel,
} from "./studio-view-model-adapters";
import { buildLoraTrainingDefaults } from "@/lib/finetune/lora-config";

type FineTuneSurfaceState = ReturnType<typeof useFineTuneSurfaceState>;

export function useFineTuneStudioBootstrap(input: {
  surface: FineTuneSurfaceState;
  setup: FineTuneStudioSetupViewModel;
  run: FineTuneStudioRunViewModel;
}) {
  const {
    summary,
    setSummary,
    targetCatalog,
    setTargetCatalog,
    setPending,
    setMessage,
    setMessageTone,
  } = input.surface;
  const { setForm: setRecipeForm, setSelectedId: setSelectedRecipeId } =
    input.setup.recipe;
  const { setWatchDrafts: setDatasetWatchDrafts } = input.setup.dataset;
  const { setForm: setEvaluateForm } = input.run.evaluation;
  const { setForm: setChatForm } = input.run.chat;
  const { setForm: setDistillationForm } = input.run.distillation;
  const { setForm: setExportForm } = input.run.exportBundle;

  const loadSummary = useCallback(async () => {
    setPending(true);
    try {
      const response = await fetch("/api/finetune", {
        cache: "no-store",
      });
      const payload = normalizeFineTuneActionResponse(
        (await response.json()) as FineTuneActionResponse,
      );
      const nextSummary = payload.summary;
      if (!response.ok || !nextSummary) {
        throw new Error(payload.error || "Failed to load fine-tune summary.");
      }
      setSummary(nextSummary);
      setRecipeForm((current) => ({
        ...current,
        ...(() => {
          const nextBaseTargetId =
            current.baseTargetId || nextSummary.localTargets?.[0]?.id || "";
          if (!nextBaseTargetId || current.baseTargetId) {
            return {
              datasetId: current.datasetId || nextSummary.datasets?.[0]?.id || "",
              baseTargetId: nextBaseTargetId,
            };
          }
          const target = nextSummary.localTargets?.find(
            (entry) => entry.id === nextBaseTargetId,
          );
          const defaults = buildLoraTrainingDefaults(
            target?.modelDefault || nextBaseTargetId,
          );
          return {
            datasetId: current.datasetId || nextSummary.datasets?.[0]?.id || "",
            baseTargetId: nextBaseTargetId,
            targetModules: defaults.targetModules,
            scheduler: defaults.scheduler.id,
            warmupRatio: defaults.scheduler.warmupRatio,
            packingPolicy: defaults.packing.id,
            evalEverySteps: defaults.evalEverySteps,
            saveEverySteps: current.saveEverySteps || defaults.saveEverySteps,
            bestCheckpointMetric: defaults.bestCheckpointMetric,
            loadBestCheckpointAtEnd: defaults.loadBestCheckpointAtEnd,
          };
        })(),
      }));
      setSelectedRecipeId(
        (current) => current || nextSummary.recipes?.[0]?.id || "",
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Failed to load fine-tune summary.",
      );
      setMessageTone("error");
    } finally {
      setPending(false);
    }
  }, [
    setMessage,
    setMessageTone,
    setPending,
    setRecipeForm,
    setSelectedRecipeId,
    setSummary,
  ]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const loadTargetCatalog = useCallback(async (strict = false) => {
    try {
      const response = await fetch("/api/agent/targets", { cache: "no-store" });
      const payload = (await response.json()) as {
        targets?: AgentTarget[];
        error?: string;
      };
      if (!response.ok || !Array.isArray(payload.targets)) {
        throw new Error(payload.error || "Failed to refresh target catalog.");
      }
      setTargetCatalog(payload.targets);
      return payload.targets;
    } catch (error) {
      if (strict) throw error;
      return [] as AgentTarget[];
    }
  }, [setTargetCatalog]);

  useEffect(() => {
    void loadTargetCatalog();
  }, [loadTargetCatalog]);

  useEffect(() => {
    if (!targetCatalog.length) return;
    setDistillationForm((current) => ({
      ...current,
      teacherTargetId:
        current.teacherTargetId ||
        targetCatalog.find((target) => target.execution === "remote")?.id ||
        targetCatalog[0]?.id ||
        "",
    }));
  }, [setDistillationForm, targetCatalog]);

  useEffect(() => {
    if (
      !summary?.jobs?.some(
        (job) => job.status === "queued" || job.status === "running",
      )
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadSummary();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [loadSummary, summary?.jobs]);

  useEffect(() => {
    if (!summary?.datasets?.length) return;
    setDatasetWatchDrafts((current) => {
      const next = { ...current };
      summary.datasets.forEach((dataset) => {
        if (!next[dataset.id]) {
          next[dataset.id] = {
            upstreamQuery: dataset.upstreamQuery || dataset.label,
            refreshCadenceHours: dataset.refreshCadenceHours || 24,
          };
        }
      });
      return next;
    });
  }, [setDatasetWatchDrafts, summary?.datasets]);

  useEffect(() => {
    if (!summary) return;
    const firstDatasetId = summary.datasets?.[0]?.id || "";
    const firstReadyAdapter = summary.adapters.find(
      (adapter) => adapter.status === "ready",
    );
    const firstAdapterPath =
      firstReadyAdapter?.bestCheckpoint?.path ||
      firstReadyAdapter?.outputDir ||
      summary.jobs.find((job) => job.status === "completed")?.outputDir ||
      "";
    setEvaluateForm((current) => ({
      ...current,
      datasetId: current.datasetId || firstDatasetId,
      checkpointPath: current.checkpointPath || firstAdapterPath,
    }));
    setChatForm((current) => ({
      ...current,
      adapterId: current.adapterId || firstReadyAdapter?.id || "",
    }));
    setExportForm((current) => ({
      ...current,
      adapterId: current.adapterId || firstReadyAdapter?.id || "",
      outputDir:
        current.outputDir ||
        (firstReadyAdapter?.outputDir
          ? `${firstReadyAdapter.outputDir}/export`
          : ""),
    }));
  }, [setChatForm, setEvaluateForm, setExportForm, summary]);

  return { loadSummary, loadTargetCatalog };
}
