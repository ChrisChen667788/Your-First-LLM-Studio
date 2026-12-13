"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useEvaluationTargets } from "@/features/benchmark/use-evaluation-targets";
import { useLocale } from "@/components/layout/LocaleProvider";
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
  const { locale } = useLocale();
  const { targets, loaded, error: catalogError, refresh } = useEvaluationTargets();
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
  const english = locale.startsWith("en");
  return (
    <>
      {catalogError && <p role="alert" className="px-5 py-2 text-sm text-amber-100">
        {english ? "Could not refresh the model catalog." : "未能刷新模型目录。"}
        <button type="button" onClick={refresh} className="ml-2 underline">{english ? "Retry" : "重试"}</button>
      </p>}
      {pinnedMissing && <p role="alert" className="px-5 py-2 text-sm text-amber-100">
        {english ? "The pinned model is unavailable. Select an installed model to continue." : "固定对比模型已不可用，请重新选择要对比的模型。"}
      </p>}
      {unavailableLanes.length > 0 && <p role="status" className="px-5 py-2 text-sm text-amber-100">
        {english ? "Models removed from this comparison" : "以下模型已离开目录，本次对比已移除"} · {unavailableLanes.join("、")}
      </p>}
      <label className="flex flex-wrap items-center gap-3 border-b border-white/10 px-5 py-3 text-sm text-slate-200">
        {locale.startsWith("en") ? "Pinned comparison model" : "固定对比模型"}
        <select className="max-w-full rounded-xl bg-slate-900 px-3 py-2" value={selectedTargetId} disabled={!loaded || comparePending}
          onChange={(event) => {
            const next = event.target.value;
            setUnavailableLanes([]);
            setCompareTargetIds((current) => [next, ...current.filter((id) => id !== selectedTargetId && id !== next)].slice(0, MAX_COMPARE_LANES));
            setSelectedTargetId(next);
          }}>
          {pinnedMissing && <option value={selectedTargetId} disabled>{selectedTargetId}</option>}
          {agentTargets.map((target) => <option value={target.id} key={target.id}>{target.label} · {target.providerLabel}</option>)}
        </select>
      </label>
      {includesUserEndpoint && <p className="px-5 py-2 text-sm text-amber-100">{locale.startsWith("en")
        ? "A user-managed endpoint is selected. All models will run the same text task with tools off."
        : "已选用户自管端点。本次所有模型均关闭工具，按同一文本任务对比。"}</p>}
      <fieldset disabled={!loaded || pinnedMissing} className="min-w-0">
        <CompareWorkbenchShell {...compareWorkbenchShellProps} />
      </fieldset>
    </>
  );
}
