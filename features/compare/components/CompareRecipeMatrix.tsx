import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { CompareRecipeGallery } from "@/features/compare/components/CompareRecipeGallery";
import type { AgentStudioRecipe } from "@/lib/agent/types";

type CompareRecipeMatrixProps = {
  locale: string;
  recipes: AgentStudioRecipe[];
  recipesPending: boolean;
  recipesExecutionPending: boolean;
  recipesError: string;
  activeRecipeId: string;
  recipeDraftLabel: string;
  recipeDraftDescription: string;
  selectedTargetCount: number;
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
};

export function CompareRecipeMatrix({
  locale,
  recipes,
  recipesPending,
  recipesExecutionPending,
  recipesError,
  activeRecipeId,
  recipeDraftLabel,
  recipeDraftDescription,
  selectedTargetCount,
  onRecipeDraftLabelChange,
  onRecipeDraftDescriptionChange,
  onRefreshRecipes,
  onApplyRecipe,
  onRunRecipeCompare,
  onRunRecipeBenchmark,
  onDeleteRecipe,
  onSaveCurrentRecipe,
  onExportRecipesJson,
  onImportRecipesJson,
}: CompareRecipeMatrixProps) {
  const ui = useInterfaceText();

  return (
    <details className="cc-disclosure cc-recipes">
      <summary>
        {ui("对比方案", "Saved comparisons", "對比方案", "비교 설정", "比較設定")} · {recipes.length}
        <span>{ui("应用、保存或导入设置", "Load, save or import settings", "應用、儲存或匯入設定", "설정 적용, 저장 및 가져오기", "設定の適用、保存、読み込み")}</span>
      </summary>
      <div className="mt-3">
        <CompareRecipeGallery
          locale={locale}
          recipes={recipes}
          pending={recipesPending}
          executionPending={recipesExecutionPending}
          error={recipesError}
          activeRecipeId={activeRecipeId}
          draftLabel={recipeDraftLabel}
          draftDescription={recipeDraftDescription}
          selectedTargetCount={selectedTargetCount}
          onDraftLabelChange={onRecipeDraftLabelChange}
          onDraftDescriptionChange={onRecipeDraftDescriptionChange}
          onRefresh={onRefreshRecipes}
          onApply={onApplyRecipe}
          onRunCompare={onRunRecipeCompare}
          onRunBenchmark={onRunRecipeBenchmark}
          onDelete={onDeleteRecipe}
          onSaveCurrent={onSaveCurrentRecipe}
          onExportJson={onExportRecipesJson}
          onImportJson={onImportRecipesJson}
        />
      </div>
    </details>
  );
}
