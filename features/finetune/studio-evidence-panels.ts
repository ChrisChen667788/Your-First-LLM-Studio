"use client";

import { useCallback, useMemo } from "react";
import type {
  AgentFineTuneJob,
  AgentFineTuneSourceSurface,
} from "@/lib/agent/types";
import type { useFineTuneSurfaceState } from "./state";
import type { useFineTuneSubmitHandlers } from "./submit-handlers";
import type { getFineTuneStudioCopy } from "./studio-copy";
import type { useFineTuneStudioSetupSupportViewModel } from "./studio-setup-support-view-model";
import type { useFineTuneStudioOverviewViewModel } from "./studio-overview-view-model";
import type { useFineTuneClipboardActions } from "./clipboard-actions";
import type { useFineTuneStudioBootstrap } from "./studio-bootstrap";
import type { buildFineTuneRunPreviewViewModel } from "./studio-derived-previews";
import {
  useFineTuneStudioEvidenceViewModel,
  type FineTuneStudioSetupViewModel,
} from "./studio-view-model-adapters";
import { useFineTuneReportActions } from "./report-actions";
import {
  useFineTuneAssetJobActions,
  useFineTuneRunJobActions,
} from "./job-actions";
import { useFineTuneAdapterOrchestrationActions } from "./adapter-orchestration-actions";
import { useFineTuneEvidenceComposerProps } from "./studio-composer-adapters";
import {
  formatFineTuneDateTime as formatDateTime,
  formatFineTuneNumber as formatNumber,
  formatFineTuneSampleCount as formatSampleCount,
  formatFineTuneSignedDurationMs as formatSignedDurationMs,
  formatFineTuneSignedInteger as formatSignedInteger,
  formatFineTuneSignedNumber as formatSignedNumber,
  getFineTuneJobProgressPercent as getJobProgressPercent,
  getFineTuneJobStatusMeta as getJobStatusMeta,
  getFineTuneRunDeltaConclusionLabel as getRunDeltaConclusionLabel,
} from "@/features/finetune/studio-formatters";

export function useFineTuneStudioEvidencePanels({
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
  jobGroups,
  operationHistory,
}: {
  locale: string;
  surface: AgentFineTuneSourceSurface;
  surfaceState: ReturnType<typeof useFineTuneSurfaceState>;
  setup: Pick<
    FineTuneStudioSetupViewModel,
    "getDatasetWatchDraft" | "setDatasetWatchDrafts"
  >;
  support: Pick<
    ReturnType<typeof useFineTuneStudioSetupSupportViewModel>,
    "buildDatasetCandidateImportPlan" | "formatQualityScore"
  >;
  submit: ReturnType<typeof useFineTuneSubmitHandlers>;
  copyValue: ReturnType<typeof useFineTuneClipboardActions>["copyValue"];
  text: ReturnType<typeof getFineTuneStudioCopy>;
  isEnglish: boolean;
  loadTargetCatalog: ReturnType<
    typeof useFineTuneStudioBootstrap
  >["loadTargetCatalog"];
  jobGroups: ReturnType<typeof useFineTuneStudioOverviewViewModel>["jobGroups"];
  operationHistory: ReturnType<
    typeof buildFineTuneRunPreviewViewModel
  >["operationHistory"];
}) {
  const {
    summary,
    activeWorkspaceTab,
    actionPending,
    pending,
    collapsedJobGroups,
    setCollapsedJobGroups,
  } = surfaceState;
  const { getDatasetWatchDraft, setDatasetWatchDrafts } = setup;
  const { buildDatasetCandidateImportPlan, formatQualityScore } = support;
  const { postAction, runSecondaryAction } = submit;
  const evidence = useFineTuneStudioEvidenceViewModel();
  const { exportJobReport } = useFineTuneReportActions({
    postAction,
    cacheJobReport: evidence.cacheJobReport,
    copyValue,
    reportExportSuccessMessage: text.reportExportSuccess,
    reportCopySuccessMessage: text.reportCopySuccess,
  });
  const adapterActions = useFineTuneAdapterOrchestrationActions({
    ...surfaceState,
    locale,
    surface,
    loadTargetCatalog,
    messages: text,
  });
  const recipeById = useMemo(
    () =>
      new Map((summary?.recipes || []).map((recipe) => [recipe.id, recipe])),
    [summary?.recipes],
  );
  const targetById = useMemo(
    () =>
      new Map(
        (summary?.localTargets || []).map((target) => [target.id, target]),
      ),
    [summary?.localTargets],
  );
  const adapterByJobId = useMemo(
    () =>
      new Map(
        (summary?.adapters || []).map((adapter) => [adapter.jobId, adapter]),
      ),
    [summary?.adapters],
  );
  const getJobSourceUrl = useCallback(
    (job: AgentFineTuneJob) => {
      const recipe = recipeById.get(job.recipeId);
      return recipe?.baseTargetId
        ? targetById.get(recipe.baseTargetId)?.sourceUrl
        : undefined;
    },
    [recipeById, targetById],
  );

  const assetJobActions = useFineTuneAssetJobActions({
    postAction,
    runSecondaryAction,
    copyValue,
    buildDatasetCandidateImportPlan,
    messages: {
      datasetWatchSave: text.datasetWatchSave,
      datasetWatchCheck: text.datasetWatchCheck,
      importPlanCopied: text.importPlanCopied,
      bestCheckpointBackfill: text.backfillBestCheckpointsSuccess,
      lifecycleExportPlan: text.lifecycleExportPlanSuccess,
      lifecycleRollbackProof: text.lifecycleRollbackProofSuccess,
    },
  });
  const runJobActions = useFineTuneRunJobActions({
    postAction,
    runSecondaryAction,
    exportJobReport,
    messages: text,
  });

  return useFineTuneEvidenceComposerProps({
    ...evidence,
    ...adapterActions,
    activeWorkspaceTab,
    summary,
    text,
    actionPending,
    operationHistory,
    getDatasetWatchDraft,
    setDatasetWatchDrafts,
    assetActions: assetJobActions,
    copyValue,
    formatDateTime,
    formatQualityScore,
    formatSampleCount,
    recordLifecycleExportPlan: assetJobActions.recordLifecycleExportPlan,
    runLifecycleRollbackProof: assetJobActions.runLifecycleRollbackProof,
    jobGroups,
    collapsedJobGroups,
    adapterByJobId,
    isEnglish,
    pending,
    formatNumber,
    formatSignedNumber,
    formatSignedDurationMs,
    formatSignedInteger,
    getJobProgressPercent,
    getJobStatusMeta,
    getJobSourceUrl,
    getRunDeltaConclusionLabel,
    setCollapsedJobGroups,
    jobActions: runJobActions,
  });
}
