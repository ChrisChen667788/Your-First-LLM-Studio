"use client";

import { useMemo } from "react";
import {
  buildFineTuneRunPreviewViewModel,
  buildFineTuneTrainingPreviewViewModel,
} from "./studio-derived-previews";
import { buildFineTuneTrainingArgGroups } from "./training-args-view-model";
import type {
  getFineTuneStudioCopy,
  getFineTuneRecipeHelp,
} from "./studio-copy";
import type { useFineTuneSurfaceState } from "./state";
import type {
  FineTuneStudioRunViewModel,
  FineTuneStudioSetupViewModel,
} from "./studio-view-model-adapters";

export function useFineTuneStudioPreviews({
  surfaceState,
  setup,
  run,
  locale,
  isEnglish,
  text,
  recipeHelp,
}: {
  surfaceState: Pick<
    ReturnType<typeof useFineTuneSurfaceState>,
    "summary" | "targetCatalog"
  >;
  setup: Pick<FineTuneStudioSetupViewModel, "datasetForm" | "recipeForm">;
  run: FineTuneStudioRunViewModel;
  locale: string;
  isEnglish: boolean;
  text: ReturnType<typeof getFineTuneStudioCopy>;
  recipeHelp: ReturnType<typeof getFineTuneRecipeHelp>;
}) {
  const { summary, targetCatalog } = surfaceState;
  const { datasetForm, recipeForm } = setup;
  const { distillationForm, trainStage, evaluateForm, chatForm, exportForm } =
    run;
  const training = useMemo(
    () =>
      buildFineTuneTrainingPreviewViewModel({
        summary,
        targetCatalog,
        recipeForm,
        datasetForm,
        distillationForm,
        trainStage,
      }),
    [
      datasetForm,
      distillationForm,
      recipeForm,
      summary,
      targetCatalog,
      trainStage,
    ],
  );
  const trainingArgGroups = useMemo(
    () =>
      buildFineTuneTrainingArgGroups({
        ...training,
        datasetForm,
        locale,
        isEnglish,
        recipeForm,
        recipeHelp,
        text,
        trainStage,
      }),
    [
      training,
      datasetForm,
      locale,
      isEnglish,
      recipeForm,
      recipeHelp,
      text,
      trainStage,
    ],
  );
  const operations = useMemo(
    () =>
      buildFineTuneRunPreviewViewModel({
        summary,
        evaluateForm,
        chatForm,
        exportForm,
        locale,
        labels: text,
      }),
    [summary, evaluateForm, chatForm, exportForm, locale, text],
  );

  return { training, operations, trainingArgGroups };
}
