"use client";
import { trainingNotice } from "./training-status";
import { StudioIcon } from "@/components/layout/StudioIcon";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LoraRetestPanel } from "./LoraRetestPanel";
import {
  FineTuneEvidenceComposer,
  FineTuneRunModesComposer,
  FineTuneSetupComposer,
} from "@/features/finetune/composers";
import { useFineTuneRunModesComposerProps, useFineTuneSetupComposerProps } from "./studio-composer-adapters";
import type { AgentFineTuneSourceSurface } from "@/lib/agent/types";
import { useFineTuneSurfaceState, type FineTuneLabTab } from "./state";
import { trainingCopy, trainingText } from "./localized-copy";
import {
  formatFineTuneDateTime,
  formatFineTuneSampleCount as formatSampleCount,
} from "./studio-formatters";
import { useFineTuneStudioRunViewModel, useFineTuneStudioSetupViewModel } from "./studio-view-model-adapters";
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

export function FineTuneStudioPanel({ locale, surface = "fine-tune-studio" }: FineTuneStudioPanelProps) {
  const formatDateTime = useCallback((value?: string) => formatFineTuneDateTime(value, locale), [locale]);
  const t = trainingText(locale);
  const isEnglish = locale.startsWith("en");
  const { text, help: recipeHelp } = useMemo(() => trainingCopy(locale), [locale]);
  const support = useFineTuneStudioSetupSupportViewModel({
    locale,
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
  const { workspaceTabs, activeJobCount, completedJobCount, failedJobCount, readyAdapterCount } = overview;
  const submit = useFineTuneSubmitHandlers({
    ...surfaceState,
    ...setup,
    surface,
    defaultSecondarySuccessMessage: text.actionOpenSuccess,
  });
  const { copyValue } = useFineTuneClipboardActions({
    copiedMessage: text.copied,
    copyFailedMessage: t("无法复制，请检查剪贴板权限。", "Can’t copy. Check clipboard access.", "無法複製，請檢查剪貼簿權限。", "복사할 수 없습니다. 클립보드 권한을 확인하세요.", "コピーできません。クリップボードの権限を確認してください。"),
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
  const { training, operations, trainingArgGroups } = useFineTuneStudioPreviews({
    surfaceState,
    setup,
    run,
    locale,
    isEnglish,
    text,
    recipeHelp,
  });
  const fineTuneLabTabs = useMemo(
    () =>
      [
        { key: "train" as const, label: text.fineTuneTrainTab },
        { key: "evaluate" as const, label: text.fineTuneEvaluateTab },
        { key: "chat" as const, label: text.fineTuneChatTab },
        { key: "export" as const, label: text.fineTuneExportTab },
      ] satisfies Array<{ key: FineTuneLabTab; label: string }>,
    [text.fineTuneChatTab, text.fineTuneEvaluateTab, text.fineTuneExportTab, text.fineTuneTrainTab],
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
    canSaveDataset: Boolean(datasetForm.label.trim() && datasetForm.sourcePath.trim() && datasetValidation?.ok),
    selectedRecipe: summary?.recipes.find((recipe) => recipe.id === selectedRecipeId) || null,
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

  const [setupStep, setSetupStep] = useState<"dataset" | "recipe" | "stage">("dataset");
  const [retest, setRetest] = useState(false);
  const [editingStep, setEditingStep] = useState(false);
  const [draftBlocked, setDraftBlocked] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const standalone = surface === "fine-tune-studio";

  useEffect(() => {
    if (!standalone) return;
    function syncHash() {
      setRetest(window.location.hash === "#lora-retest");
    }
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [standalone]);

  // Background refreshes also set pending. Only a form submission should lock the editor.
  async function submitStep<T>(action: () => Promise<T>) {
    setEditingStep(true);
    try {
      const result = await action();
      if (!result) focusStep();
      return result;
    } finally {
      setEditingStep(false);
    }
  }

  function showWorkspace(tab: typeof activeWorkspaceTab) {
    if (retest) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setRetest(false);
    }
    setActiveWorkspaceTab(tab);
  }

  function focusStep() {
    requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      panel.focus({ preventScroll: true });
      if (panel.getBoundingClientRect().top < 60) panel.scrollIntoView({ block: "start" });
    });
  }

  return (
    <div className="tune-studio" ref={panelRef} tabIndex={-1} aria-label={text.title}>
      <div className="mw-toolbar">
        <div role="group" aria-label={text.workspaceTabs} className="mw-tabs">
          {workspaceTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={!retest && activeWorkspaceTab === tab.key}
              onClick={() => showWorkspace(tab.key)}
            >
              <StudioIcon name={tab.key === "setup" ? "tune" : tab.key === "runs" ? "activity" : "library"} size={16} />
              {tab.key === "setup" ? (t("微调工作区", "Workspace", "微調工作區", "미세 조정 작업 공간", "微調整ワークスペース")) : tab.label}
              {tab.key === "runs" && summary ? <span>{tab.count}</span> : null}
            </button>
          ))}
          {standalone && (
            <button
              type="button"
              aria-pressed={retest}
              onClick={() => {
                window.history.replaceState(window.history.state, "", "#lora-retest");
                setRetest(true);
              }}
            >
              <StudioIcon name="refresh" size={16} />
              {t("复测 LoRA", "Retest LoRA", "複測 LoRA", "LoRA 재테스트", "LoRA 再テスト")}
            </button>
          )}
        </div>
        <button
          type="button"
          disabled={pending}
          className="mw-action mw-refresh"
          aria-label={text.refresh}
          aria-busy={pending}
          onClick={() => {
            surfaceState.setMessage("");
            void loadSummary();
          }}
        >
          <StudioIcon name="refresh" size={16}/>
          <span>{pending ? text.loading : text.refresh}</span>
        </button>
      </div>

      {message ? (
        <div role={messageTone === "error" ? "alert" : "status"} className="mw-feedback">
          <span>{messageTone === "error" ? trainingNotice(t, message) : message}</span>
          <button type="button" className="mw-action" onClick={() => surfaceState.setMessage("")}>
            {t("关闭", "Dismiss", "關閉", "닫기", "閉じる")}
          </button>
        </div>
      ) : null}

      {!summary && !retest ? (
        <div className="mw-empty" role="status">
          {pending
            ? text.loading
            : t("未能读取训练数据，请刷新重试。", "Training data unavailable. Refresh to retry.", "未能讀取訓練資料，請重新整理重試。", "학습 데이터를 불러오지 못했습니다. 새로 고친 후 다시 시도하세요.", "学習データを読み込めません。更新して再試行してください。")}
        </div>
      ) : null}

      {standalone && (
        <div hidden={!retest}>
          <LoraRetestPanel jobs={summary?.jobs ?? []} />
        </div>
      )}

      <div hidden={!summary || retest}>
        {activeWorkspaceTab !== "setup" && (
          <dl className="mw-metrics">
            {([
              { icon:"device", label: text.activeJobs, value: activeJobCount },
              { icon:"check", label: text.completedJobs, value: completedJobCount },
              { icon:"alert", label: text.failedJobs, value: failedJobCount },
              { icon:"models", label: text.readyAdapters, value: readyAdapterCount },
            ] as const).map((item) => (
              <div key={item.label}>
                <dt><StudioIcon name={item.icon} size={16}/>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <FineTuneRunModesComposer
          {...runModesComposerProps}
          draftBlocked={draftBlocked}
          step={setupStep}
          onStepChange={setSetupStep}
          counts={[summary?.datasets.length ?? 0, summary?.recipes.length ?? 0]}
        >
          <FineTuneSetupComposer
            {...setupComposerProps}
            step={setupStep}
            pending={editingStep}
            onStepChange={setSetupStep}
            datasetSetupProps={{
              ...setupComposerProps.datasetSetupProps,
              setDatasetForm: (update) => {
                setup.setDatasetForm(update);
                if (datasetValidation) surfaceState.setMessage("");
                setup.setDatasetValidation(null);
                setup.setDatasetValidationQuality(null);
                setup.setDatasetValidationQualityWarnings([]);
              },
              validateDataset: async () => {
                // A retry can fail even for the same path if the file has moved or changed.
                setup.setDatasetValidation(null);
                const result = await submitStep(tabActions.validateDataset);
                if (result && !result.validation?.ok) {
                  surfaceState.setMessageTone("error");
                  surfaceState.setMessage(
                    result.validation?.errors[0] ||
                      (t("校验未通过，请核对文件和格式后重试。", "Check the file and format, then retry.", "驗證未通過，請核對檔案和格式後重試。", "파일과 형식을 확인한 후 다시 시도하세요.", "ファイルと形式を確認してから再試行してください。")),
                  );
                }
                return result;
              },
              saveDataset: async () => {
                const result = await submitStep(tabActions.saveDataset);
                if (result?.summary) {
                  setSetupStep("recipe");
                  focusStep();
                }
                return result;
              },
            }}
            recipeSetupProps={{
              ...setupComposerProps.recipeSetupProps,
              onDraftBlocked: setDraftBlocked,
              saveRecipe: async () => {
                const result = await submitStep(tabActions.saveRecipe);
                if (result?.summary) {
                  setSetupStep("stage");
                  focusStep();
                }
                return result;
              },
            }}
            trainSetupProps={{
              ...setupComposerProps.trainSetupProps,
              stageRecipeJob: async (recipeId) => {
                const result = await submitStep(() => tabActions.stageRecipeJob(recipeId));
                if (result?.summary) {
                  surfaceState.setCollapsedJobGroups((groups) => ({ ...groups, staged: false }));
                  setActiveWorkspaceTab("runs");
                  focusStep();
                }
                return result;
              },
            }}
          />
        </FineTuneRunModesComposer>

        {activeWorkspaceTab === "runs" && !summary?.jobs.length ? (
          <div className="mw-empty">
            <strong>{t("还没有训练任务", "No training jobs yet", "還沒有訓練任務", "학습 작업이 없습니다", "学習ジョブがありません")}</strong>
            <p>
              {t("先暂存一份训练配方，再回到这里启动训练、查看进度和日志。", "Stage a saved recipe to review and start a run here.", "先暫存一份訓練配方，再回到這裡啟動訓練、檢視進度和記錄。", "학습 설정을 준비하고 여기에서 학습을 시작해 진행률과 로그를 확인하세요.", "先にレシピを準備してください。ここから学習を開始し、進捗とログを確認できます。")}
            </p>
            <button
              type="button"
              className="mw-primary"
              onClick={() => {
                surfaceState.setActiveFineTuneLabTab("train");
                setSetupStep(
                  summary?.recipes.length ? "stage" : summary?.datasets.length ? "recipe" : "dataset",
                );
                showWorkspace("setup");
              }}
            >
              {t("配置训练任务", "Set up a job", "設定訓練任務", "작업 설정", "ジョブを設定")}
            </button>
          </div>
        ) : (
          <FineTuneEvidenceComposer {...evidenceComposerProps} />
        )}
      </div>

      {summary?.dataDir && (
        <details className="mw-directory">
          <summary>{text.dataDir}</summary>
          <code>{summary.dataDir}</code>
        </details>
      )}
    </div>
  );
}
