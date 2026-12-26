"use client";

import { useTrainingText } from "@/features/finetune/use-training-text";
import type { TrainingStep } from "./FineTuneRunModesComposer";
import type { ComponentProps } from "react";
import type { FineTuneLabTab, FineTuneWorkspaceTab } from "@/features/finetune/state";
import {
  FineTuneDatasetSetupSection,
  FineTuneRecipeSetupSection,
  FineTuneTrainSetupSection,
} from "@/components/finetune/panels";

type FineTuneSetupComposerProps = {
  step?: TrainingStep;
  onStepChange?: (step: TrainingStep) => void;
  pending?: boolean;
  activeWorkspaceTab: FineTuneWorkspaceTab;
  activeFineTuneLabTab: FineTuneLabTab;
  datasetSetupProps: ComponentProps<typeof FineTuneDatasetSetupSection>;
  recipeSetupProps: ComponentProps<typeof FineTuneRecipeSetupSection>;
  trainSetupProps: ComponentProps<typeof FineTuneTrainSetupSection>;
};

export function FineTuneSetupComposer({
  step = "dataset",
  onStepChange,
  pending,
  activeWorkspaceTab,
  activeFineTuneLabTab,
  datasetSetupProps,
  recipeSetupProps,
  trainSetupProps,
}: FineTuneSetupComposerProps) {
  const t = useTrainingText();
  const english = datasetSetupProps.isEnglish;
  const summary = recipeSetupProps.summary;
  const noDatasets = !summary?.datasets.length;
  const noRecipes = !summary?.recipes.length;

  return (
    <div hidden={activeWorkspaceTab !== "setup" || activeFineTuneLabTab !== "train"}>
      <fieldset disabled={pending} className="tune-setup" aria-busy={pending}>
        <div hidden={step !== "dataset"}>
          <FineTuneDatasetSetupSection
            {...datasetSetupProps}
            onUseSaved={noDatasets ? undefined : () => onStepChange?.("recipe")}
          />
        </div>
        <div hidden={step !== "recipe"}>
          {noDatasets && (
            <div className="mw-feedback">
              <span>
                {t("保存配方前，请先添加一份训练数据。", "Save a dataset before saving your recipe.", "儲存配方前，請先新增一份訓練資料。", "설정을 저장하기 전에 데이터를 추가하세요.", "レシピを保存する前にデータセットを追加してください。")}
              </span>
              <button className="mw-action" type="button" onClick={() => onStepChange?.("dataset")}>
                {t("添加数据集", "Add dataset", "新增資料集", "데이터 추가", "データを追加")}
              </button>
            </div>
          )}
          <FineTuneRecipeSetupSection {...recipeSetupProps} english={english} />
        </div>
        <div hidden={step !== "stage"}>
          {noRecipes ? (
            <div className="mw-empty">
              <strong>{t("还没有可暂存的配方", "No saved recipes yet", "還沒有可暫存的配方", "저장한 학습 설정이 없습니다", "保存済みのレシピがありません")}</strong>
              <p>
                {t("选择数据集并保存训练配方后，就可以在这里暂存任务。", "Choose a dataset, then save your training settings.", "選擇資料集並儲存訓練配方後，就可以在這裡暫存任務。", "데이터를 선택하고 학습 설정을 저장하면 여기에서 작업을 준비할 수 있습니다.", "データを選びレシピを保存すると、ここでジョブを準備できます。")}
              </p>
              <button
                type="button"
                className="mw-primary"
                onClick={() => onStepChange?.(noDatasets ? "dataset" : "recipe")}
              >
                {noDatasets ? (t("添加数据集", "Add dataset", "新增資料集", "데이터 추가", "データを追加")) : t("创建配方", "Create recipe", "創建配方", "학습 설정 만들기", "レシピを作成")}
              </button>
            </div>
          ) : (
            <FineTuneTrainSetupSection {...trainSetupProps} />
          )}
        </div>
      </fieldset>
    </div>
  );
}
