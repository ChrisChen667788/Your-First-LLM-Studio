"use client";

import { useMemo } from "react";
import { LoraRetestPanel } from "./LoraRetestPanel";
import {
  FineTuneEvidenceComposer,
  FineTuneRunModesComposer,
  FineTuneSetupComposer,
} from "@/features/finetune/composers";
import {
  useFineTuneRunModesComposerProps,
  useFineTuneSetupComposerProps,
} from "./studio-composer-adapters";
import type { AgentFineTuneSourceSurface } from "@/lib/agent/types";
import { useFineTuneSurfaceState, type FineTuneLabTab } from "./state";
import { getFineTuneRecipeHelp, getFineTuneStudioCopy } from "./studio-copy";
import {
  formatFineTuneDateTime as formatDateTime,
  formatFineTuneSampleCount as formatSampleCount,
} from "./studio-formatters";
import {
  useFineTuneStudioRunViewModel,
  useFineTuneStudioSetupViewModel,
} from "./studio-view-model-adapters";
import { useFineTuneStudioBootstrap } from "./studio-bootstrap";
import { useFineTuneStudioOverviewViewModel } from "./studio-overview-view-model";
import { useFineTuneStudioSetupSupportViewModel } from "./studio-setup-support-view-model";
import { useFineTuneStudioPreviews } from "./studio-previews";
import { useFineTuneStudioEvidencePanels } from "./studio-evidence-panels";
import { useFineTuneSubmitHandlers } from "./submit-handlers";
import { useFineTuneClipboardActions } from "./clipboard-actions";
import { useFineTuneCommunityPresetActions } from "./community-preset-actions";
import { useFineTuneTrainingArgsSnapshot } from "./training-args-snapshot";
import { useFineTuneTabSubmitActions } from "./tab-submit-actions";
import { COMMUNITY_DATASET_PRESETS } from "./community-preset-catalog";

export type FineTuneStudioPanelProps = {
  locale: string;
  surface?: AgentFineTuneSourceSurface;
};

export function FineTuneStudioPanel({
  locale,
  surface = "fine-tune-studio",
}: FineTuneStudioPanelProps) {
  const isEnglish = locale.startsWith("en");
  const text = useMemo(() => getFineTuneStudioCopy(isEnglish), [isEnglish]);

  const recipeHelp = useMemo(
    () => getFineTuneRecipeHelp(isEnglish),
    [isEnglish],
  );
  const support = useFineTuneStudioSetupSupportViewModel({
    isEnglish,
    text,
    recipeHelp,
    formatDateTime,
    formatSampleCount,
  });
  const surfaceState = useFineTuneSurfaceState();
  const setup = useFineTuneStudioSetupViewModel();
  const run = useFineTuneStudioRunViewModel();
  const {
    summary,
    activeWorkspaceTab,
    setActiveWorkspaceTab,
    activeFineTuneLabTab,
    pending,
    message,
    messageTone,
    actionPending,
  } = surfaceState;
  const { datasetForm, datasetValidation, selectedRecipeId } = setup;
  const { loadSummary, loadTargetCatalog } = useFineTuneStudioBootstrap({
    surface: surfaceState,
    setup,
    run,
  });
  const overview = useFineTuneStudioOverviewViewModel({
    summary,
    activeWorkspaceTab,
    text,
  });
  const {
    workspaceTabs,
    activeWorkspaceSummary,
    activeJobCount,
    completedJobCount,
    failedJobCount,
    readyAdapterCount,
  } = overview;
  const submit = useFineTuneSubmitHandlers({
    ...surfaceState,
    ...setup,
    surface,
    defaultSecondarySuccessMessage: text.actionOpenSuccess,
  });
  const { copyValue } = useFineTuneClipboardActions({
    copiedMessage: text.copied,
    setMessage: surfaceState.setMessage,
    setMessageTone: surfaceState.setMessageTone,
  });
  const snapshots = useFineTuneTrainingArgsSnapshot({
    ...setup,
    ...run,
    setMessage: surfaceState.setMessage,
    setMessageTone: surfaceState.setMessageTone,
    messages: {
      saved: text.argsSaved,
      missing: text.argsMissing,
      loaded: text.argsLoaded,
    },
  });
  const { training, operations, trainingArgGroups } = useFineTuneStudioPreviews(
    {
      surfaceState,
      setup,
      run,
      locale,
      isEnglish,
      text,
      recipeHelp,
    },
  );
  const fineTuneLabTabs = useMemo(
    () =>
      [
        { key: "train" as const, label: text.fineTuneTrainTab },
        { key: "evaluate" as const, label: text.fineTuneEvaluateTab },
        { key: "chat" as const, label: text.fineTuneChatTab },
        { key: "export" as const, label: text.fineTuneExportTab },
      ] satisfies Array<{ key: FineTuneLabTab; label: string }>,
    [
      text.fineTuneChatTab,
      text.fineTuneEvaluateTab,
      text.fineTuneExportTab,
      text.fineTuneTrainTab,
    ],
  );

  const communityActions = useFineTuneCommunityPresetActions({
    ...setup,
    ...support,
    ...surfaceState,
    postAction: submit.postAction,
    messages: text,
  });
  const tabActions = useFineTuneTabSubmitActions({
    ...setup,
    ...run,
    ...submit,
    communityDatasetPresets: COMMUNITY_DATASET_PRESETS,
    distillationOutputPath: training.distillationOutputPath,
    selectedEvaluateAdapterId: operations.selectedEvaluateAdapter?.id,
    buildPresetDatasetSaveMetadata: support.buildPresetDatasetSaveMetadata,
    messages: text,
  });
  const runModesComposerProps = useFineTuneRunModesComposerProps({
    ...run,
    ...training,
    ...operations,
    ...snapshots,
    ...tabActions,
    text,
    activeWorkspaceTab,
    activeFineTuneLabTab,
    fineTuneLabTabs,
    formatSampleCount,
    onFineTuneLabTabChange: surfaceState.setActiveFineTuneLabTab,
    isEnglish,
    targetCatalog: surfaceState.targetCatalog,
    actionPending,
    trainingArgGroups,
    selectedRecipeId,
    copyValue,
    summary,
  });
  const setupComposerProps = useFineTuneSetupComposerProps({
    ...setup,
    ...support,
    ...communityActions,
    ...tabActions,
    text,
    isEnglish,
    activeWorkspaceTab,
    activeFineTuneLabTab,
    actionPending,
    summary,
    communityDatasetPresets: COMMUNITY_DATASET_PRESETS,
    formatSampleCount,
    recipeHelp,
    canSaveDataset: Boolean(
      datasetForm.label.trim() &&
      datasetForm.sourcePath.trim() &&
      datasetValidation?.ok,
    ),
    selectedRecipe:
      summary?.recipes.find((recipe) => recipe.id === selectedRecipeId) || null,
  });
  const evidenceComposerProps = useFineTuneStudioEvidencePanels({
    locale,
    surface,
    surfaceState,
    setup,
    support,
    submit,
    copyValue,
    text,
    isEnglish,
    loadTargetCatalog,
    jobGroups: overview.jobGroups,
    operationHistory: operations.operationHistory,
  });

  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/70 p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">{text.title}</h2>
          <p className="mt-1 break-all text-xs text-slate-400">
            {text.dataDir}:{" "}
            <span className="text-slate-300">{summary?.dataDir || "--"}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:bg-white/10"
        >
          {pending ? text.loading : text.refresh}
        </button>
      </div>

      {surface === "fine-tune-studio" && <LoraRetestPanel jobs={summary?.jobs ?? []} />}

      {message ? (
        <div
          role={messageTone === "error" ? "alert" : "status"}
          className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
            messageTone === "error"
              ? "border-rose-400/30 bg-rose-400/10 text-rose-100"
              : "border-emerald-400/30 bg-emerald-400/10 text-emerald-100"
          }`}
        >
          {message}
        </div>
      ) : null}

      <div className="mt-5 rounded-[26px] border border-white/10 bg-slate-950/45 p-3">
        <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
          <div className="min-w-0">
            <div role="group" aria-label={text.workspaceTabs} className="flex flex-wrap gap-2">
              {workspaceTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={activeWorkspaceTab === tab.key}
                  onClick={() => setActiveWorkspaceTab(tab.key)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    activeWorkspaceTab === tab.key
                      ? "border-cyan-300/40 bg-cyan-400/15 text-cyan-50"
                      : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                  }`}
                >
                  {tab.label}
                  <span className="ml-2 rounded-full bg-black/25 px-2 py-0.5 text-[10px] text-slate-300">
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <p className="text-sm leading-5 text-slate-400">
            {activeWorkspaceSummary}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        {[
          { label: text.activeJobs, value: activeJobCount },
          { label: text.completedJobs, value: completedJobCount },
          { label: text.failedJobs, value: failedJobCount },
          { label: text.readyAdapters, value: readyAdapterCount },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-[22px] border border-white/10 bg-white/[0.035] px-4 py-3"
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
              {item.label}
            </p>
            <p className="mt-2 text-2xl font-semibold text-white">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      <FineTuneRunModesComposer {...runModesComposerProps} />

      <FineTuneSetupComposer {...setupComposerProps} />

      <FineTuneEvidenceComposer {...evidenceComposerProps} />
    </div>
  );
}
