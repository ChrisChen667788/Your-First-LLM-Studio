"use client";

import { normalizeLocale } from "@/lib/i18n";
import { useId, useMemo, useRef, useState } from "react";
import { getCompareWorkbenchCopy, MAX_COMPARE_LANES } from "@/features/compare/workbench-copy";
import { OUTPUT_SHAPE_META } from "@/features/compare/workbench-options";
import {
  CompareRecipeMatrix,
  CompareReviewDrawer,
  formatContextWindowLabel,
  formatProviderProfile,
  formatThinkingMode,
} from "@/features/compare/components";
import { CompareWorkbenchSidebar } from "@/features/compare/CompareWorkbenchSidebar";
import { CompareComposer } from "./components/CompareComposer";
import { getCompareContextValidatedHelper } from "@/lib/agent/context-recommendation";
import type {
  AgentBenchmarkResponse,
  AgentCompareIntent,
  AgentCompareLaneProgress,
  AgentCompareOutputShape,
  AgentCompareReviewSummaryDetail,
  AgentCompareReviewSummaryTone,
  AgentCompareResponse,
  AgentProviderProfile,
  AgentRuntimeStatus,
  AgentStudioRecipe,
  AgentTarget,
  AgentThinkingMode,
} from "@/lib/agent/types";

export type CompareWorkbenchProps = {
  locale: string;
  targets: AgentTarget[];
  selectedTargetId: string;
  compareTargetIds: string[];
  compareIntent: AgentCompareIntent;
  compareOutputShape: AgentCompareOutputShape;
  input: string;
  systemPrompt: string;
  enableTools: boolean;
  enableRetrieval: boolean;
  contextWindow: number;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  pending: boolean;
  comparePending: boolean;
  compareError: string;
  compareResult: AgentCompareResponse | null;
  compareBaseTargetId: string;
  compareReviewSummaryTone: AgentCompareReviewSummaryTone;
  compareReviewSummaryDetail: AgentCompareReviewSummaryDetail;
  compareRuntimeByTargetId: Record<string, AgentRuntimeStatus>;
  compareProgressByTargetId: Record<string, AgentCompareLaneProgress>;
  compareBenchmarkUseOutputContract: boolean;
  compareBenchmarkPreviewDiffOnly: boolean;
  compareRecoveryPendingTargetId: string;
  compareRecoveryConfirmTargetId: string;
  compareRecoveryCooldownByTargetId: Record<string, number>;
  compareRecoveryNotice: {
    tone: "info" | "success" | "warning";
    message: string;
  } | null;
  benchmarkPending: boolean;
  benchmarkError: string;
  benchmarkResult: AgentBenchmarkResponse | null;
  recipes: AgentStudioRecipe[];
  recipesPending: boolean;
  recipesExecutionPending: boolean;
  recipesError: string;
  activeRecipeId: string;
  recipeDraftLabel: string;
  recipeDraftDescription: string;
  contextWindowOptions: number[];
  providerProfileOptions: AgentProviderProfile[];
  thinkingModeOptions: AgentThinkingMode[];
  onToggleCompareTarget: (targetId: string) => void;
  onCompareIntentChange: (value: AgentCompareIntent) => void;
  onCompareOutputShapeChange: (value: AgentCompareOutputShape) => void;
  onInputChange: (value: string) => void;
  onSystemPromptChange: (value: string) => void;
  onEnableToolsChange: (value: boolean) => void;
  onEnableRetrievalChange: (value: boolean) => void;
  onContextWindowChange: (value: number) => void;
  onProviderProfileChange: (value: AgentProviderProfile) => void;
  onThinkingModeChange: (value: AgentThinkingMode) => void;
  onRunCompare: () => void;
  onRerunLane: (targetId: string) => void;
  onSetBaseLane: (targetId: string) => void;
  onCompareReviewSummaryToneChange: (value: AgentCompareReviewSummaryTone) => void;
  onCompareReviewSummaryDetailChange: (value: AgentCompareReviewSummaryDetail) => void;
  onSendToBenchmark: () => void;
  onExportMarkdown: () => void;
  onCompareBenchmarkUseOutputContractChange: (value: boolean) => void;
  onCompareBenchmarkPreviewDiffOnlyChange: (value: boolean) => void;
  onRetryLocalRecovery: (targetId: string) => void;
  onExportLaneMarkdown: (targetId: string) => void;
  onCopyMarkdown: () => void;
  onCopyLaneMarkdown: (targetId: string) => void;
  onCopyLaneReviewSummary: (targetId: string) => void;
  onPreviewLaneMarkdown: (targetId: string) => void;
  onRecipeDraftLabelChange: (value: string) => void;
  onRecipeDraftDescriptionChange: (value: string) => void;
  onRefreshRecipes: () => void;
  onApplyRecipe: (recipeId: string) => void;
  onRunRecipeCompare: (recipeId: string) => void;
  onRunRecipeBenchmark: (recipeId: string) => void;
  onDeleteRecipe: (recipeId: string) => void;
  onSaveCurrentRecipe: () => void;
  onExportRecipesJson: () => void;
  onImportRecipesJson: (file: File) => void;
  onCopy: (text: string, key: string) => void;
  copyState: string;
};

export function CompareWorkbench(props: CompareWorkbenchProps) {
  const {
    locale,
    targets,
    compareTargetIds,
    contextWindow,
    providerProfile,
    thinkingMode,
    compareOutputShape,
    enableRetrieval,
    enableTools,
    compareRecoveryNotice,
  } = props;
  const language = normalizeLocale(locale);
  const localeKey = language === "zh-CN" ? "zh" : language;
  const copy = getCompareWorkbenchCopy(locale);

  const compareTargets = useMemo(
    () => targets.filter((target) => compareTargetIds.includes(target.id)),
    [compareTargetIds, targets],
  );
  const selectedOutputShapeMeta = OUTPUT_SHAPE_META[compareOutputShape][localeKey];
  const compareContextValidated = getCompareContextValidatedHelper(locale, contextWindow);

  const fairnessFingerprint = [
    formatContextWindowLabel(contextWindow),
    formatProviderProfile(locale, providerProfile),
    formatThinkingMode(locale, thinkingMode),
    `${copy.tools} ${enableTools ? copy.on : copy.off}`,
    `${copy.retrieval} ${enableRetrieval ? copy.on : copy.off}`,
    selectedOutputShapeMeta.label,
  ].join(" · ");

  const hasEnoughTargets = compareTargets.length >= 2;

  const setupId = useId();
  const workspace = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const reviewing = !editing && Boolean(props.compareResult || props.comparePending);
  function reveal(section: "setup" | "run" | "results") {
    setEditing(section === "setup");
    requestAnimationFrame(() => {
      const next = workspace.current?.querySelector<HTMLElement>(
        section === "setup" ? ".cc-task textarea" : ".cc-" + section,
      );
      if (!next) return;
      next.focus({ preventScroll: true });
      const anchor = section === "setup" ? next.closest(".cc-task") : next;
      anchor?.scrollIntoView({ block: section === "setup" ? "nearest" : "start" });
    });
  }

  return (
    <div ref={workspace} className="cc-compare" data-review={reviewing}>
      {compareRecoveryNotice && (
        <p role="status" className="cc-notice" data-tone={compareRecoveryNotice.tone}>
          {compareRecoveryNotice.message}
        </p>
      )}
      <div id={setupId} hidden={reviewing} className="cc-setup">
        <CompareComposer
          {...props}
          copy={copy}
          compareContextValidated={compareContextValidated}
          fairnessFingerprint={fairnessFingerprint}
        />
      </div>
      <CompareWorkbenchSidebar
        {...props}
        copy={copy}
        compareTargets={compareTargets}
        maxCompareLanes={MAX_COMPARE_LANES}
        hasEnoughTargets={hasEnoughTargets}
        compareContextValidated={compareContextValidated}
        setupId={setupId}
        reviewing={reviewing}
        onEditSetup={() => reveal("setup")}
        onShowAnswers={() => reveal("results")}
        onRunCompare={() => {
          props.onRunCompare();
          reveal("run");
        }}
      />
      {props.compareResult && <CompareReviewDrawer {...props} copy={copy} />}
      <CompareRecipeMatrix {...props} selectedTargetCount={compareTargets.length} />
    </div>
  );
}
