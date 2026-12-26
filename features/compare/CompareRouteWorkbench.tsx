"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useEvaluationTargets } from "@/features/benchmark/use-evaluation-targets";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import { StudioSelect } from "@/components/layout/StudioSelect";
import { agentTargets as builtinAgentTargets } from "@/lib/agent/catalog";
import {
  getDefaultSystemPromptForLocale,
  getLocalizedStarterPrompts,
} from "@/lib/i18n";
import { useComparePreferencePersistenceModel } from "@/features/compare/preference-persistence-model";
import { CompareWorkbenchShell } from "@/features/compare/CompareWorkbenchShell";
import { useCompareWorkbenchOrchestrationModel } from "@/features/compare/workbench-orchestration-model";
import { useCompareWorkbenchShellProps } from "@/features/compare/workbench-shell-props";
import { useCompareWorkbenchStateModel } from "@/features/compare/workbench-state-model";
import type {
  AgentCompareIntent,
  AgentCompareOutputShape,
  AgentCompareReviewSummaryDetail,
  AgentCompareReviewSummaryTone,
  AgentCompareSourceSurface,
  AgentMessage,
  AgentProviderProfile,
  AgentThinkingMode,
} from "@/lib/agent/types";

const CONTEXT_WINDOW_OPTIONS = [4096, 8192, 16384, 32768];
const PROVIDER_PROFILE_OPTIONS: AgentProviderProfile[] = [
  "speed",
  "balanced",
  "tool-first",
];
const THINKING_MODE_OPTIONS: AgentThinkingMode[] = ["standard", "thinking"];
const MAX_COMPARE_LANES = 4;
const COMPARE_ROUTE_PREFERENCES_STORAGE_KEY = "compare-studio:v1";

type CompareRoutePreferences = {
  selectedTargetId?: string;
  enableTools?: boolean;
  enableRetrieval?: boolean;
  contextWindow?: number;
  providerProfile?: AgentProviderProfile;
  thinkingMode?: AgentThinkingMode;
  compareTargetIds?: string[];
  compareBaseTargetId?: string;
  compareReviewSummaryTone?: AgentCompareReviewSummaryTone;
  compareReviewSummaryDetail?: AgentCompareReviewSummaryDetail;
  compareBenchmarkUseOutputContract?: boolean;
  compareBenchmarkPreviewDiffOnly?: boolean;
  compareIntent?: AgentCompareIntent;
  compareOutputShape?: AgentCompareOutputShape;
};

function getInitialTargetId() {
  return (
    builtinAgentTargets.find((target) => target.execution === "local")?.id ||
    builtinAgentTargets[0]?.id ||
    ""
  );
}

function readCompareRoutePreferences(): CompareRoutePreferences | null {
  try {
    const raw = window.localStorage.getItem(COMPARE_ROUTE_PREFERENCES_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CompareRoutePreferences) : null;
  } catch {
    return null;
  }
}

function isProviderProfile(value: unknown): value is AgentProviderProfile {
  return PROVIDER_PROFILE_OPTIONS.includes(value as AgentProviderProfile);
}

function isThinkingMode(value: unknown): value is AgentThinkingMode {
  return THINKING_MODE_OPTIONS.includes(value as AgentThinkingMode);
}

export function CompareRouteWorkbench({
  sourceSurface = "compare-studio",
}: {
  sourceSurface?: AgentCompareSourceSurface;
}) {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const { targets, loaded, error: catalogError, refresh, refreshing } = useEvaluationTargets();
  const agentTargets = loaded ? targets : builtinAgentTargets;
  const [selectedTargetId, setSelectedTargetId] = useState(getInitialTargetId);
  const activateCompareMode = useCallback((_mode: "compare") => {}, []);
  const [input, setInput] = useState(
    () => getLocalizedStarterPrompts(locale)[0] || "",
  );
  const [systemPrompt, setSystemPrompt] = useState(() =>
    getDefaultSystemPromptForLocale(locale),
  );
  const [requestedTools, setEnableTools] = useState(true);
  const [enableRetrieval, setEnableRetrieval] = useState(false);
  const [contextWindow, setContextWindow] = useState(32768);
  const [providerProfile, setProviderProfile] =
    useState<AgentProviderProfile>("balanced");
  const [thinkingMode, setThinkingMode] =
    useState<AgentThinkingMode>("standard");
  const [copyState, setCopyState] = useState("");
  const preferencesHydratedRef = useRef(false);
  const [unavailableLanes, setUnavailableLanes] = useState<string[]>([]);
  const historyMessages = useMemo<AgentMessage[]>(() => [], []);

  const {
    targetState: compareTargetState,
    promptState: comparePromptState,
    runState: compareRunState,
    recoveryState: compareRecoveryState,
    benchmarkState: compareBenchmarkState,
    recipeState: compareRecipeState,
  } = useCompareWorkbenchStateModel({ locale });

  const {
    compareTargetIds,
    setCompareTargetIds,
  } = compareTargetState;
  const includesUserEndpoint = agentTargets.some((target) => compareTargetIds.includes(target.id) && target.runtimeOwnership === "user-managed");
  const enableTools = requestedTools && !includesUserEndpoint;
  const {
    compareIntent,
    compareOutputShape,
    setCompareIntent,
    setCompareOutputShape,
  } = comparePromptState;
  const {
    comparePending,
    compareError,
    compareResult,
    compareBaseTargetId,
    compareReviewSummaryTone,
    compareReviewSummaryDetail,
    compareRuntimeByTargetId,
    compareProgressByTargetId,
    setCompareBaseTargetId,
    setCompareReviewSummaryTone,
    setCompareReviewSummaryDetail,
  } = compareRunState;
  const {
    compareRecoveryPendingTargetId,
    compareRecoveryConfirmTargetId,
    compareRecoveryCooldownByTargetId,
    compareRecoveryNotice,
  } = compareRecoveryState;
  const {
    compareBenchmarkUseOutputContract,
    compareBenchmarkPreviewDiffOnly,
    benchmarkPending,
    benchmarkError,
    benchmarkResult,
    setCompareBenchmarkUseOutputContract,
    setCompareBenchmarkPreviewDiffOnly,
  } = compareBenchmarkState;
  const {
    recipes,
    recipesPending,
    recipesError,
    activeRecipeId,
    recipeDraftLabel,
    recipeDraftDescription,
    setRecipeDraftLabel,
    setRecipeDraftDescription,
    loadStudioRecipes,
    saveCurrentStudioRecipe,
    deleteStudioRecipe,
    exportStudioRecipesJson,
    importStudioRecipesJson,
  } = compareRecipeState;

  const validTargetIds = useMemo(
    () => agentTargets.map((target) => target.id),
    [agentTargets],
  );
  const {
    buildStoredPreferenceSlice,
    applyStoredPreferenceInput,
  } = useComparePreferencePersistenceModel({
    targetState: compareTargetState,
    promptState: comparePromptState,
    runState: compareRunState,
    benchmarkState: compareBenchmarkState,
    validTargetIds,
    maxCompareLanes: MAX_COMPARE_LANES,
  });

  useEffect(() => {
    const refreshIfVisible = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(refreshIfVisible, 30000);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    void loadStudioRecipes();
  }, [loadStudioRecipes]);

  useEffect(() => {
    if (!loaded) return;
    const removed = compareTargetIds.filter(id => id !== selectedTargetId && !validTargetIds.includes(id));
    if (removed.length) setUnavailableLanes(removed);
  }, [loaded, validTargetIds, compareTargetIds, selectedTargetId]);

  useEffect(() => {
    if (preferencesHydratedRef.current || !loaded || !validTargetIds.length) return;
    const preferences = readCompareRoutePreferences();
    preferencesHydratedRef.current = true;
    if (!preferences) return;

    if (
      typeof preferences.selectedTargetId === "string" && preferences.selectedTargetId.trim()
    ) {
      setSelectedTargetId(preferences.selectedTargetId);
    }

    applyStoredPreferenceInput(preferences);
    if (typeof preferences.enableTools === "boolean") {
      setEnableTools(preferences.enableTools);
    }
    if (typeof preferences.enableRetrieval === "boolean") {
      setEnableRetrieval(preferences.enableRetrieval);
    }
    if (
      typeof preferences.contextWindow === "number" &&
      CONTEXT_WINDOW_OPTIONS.includes(preferences.contextWindow)
    ) {
      setContextWindow(preferences.contextWindow);
    }
    if (isProviderProfile(preferences.providerProfile)) {
      setProviderProfile(preferences.providerProfile);
    }
    if (isThinkingMode(preferences.thinkingMode)) {
      setThinkingMode(preferences.thinkingMode);
    }
  }, [
    applyStoredPreferenceInput,
    validTargetIds,
    loaded,
  ]);

  useEffect(() => {
    if (!preferencesHydratedRef.current) return;
    const preferences = {
      selectedTargetId,
      enableTools: requestedTools,
      enableRetrieval,
      contextWindow,
      providerProfile,
      thinkingMode,
      ...buildStoredPreferenceSlice(),
    };
    window.localStorage.setItem(
      COMPARE_ROUTE_PREFERENCES_STORAGE_KEY,
      JSON.stringify(preferences),
    );
  }, [
    buildStoredPreferenceSlice,
    contextWindow,
    enableRetrieval,
    requestedTools,
    providerProfile,
    selectedTargetId,
    thinkingMode,
  ]);

  useEffect(() => {
    if (!copyState) return;
    const timer = window.setTimeout(() => setCopyState(""), 1200);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  const handleToggleCompareTarget = useCallback(
    (targetId: string) => {
      if (targetId === selectedTargetId) {
        return;
      }
      setCompareTargetIds((current) => {
        const deduped = Array.from(new Set(current));
        if (deduped.includes(targetId)) {
          return deduped.filter((id) => id !== targetId);
        }
        if (deduped.length >= MAX_COMPARE_LANES) {
          return deduped;
        }
        return [...deduped, targetId];
      });
    },
    [selectedTargetId, setCompareTargetIds],
  );

  const handleCopy = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyState(key);
    } catch {
      setCopyState("");
    }
  }, []);

  const handleCreateStudioRecipe = useCallback(
    () =>
      saveCurrentStudioRecipe({
        workbenchMode: "compare",
        compareOutputShape,
        enableTools,
        enableRetrieval,
        targetIds: compareTargetIds,
        input,
        systemPrompt,
        compareIntent,
        contextWindow,
        providerProfile,
        thinkingMode,
      }),
    [
      compareIntent,
      compareOutputShape,
      compareTargetIds,
      contextWindow,
      enableRetrieval,
      enableTools,
      input,
      providerProfile,
      saveCurrentStudioRecipe,
      systemPrompt,
      thinkingMode,
    ],
  );

  const {
    handleRunCompare,
    handleRerunCompareLane,
    handleSendCompareToBenchmark,
    requestRetryCompareLaneRecovery,
    handleExportCompareMarkdown,
    handleExportCompareLaneMarkdown,
    handleCopyCompareMarkdown,
    handleCopyCompareLaneMarkdown,
    handleCopyCompareLaneReviewSummary,
    handlePreviewCompareLaneMarkdown,
    applyStudioRecipe: handleApplyStudioRecipe,
    runStudioRecipeCompare: handleRunStudioRecipeCompare,
    runStudioRecipeBenchmark: handleRunStudioRecipeBenchmark,
  } = useCompareWorkbenchOrchestrationModel({
    locale,
    sourceSurface,
    agentTargets,
    historyMessages,
    maxCompareLanes: MAX_COMPARE_LANES,
    targetState: compareTargetState,
    promptState: comparePromptState,
    runState: compareRunState,
    recoveryState: compareRecoveryState,
    benchmarkState: compareBenchmarkState,
    recipeState: compareRecipeState,
    prompt: {
      input,
      setInput,
      systemPrompt,
      setSystemPrompt,
      contextWindow,
      setContextWindow,
      enableTools,
      setEnableTools,
      enableRetrieval,
      setEnableRetrieval,
      providerProfile,
      setProviderProfile,
      thinkingMode,
      setThinkingMode,
    },
    workbench: {
      selectedTargetId,
      setSelectedTargetId,
      setWorkbenchMode: activateCompareMode,
    },
    copyText: handleCopy,
  });

  const compareWorkbenchShellProps = useCompareWorkbenchShellProps({
    locale,
    target: {
      targets: agentTargets,
      selectedTargetId,
      compareTargetIds,
    },
    prompt: {
      compareIntent,
      compareOutputShape,
      input,
      systemPrompt,
      enableTools,
      enableRetrieval,
      contextWindow,
      providerProfile,
      thinkingMode,
    },
    run: {
      pending: false,
      comparePending,
      compareError,
      compareResult,
      compareBaseTargetId,
      compareReviewSummaryTone,
      compareReviewSummaryDetail,
      compareRuntimeByTargetId,
      compareProgressByTargetId,
    },
    recovery: {
      compareRecoveryPendingTargetId,
      compareRecoveryConfirmTargetId,
      compareRecoveryCooldownByTargetId,
      compareRecoveryNotice,
    },
    benchmark: {
      compareBenchmarkUseOutputContract,
      compareBenchmarkPreviewDiffOnly,
      benchmarkPending,
      benchmarkError,
      benchmarkResult,
    },
    recipe: {
      recipes,
      recipesPending,
      recipesError,
      activeRecipeId,
      recipeDraftLabel,
      recipeDraftDescription,
    },
    options: {
      contextWindowOptions: CONTEXT_WINDOW_OPTIONS,
      providerProfileOptions: PROVIDER_PROFILE_OPTIONS,
      thinkingModeOptions: THINKING_MODE_OPTIONS,
    },
    actions: {
      onToggleCompareTarget: handleToggleCompareTarget,
      onCompareIntentChange: setCompareIntent,
      onCompareOutputShapeChange: setCompareOutputShape,
      onInputChange: setInput,
      onSystemPromptChange: setSystemPrompt,
      onEnableToolsChange: setEnableTools,
      onEnableRetrievalChange: setEnableRetrieval,
      onContextWindowChange: setContextWindow,
      onProviderProfileChange: setProviderProfile,
      onThinkingModeChange: setThinkingMode,
      onRunCompare: handleRunCompare,
      onRerunLane: handleRerunCompareLane,
      onSetBaseLane: setCompareBaseTargetId,
      onCompareReviewSummaryToneChange: setCompareReviewSummaryTone,
      onCompareReviewSummaryDetailChange: setCompareReviewSummaryDetail,
      onSendToBenchmark: handleSendCompareToBenchmark,
      onExportMarkdown: handleExportCompareMarkdown,
      onCompareBenchmarkUseOutputContractChange:
        setCompareBenchmarkUseOutputContract,
      onCompareBenchmarkPreviewDiffOnlyChange:
        setCompareBenchmarkPreviewDiffOnly,
      onRetryLocalRecovery: requestRetryCompareLaneRecovery,
      onExportLaneMarkdown: handleExportCompareLaneMarkdown,
      onCopyMarkdown: handleCopyCompareMarkdown,
      onCopyLaneMarkdown: handleCopyCompareLaneMarkdown,
      onCopyLaneReviewSummary: handleCopyCompareLaneReviewSummary,
      onPreviewLaneMarkdown: handlePreviewCompareLaneMarkdown,
      onRecipeDraftLabelChange: setRecipeDraftLabel,
      onRecipeDraftDescriptionChange: setRecipeDraftDescription,
      onRefreshRecipes: loadStudioRecipes,
      onApplyRecipe: handleApplyStudioRecipe,
      onRunRecipeCompare: handleRunStudioRecipeCompare,
      onRunRecipeBenchmark: handleRunStudioRecipeBenchmark,
      onDeleteRecipe: deleteStudioRecipe,
      onSaveCurrentRecipe: handleCreateStudioRecipe,
      onExportRecipesJson: exportStudioRecipesJson,
      onImportRecipesJson: importStudioRecipesJson,
      onCopy: handleCopy,
    },
    copyState,
  });

  const pinnedMissing = loaded && !validTargetIds.includes(selectedTargetId);
  const t = interfaceText(locale);
  const unavailable = !loaded || pinnedMissing;
  const [checked, setChecked] = useState(false);
  return (
    <>
      {unavailableLanes.length > 0 && <p role="status" className="px-5 py-2 text-sm text-amber-100">
        {ui("本次已跳过不可用的模型", "Models removed from this comparison", "本次已跳過不可用的模型", "사용할 수 없는 모델은 제외했습니다", "利用できないモデルを除外しました")} · {unavailableLanes.join("、")}
      </p>}
      <header className="cc-top">
        <div>
          <h1>{ui("模型对比", "Compare models", "模型對比", "모델 비교", "モデル比較")}</h1>
          <small className="cc-compare-hint">
            {ui(
              `用同一个问题，对比 2–${MAX_COMPARE_LANES} 个模型的回答。`,
              `Compare answers to the same task from 2–${MAX_COMPARE_LANES} models.`,
              `用同一個問題，比較 2–${MAX_COMPARE_LANES} 個模型的回答。`,
              `같은 질문으로 모델 2~${MAX_COMPARE_LANES}개의 답변을 비교하세요.`,
              `同じ質問で 2～${MAX_COMPARE_LANES} 個のモデルの回答を比較します。`,
            )}
          </small>
        </div>
        <label>
          {ui("固定模型", "Pinned comparison model", "固定模型", "고정 모델", "固定モデル")}
          <StudioSelect aria-describedby={pinnedMissing ? "pin-help" : undefined} value={selectedTargetId} disabled={!loaded || comparePending || !validTargetIds.length}
            onChange={(event) => {
              const next = event.target.value;
              setChecked(false);
              setUnavailableLanes([]);
              setCompareTargetIds((current) => [next, ...current.filter((id) => id !== selectedTargetId && id !== next)].slice(0, MAX_COMPARE_LANES));
              setSelectedTargetId(next);
            }}>
            {pinnedMissing && <option value={selectedTargetId} disabled>
              {t("选择固定模型", "Choose a model", "選擇固定模型", "고정 모델 선택", "固定モデルを選択")}
            </option>}
            {agentTargets.map((target) => <option value={target.id} key={target.id}>{target.label} · {target.providerLabel}</option>)}
          </StudioSelect>
        </label>
      </header>
      {(catalogError || pinnedMissing) && (
        <section className="pin-recovery" aria-busy={refreshing}>
          <StudioIcon name="alert" size={18} />
          <div>
            <strong role="alert">
              {catalogError
                ? t("无法刷新模型目录", "Could not refresh the model catalog", "無法重新整理模型目錄", "모델 목록을 새로 고칠 수 없습니다", "モデル一覧を更新できません")
                : t("固定模型不可用", "The pinned model is unavailable", "固定模型無法使用", "고정 모델을 사용할 수 없습니다", "固定モデルを利用できません")}
            </strong>
            <p id="pin-help">
              {pinnedMissing && <bdi>{selectedTargetId}</bdi>}
              {t("请在模型库连接本地服务后重新检测，或从列表选择其他模型。", "Connect a local service in Models and check again, or choose another model from the list.", "請在模型庫連接本機服務後重新偵測，或從清單選擇其他模型。", "모델에서 로컬 서비스에 연결한 후 다시 확인하거나 목록에서 다른 모델을 선택하세요.", "モデル画面でローカルサービスに接続して再確認するか、一覧から別のモデルを選んでください。")}
            </p>
            <span role="status">{checked && !refreshing && !catalogError && pinnedMissing &&
              t("已检查，仍未找到该模型。", "Checked. This model is still unavailable.", "已檢查，仍未找到此模型。","확인했지만 모델을 찾을 수 없습니다.","再確認しましたが、モデルが見つかりません。")}</span>
          </div>
          <div className="pin-actions">
            <a href="/models" target="_blank" rel="noopener">
              {t("打开模型库", "Open Models", "開啟模型庫", "모델 열기", "モデルを開く")}<StudioIcon name="open" size={14}/>
            </a>
            <button type="button" disabled={refreshing} onClick={()=>{ setChecked(true);refresh(); }}>
              <StudioIcon name="refresh" size={15}/>
              {refreshing ? t("检测中…","Checking…","偵測中…","확인 중…","確認中…") : catalogError
                ? t("重试","Retry","重試","다시 시도","再試行")
                : t("重新检测","Check again","重新偵測","다시 확인","再確認")}
            </button>
          </div>
        </section>
      )}
      {includesUserEndpoint && <p className="px-5 py-2 text-sm text-amber-100">{ui("已选择自管服务。所有模型将关闭工具，仅比较文本回答。", "A user-managed endpoint is selected. All models will run the same text task with tools off.", "已選擇自管服務。所有模型將關閉工具，僅比較文本回答。", "직접 관리하는 서비스가 선택되어 모든 모델의 도구를 끄고 텍스트만 비교합니다.", "自己管理のサービスを選択したため、全モデルでツールをオフにしてテキストのみを比較します。")}</p>}
      <fieldset disabled={unavailable} className="min-w-0">
        <CompareWorkbenchShell {...compareWorkbenchShellProps} />
      </fieldset>
    </>
  );
}
