"use client";

import { useCallback, useMemo } from "react";
import type {
  AgentFineTuneDataset,
  AgentFineTuneDatasetQuality,
  AgentFineTuneUpstreamDatasetCandidate,
} from "@/lib/agent/types";
import type { CommunityDatasetPreset, NumericRecipeFieldKey } from "./setup-state";
import {
  buildCommunityPresetDatasetSaveMetadata,
  buildDatasetCandidateImportPlan as buildCommunityDatasetCandidateImportPlan,
  getCommunityPresetBestFor,
  getCommunityPresetDescription,
  getCommunityPresetDifficulty,
  getCommunityPresetLabel,
  getCommunityPresetLicenseRiskLabel,
  getCommunityPresetModelFit,
  getCommunityPresetRecipeNotes,
  getCommunityPresetRecommendedSteps,
  getFineTuneLicenseRiskLabel,
} from "./community-preset-catalog";
import type { getFineTuneRecipeHelp, getFineTuneStudioCopy } from "./studio-copy";
import type { formatFineTuneDateTime, formatFineTuneSampleCount } from "./studio-formatters";

type FineTuneStudioCopy = ReturnType<typeof getFineTuneStudioCopy>;
type FineTuneRecipeHelp = ReturnType<typeof getFineTuneRecipeHelp>;

export function useFineTuneStudioSetupSupportViewModel(input: {
  isEnglish: boolean;
  text: FineTuneStudioCopy;
  recipeHelp: FineTuneRecipeHelp;
  formatDateTime: typeof formatFineTuneDateTime;
  formatSampleCount: typeof formatFineTuneSampleCount;
}) {
  const getPresetLabel = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetLabel(preset, input.isEnglish),
    [input.isEnglish],
  );
  const getPresetDescription = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetDescription(preset, input.isEnglish),
    [input.isEnglish],
  );
  const getPresetBestFor = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetBestFor(preset, input.isEnglish),
    [input.isEnglish],
  );
  const getPresetRecommendedSteps = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetRecommendedSteps(preset, input.isEnglish),
    [input.isEnglish],
  );
  const getPresetDifficulty = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetDifficulty(preset, input.isEnglish),
    [input.isEnglish],
  );
  const getPresetRecipeNotes = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetRecipeNotes(preset, input.isEnglish),
    [input.isEnglish],
  );
  const getPresetLicenseRisk = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetLicenseRiskLabel(preset, input.isEnglish),
    [input.isEnglish],
  );
  const getPresetModelFit = useCallback(
    (preset: CommunityDatasetPreset) =>
      getCommunityPresetModelFit(preset, input.isEnglish),
    [input.isEnglish],
  );
  const formatQualityScore = useCallback((score?: number | null) => {
    return typeof score === "number" && Number.isFinite(score)
      ? Math.round(score) + "/100"
      : "--";
  }, []);
  const getLicenseRiskLabel = useCallback(
    (risk?: AgentFineTuneDatasetQuality["licenseRisk"]) =>
      getFineTuneLicenseRiskLabel(risk, input.isEnglish),
    [input.isEnglish],
  );
  const buildPresetDatasetSaveMetadata = useCallback(
    (preset: CommunityDatasetPreset) =>
      buildCommunityPresetDatasetSaveMetadata(preset, input.isEnglish),
    [input.isEnglish],
  );
  const buildDatasetCandidateImportPlan = useCallback(
    (
      dataset: AgentFineTuneDataset,
      candidate: AgentFineTuneUpstreamDatasetCandidate,
    ) =>
      buildCommunityDatasetCandidateImportPlan({
        dataset,
        candidate,
        isEnglish: input.isEnglish,
        formatDateTime: input.formatDateTime,
        formatSampleCount: input.formatSampleCount,
      }),
    [
      input.formatDateTime,
      input.formatSampleCount,
      input.isEnglish,
    ],
  );

  const numericRecipeFields = useMemo(
    () =>
      [
        {
          key: "sequenceLength",
          label: input.text.sequenceLength,
          helper: input.recipeHelp.sequenceLength,
          step: 1,
        },
        {
          key: "batchSize",
          label: input.text.batchSize,
          helper: input.recipeHelp.batchSize,
          step: 1,
        },
        {
          key: "epochs",
          label: input.text.epochs,
          helper: input.recipeHelp.epochs,
          step: 1,
        },
        {
          key: "learningRate",
          label: input.text.learningRate,
          helper: input.recipeHelp.learningRate,
          step: 0.00001,
        },
        {
          key: "numLayers",
          label: input.text.numLayers,
          helper: input.recipeHelp.numLayers,
          step: 1,
        },
        {
          key: "gradientAccumulationSteps",
          label: input.text.gradientAccumulationSteps,
          helper: input.recipeHelp.gradientAccumulationSteps,
          step: 1,
        },
        {
          key: "loraRank",
          label: input.text.loraRank,
          helper: input.recipeHelp.loraRank,
          step: 1,
        },
        {
          key: "loraAlpha",
          label: input.text.loraAlpha,
          helper: input.recipeHelp.loraAlpha,
          step: 1,
        },
        {
          key: "validationSplitPct",
          label: input.text.validationSplitPct,
          helper: input.recipeHelp.validationSplitPct,
          step: 1,
        },
        {
          key: "warmupRatio",
          label: input.text.warmupRatio,
          helper: input.recipeHelp.warmupRatio,
          step: 0.01,
        },
        {
          key: "evalEverySteps",
          label: input.text.evalEverySteps,
          helper: input.recipeHelp.evalEverySteps,
          step: 1,
        },
        {
          key: "saveEverySteps",
          label: input.text.saveEverySteps,
          helper: input.recipeHelp.saveEverySteps,
          step: 1,
        },
        {
          key: "seed",
          label: input.text.seed,
          helper: input.recipeHelp.seed,
          step: 1,
        },
      ] satisfies Array<{
        key: NumericRecipeFieldKey;
        label: string;
        helper: string;
        step: number;
      }>,
    [input.recipeHelp, input.text],
  );
  const recipeScheduleFields = numericRecipeFields.filter((field) =>
    [
      "sequenceLength",
      "batchSize",
      "epochs",
      "learningRate",
      "gradientAccumulationSteps",
      "warmupRatio",
    ].includes(field.key),
  );
  const recipeAdapterFields = numericRecipeFields.filter((field) =>
    ["numLayers", "loraRank", "loraAlpha"].includes(field.key),
  );
  const recipeEvidenceFields = numericRecipeFields.filter((field) =>
    ["validationSplitPct", "evalEverySteps", "saveEverySteps", "seed"].includes(
      field.key,
    ),
  );

  return {
    buildDatasetCandidateImportPlan,
    buildPresetDatasetSaveMetadata,
    formatQualityScore,
    getLicenseRiskLabel,
    getPresetBestFor,
    getPresetDescription,
    getPresetDifficulty,
    getPresetLabel,
    getPresetLicenseRisk,
    getPresetModelFit,
    getPresetRecommendedSteps,
    getPresetRecipeNotes,
    recipeAdapterFields,
    recipeEvidenceFields,
    recipeScheduleFields,
  };
}
