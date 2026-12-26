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
  const isEnglish = locale.startsWith("en");

  return (
    <details className="group rounded-xl border border-white/10">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-950/70 px-4 py-3 transition hover:bg-white/[0.04]">
        <div>
          <p className="text-[10px] uppercase tracking-[0.24em] text-cyan-300/80">
            {isEnglish ? "Reusable compare recipes" : "对比方案"}
          </p>
          <p className="mt-1 text-sm text-slate-300">
            {isEnglish
              ? `${recipes.length} saved and built-in presets`
              : `${recipes.length} 个方案 · 应用或保存当前设置`}
          </p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200">
          <span className="group-open:hidden">{isEnglish ? "Expand" : "展开"}</span>
          <span className="hidden group-open:inline">{isEnglish ? "Collapse" : "收起"}</span>
        </span>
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
