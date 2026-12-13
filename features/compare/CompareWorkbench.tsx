"use client";

import { useMemo } from "react";
import {
  getCompareWorkbenchCopy,
  MAX_COMPARE_LANES,
} from "@/features/compare/workbench-copy";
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
  onCompareReviewSummaryToneChange: (
    value: AgentCompareReviewSummaryTone,
  ) => void;
  onCompareReviewSummaryDetailChange: (
    value: AgentCompareReviewSummaryDetail,
  ) => void;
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
  const localeKey = locale.startsWith("en") ? "en" : "zh";
  const copy = getCompareWorkbenchCopy(locale);

  const compareTargets = useMemo(
    () => targets.filter((target) => compareTargetIds.includes(target.id)),
    [compareTargetIds, targets],
  );
  const selectedOutputShapeMeta =
    OUTPUT_SHAPE_META[compareOutputShape][localeKey];
  const compareContextValidated = getCompareContextValidatedHelper(
    locale,
    contextWindow,
  );

  const fairnessFingerprint = [
    formatContextWindowLabel(contextWindow),
    formatProviderProfile(locale, providerProfile),
    formatThinkingMode(locale, thinkingMode),
    `${copy.tools} ${enableTools ? copy.on : copy.off}`,
    `${copy.retrieval} ${enableRetrieval ? copy.on : copy.off}`,
    selectedOutputShapeMeta.label,
  ].join(" · ");

  const hasEnoughTargets = compareTargets.length >= 2;

  return (
    <div className="min-h-[620px] bg-[linear-gradient(180deg,rgba(15,23,42,0.18),rgba(2,6,23,0.12))]">
      <div className="space-y-5 px-5 py-5">
        <section className="rounded-[28px] border border-cyan-400/15 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.16),transparent_36%),linear-gradient(135deg,rgba(15,23,42,0.85),rgba(2,6,23,0.92))] p-5 shadow-[0_30px_70px_rgba(2,6,23,0.35)]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <h3 className="ui-balance text-2xl font-semibold text-white">
                {copy.title}
              </h3>
              {copy.subtitle ? (
                <p className="ui-pretty mt-3 max-w-2xl text-sm leading-7 text-slate-300">
                  {copy.subtitle}
                </p>
              ) : null}
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-right">
              <p className="text-[10px] uppercase tracking-[0.24em] text-slate-500">
                {copy.fairnessFingerprint}
              </p>
              <p className="ui-safe-break mt-2 text-sm font-medium text-white">
                {fairnessFingerprint}
              </p>
            </div>
          </div>
          {compareRecoveryNotice ? (
            <div
              className={`mt-4 rounded-2xl border px-4 py-3 text-sm leading-6 ${
                compareRecoveryNotice.tone === "success"
                  ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
                  : compareRecoveryNotice.tone === "warning"
                    ? "border-amber-300/20 bg-amber-300/10 text-amber-100"
                    : "border-cyan-400/20 bg-cyan-400/10 text-cyan-100"
              }`}
            >
              {compareRecoveryNotice.message}
            </div>
          ) : null}
        </section>

        <div className="grid gap-5">
          <div className="space-y-5">
            <CompareRecipeMatrix
              {...props}
              selectedTargetCount={compareTargets.length}
            />

            <CompareComposer
              {...props}
              copy={copy}
              compareContextValidated={compareContextValidated}
              fairnessFingerprint={fairnessFingerprint}
            />

            <CompareReviewDrawer {...props} copy={copy} />
          </div>

          <CompareWorkbenchSidebar
            {...props}
            copy={copy}
            compareTargets={compareTargets}
            maxCompareLanes={MAX_COMPARE_LANES}
            hasEnoughTargets={hasEnoughTargets}
            compareContextValidated={compareContextValidated}
          />
        </div>
      </div>
    </div>
  );
}
