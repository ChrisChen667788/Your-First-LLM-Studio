import { useTrainingText } from "@/features/finetune/use-training-text";
import { useEffect, useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { DEFAULT_RECIPE_FORM } from "@/features/finetune/setup-state";
import { parseRecipeModules } from "@/features/finetune/recipe-parameters";
import { RecipeParameterEditor, useRecipeDrafts } from "./RecipeParameterEditor";
import {
  buildLoraTrainingDefaults,
  LORA_BEST_CHECKPOINT_METRICS,
  LORA_PACKING_POLICIES,
  LORA_SCHEDULER_PRESETS,
} from "@/lib/finetune/lora-config";
import { FineTuneFieldShell as FieldShell } from "./FineTuneFieldShell";
import { loraSettingLabel } from "@/features/finetune/lora-standards";
import { FineTuneLoraStandardsCard } from "./FineTuneLoraStandardsCard";
import type { FineTuneRecipeSetupSectionProps } from "./FineTuneSetupSectionTypes";

export function FineTuneRecipeSetupSection({
  text,
  summary,
  recipeForm,
  setRecipeForm,
  recipeHelp,
  recipeScheduleFields,
  recipeAdapterFields,
  recipeEvidenceFields,
  updateRecipeNumber,
  saveRecipe,
  english = false,
  onDraftBlocked,
}: FineTuneRecipeSetupSectionProps & { english?: boolean; onDraftBlocked?: (blocked: boolean) => void }) {
  const t = useTrainingText();
  const selectedTarget = (summary?.localTargets || []).find(
    (target) => target.id === recipeForm.baseTargetId,
  );
  const editor = useRecipeDrafts(recipeForm);
  const [showHelp, setShowHelp] = useState(false);
  const [moduleDraft, setModuleDraft] = useState<{ raw: string; original: string[] } | null>(null);
  const rawModules =
    moduleDraft && moduleDraft.original === recipeForm.targetModules
      ? moduleDraft.raw
      : recipeForm.targetModules.join(", ");
  const invalidModules = parseRecipeModules(rawModules) === null;
  const blocked = invalidModules || editor.invalid.length > 0 || editor.reviewing;
  useEffect(() => {
    onDraftBlocked?.(blocked);
  }, [blocked, onDraftBlocked]);
  const missing = [
    !recipeForm.label.trim() && text.recipeLabel,
    !summary?.datasets.some((item) => item.id === recipeForm.datasetId) &&
      (english ? "Dataset" : text.datasets),
    !selectedTarget && text.baseTarget,
    !recipeForm.adapterName.trim() && text.adapterName,
  ].filter(Boolean);
  const selectedTargetModel = selectedTarget?.modelDefault || selectedTarget?.id || recipeForm.baseTargetId;

  const defaults = buildLoraTrainingDefaults(selectedTargetModel);
  const groups = [
    { label: text.recipeGroupSchedule, fields: recipeScheduleFields },
    { label: text.recipeGroupAdapter, fields: recipeAdapterFields },
    { label: text.recipeGroupEvidence, fields: recipeEvidenceFields },
  ];
  const invalid = groups.flatMap(({ fields }, index) =>
    fields.filter(({ key }) => editor.invalid.includes(key)).map(({ key, label }) => ({ key, label, index })),
  );
  const collision = summary?.recipes.find(
    (recipe) =>
      recipe.datasetId === recipeForm.datasetId &&
      recipe.baseTargetId === recipeForm.baseTargetId &&
      recipe.adapterName === recipeForm.adapterName.trim(),
  );

  return (
    <div className="rp-setup">
      <div className="rp-heading">
        <h3>{collision ? (t("更新训练配方", "Update a recipe", "更新訓練配方", "학습 설정 업데이트", "学習レシピの更新")) : text.recipeTitle}</h3>
        <button type="button" aria-pressed={showHelp} onClick={() => setShowHelp(!showHelp)}>
          <StudioIcon name="info" size={16} />
          {t("参数说明", "Field help", "參數說明", "항목 설명", "項目の説明")}
        </button>
      </div>
      <div className="rp-identity">
        <FieldShell label={text.recipeLabel} helper={showHelp ? recipeHelp.label : ""}>
          <input
            value={recipeForm.label}
            onChange={(event) =>
              setRecipeForm((current) => ({
                ...current,
                label: event.target.value,
              }))
            }
            placeholder={text.recipeLabel}
            className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
          />
        </FieldShell>
        <FieldShell label={english ? "Dataset" : text.datasets} helper={showHelp ? recipeHelp.datasetId : ""}>
          <select
            title={summary?.datasets.find((item) => item.id === recipeForm.datasetId)?.label}
            value={recipeForm.datasetId}
            onChange={(event) =>
              setRecipeForm((current) => ({
                ...current,
                datasetId: event.target.value,
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="">{text.datasets}</option>
            {(summary?.datasets || []).map((dataset) => (
              <option key={dataset.id} value={dataset.id}>
                {dataset.label}
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell label={text.baseTarget} helper={showHelp ? recipeHelp.baseTargetId : ""}>
          <select
            title={selectedTarget?.label}
            value={recipeForm.baseTargetId}
            onChange={(event) => {
              const nextTargetId = event.target.value;
              const nextTarget = (summary?.localTargets || []).find((target) => target.id === nextTargetId);
              const defaults = buildLoraTrainingDefaults(nextTarget?.modelDefault || nextTargetId);
              editor.clear("warmupRatio");
              setModuleDraft(null);
              setRecipeForm((current) => ({
                ...current,
                baseTargetId: nextTargetId,
                targetModules: defaults.targetModules,
                scheduler: defaults.scheduler.id,
                warmupRatio: defaults.scheduler.warmupRatio,
                packingPolicy: defaults.packing.id,
                evalEverySteps: current.evalEverySteps || defaults.evalEverySteps,
                saveEverySteps: current.saveEverySteps || defaults.saveEverySteps,
                bestCheckpointMetric: defaults.bestCheckpointMetric,
                loadBestCheckpointAtEnd: defaults.loadBestCheckpointAtEnd,
              }));
            }}
            className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="">{text.baseTarget}</option>
            {(summary?.localTargets || []).map((target) => (
              <option key={target.id} value={target.id}>
                {target.label}
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell label={text.adapterName} helper={showHelp ? recipeHelp.adapterName : ""}>
          <input
            value={recipeForm.adapterName}
            onChange={(event) =>
              setRecipeForm((current) => ({
                ...current,
                adapterName: event.target.value,
              }))
            }
            placeholder={text.adapterName}
            className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
          />
        </FieldShell>
        <FieldShell label={text.fineTuneMethod} helper={showHelp ? recipeHelp.fineTuneMethod : ""}>
          <select
            value={recipeForm.fineTuneMethod}
            onChange={(event) =>
              setRecipeForm((current) => ({
                ...current,
                fineTuneMethod: event.target.value as "lora" | "dora",
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="lora">LoRA</option>
            <option value="dora">DoRA</option>
          </select>
        </FieldShell>
        <FieldShell label={text.optimizer} helper={showHelp ? recipeHelp.optimizer : ""}>
          <select
            value={recipeForm.optimizer}
            onChange={(event) =>
              setRecipeForm((current) => ({
                ...current,
                optimizer: event.target.value as "adam" | "adamw" | "sgd" | "adafactor",
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="adamw">AdamW</option>
            <option value="adam">Adam</option>
            <option value="sgd">SGD</option>
            <option value="adafactor">Adafactor</option>
          </select>
        </FieldShell>
      </div>
      <RecipeParameterEditor
        {...{ recipeForm, setRecipeForm, updateRecipeNumber, summary, editor, groups, showHelp }}
        defaults={{
          ...DEFAULT_RECIPE_FORM,
          warmupRatio: defaults.scheduler.warmupRatio,
          evalEverySteps: defaults.evalEverySteps,
          saveEverySteps: defaults.saveEverySteps,
        }}
      />
      <div className="rp-more">
        <details className="mw-disclosure sm:col-span-2">
          <summary>
            {text.recipeGroupLoraPolicy}
            {invalidModules && (
              <span className="rp-error">
                <StudioIcon name="alert" size={14} />
                {text.targetModules}
              </span>
            )}
          </summary>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                editor.clear("warmupRatio", "saveEverySteps", "evalEverySteps");
                setModuleDraft(null);
                setRecipeForm((current) => ({
                  ...current,
                  targetModules: defaults.targetModules,
                  scheduler: defaults.scheduler.id,
                  warmupRatio: defaults.scheduler.warmupRatio,
                  packingPolicy: defaults.packing.id,
                  evalEverySteps: defaults.evalEverySteps,
                  saveEverySteps: defaults.saveEverySteps,
                  bestCheckpointMetric: defaults.bestCheckpointMetric,
                  loadBestCheckpointAtEnd: defaults.loadBestCheckpointAtEnd,
                }));
              }}
              className="mw-action"
            >
              {text.applyModelDefaults}
            </button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <FieldShell label={text.targetModules} helper={showHelp ? recipeHelp.targetModules : ""}>
              <textarea
                value={rawModules}
                id={editor.id + "-modules"}
                aria-invalid={invalidModules || undefined}
                aria-describedby={invalidModules ? editor.id + "-module-error" : undefined}
                onChange={(event) =>
                  setModuleDraft({ raw: event.target.value, original: recipeForm.targetModules })
                }
                onBlur={() => {
                  const modules = parseRecipeModules(rawModules);
                  if (!modules || !moduleDraft || moduleDraft.original !== recipeForm.targetModules) return;
                  setRecipeForm((current) => ({
                    ...current,
                    targetModules: modules.length ? modules : defaults.targetModules,
                  }));
                  setModuleDraft(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    setModuleDraft(null);
                  }
                }}
                rows={3}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              />
              {invalidModules && (
                <span id={editor.id + "-module-error"} className="rp-error">
                  {t("最多 32 个模块。名称仅限英文字母、数字、点、短横线和下划线。", "Up to 32 modules. Use letters A–Z, numbers, dots, hyphens or underscores.", "最多 32 個模組。名稱僅限英文字母、數字、點、短橫線和下划線。", "최대 32개입니다. 영문자, 숫자, 점, 하이픈, 밑줄만 허용됩니다.", "最大 32 個。半角英数字、ピリオド、ハイフン、下線が使えます。")}
                </span>
              )}
            </FieldShell>
            <FieldShell label={text.scheduler} helper={showHelp ? recipeHelp.scheduler : ""}>
              <select
                value={recipeForm.scheduler}
                onChange={(event) => {
                  editor.clear("warmupRatio");
                  const preset =
                    LORA_SCHEDULER_PRESETS.find((entry) => entry.id === event.target.value) ||
                    LORA_SCHEDULER_PRESETS[0];
                  setRecipeForm((current) => ({
                    ...current,
                    scheduler: preset.id,
                    warmupRatio: preset.warmupRatio,
                  }));
                }}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              >
                {LORA_SCHEDULER_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {loraSettingLabel(t, preset.id)}
                  </option>
                ))}
              </select>
            </FieldShell>
            <FieldShell label={text.packingPolicy} helper={showHelp ? recipeHelp.packingPolicy : ""}>
              <select
                value={recipeForm.packingPolicy}
                onChange={(event) =>
                  setRecipeForm((current) => ({
                    ...current,
                    packingPolicy: event.target.value as typeof current.packingPolicy,
                  }))
                }
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              >
                {LORA_PACKING_POLICIES.map((policy) => (
                  <option key={policy.id} value={policy.id}>
                    {loraSettingLabel(t, policy.id)}
                  </option>
                ))}
              </select>
            </FieldShell>
            <FieldShell
              label={text.bestCheckpointMetric}
              helper={showHelp ? recipeHelp.bestCheckpointMetric : ""}
            >
              <select
                value={recipeForm.bestCheckpointMetric}
                onChange={(event) =>
                  setRecipeForm((current) => ({
                    ...current,
                    bestCheckpointMetric: event.target.value as typeof current.bestCheckpointMetric,
                  }))
                }
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              >
                {LORA_BEST_CHECKPOINT_METRICS.map((metric) => (
                  <option key={metric.id} value={metric.id}>
                    {loraSettingLabel(t, metric.id)}
                  </option>
                ))}
              </select>
            </FieldShell>
            <label className="rounded-2xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
              <span className="flex items-center gap-2 font-semibold text-slate-100">
                <input
                  type="checkbox"
                  checked={recipeForm.loadBestCheckpointAtEnd}
                  onChange={(event) =>
                    setRecipeForm((current) => ({
                      ...current,
                      loadBestCheckpointAtEnd: event.target.checked,
                    }))
                  }
                />
                {text.loadBestCheckpointAtEnd}
              </span>
              <span className="mt-1 block text-[11px] leading-5 text-slate-500">
                {recipeHelp.loadBestCheckpointAtEnd}
              </span>
            </label>
          </div>
          <FineTuneLoraStandardsCard modelId={selectedTargetModel} />
        </details>
        <details className="mw-disclosure sm:col-span-2">
          <summary>
            {text.benchmarkSuite} · {text.notes} · {text.gradientCheckpointing}
          </summary>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldShell label={text.benchmarkSuite} helper={showHelp ? recipeHelp.benchmarkSuiteId : ""}>
              <input
                value={recipeForm.benchmarkSuiteId}
                onChange={(event) =>
                  setRecipeForm((current) => ({
                    ...current,
                    benchmarkSuiteId: event.target.value,
                  }))
                }
                placeholder={text.benchmarkSuite}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              />
            </FieldShell>
            <FieldShell
              label={text.notes}
              helper={showHelp ? recipeHelp.notes : ""}
              className="sm:col-span-2"
            >
              <textarea
                value={recipeForm.notes}
                onChange={(event) =>
                  setRecipeForm((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))
                }
                placeholder={text.notes}
                rows={3}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              />
            </FieldShell>
            <label className="rounded-2xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300 sm:col-span-2">
              <span className="flex items-center gap-2 font-semibold text-slate-100">
                <input
                  type="checkbox"
                  checked={recipeForm.gradientCheckpointing}
                  onChange={(event) =>
                    setRecipeForm((current) => ({
                      ...current,
                      gradientCheckpointing: event.target.checked,
                    }))
                  }
                />
                {text.gradientCheckpointing}
              </span>
              <span className="mt-1 block text-[11px] leading-5 text-slate-500">
                {recipeHelp.gradientCheckpointing}
              </span>
            </label>
          </div>
        </details>
      </div>
      <div className="rp-submit">
        <div role="status">
          {invalid.length || invalidModules ? (
            <div className="rp-errors">
              <span>
                <StudioIcon name="alert" size={15} />
                {t("请检查参数", "Check values", "請檢查參數", "값을 확인하세요", "値を確認してください")}
              </span>
              {invalid.map(({ key, label, index }) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => {
                    editor.setReviewing(false);
                    editor.setGroup(index);
                    requestAnimationFrame(() => document.getElementById(editor.id + "-" + key)?.focus());
                  }}
                >
                  {label}
                </button>
              ))}
              {invalidModules && (
                <button
                  type="button"
                  onClick={() => {
                    const input = document.getElementById(editor.id + "-modules");
                    const target = input?.closest("details");
                    if (target) target.open = true;
                    input?.focus();
                  }}
                >
                  {text.targetModules}
                </button>
              )}
            </div>
          ) : editor.reviewing ? (
            t("应用或取消参数选择后，即可保存。", "Apply or cancel parameter changes before saving.", "應用或取消參數選擇後，即可儲存。", "변경을 적용하거나 취소한 후 저장하세요.", "変更を適用するかキャンセルしてから保存してください。")
          ) : missing.length ? (
            (t("待补全 · ", "Required · ", "待補全 · ", "필수 · ", "必須 · ")) + missing.join(t("、", ", ", "、", ", ", "、"))
          ) : collision ? (
            <span className="rp-warning">
              {t("保存将更新已有配方 · ", "Saving will update ", "儲存將更新已有配方 · ", "업데이트할 설정 · ", "更新するレシピ · ")}
              {collision.label}
            </span>
          ) : (
            text.recipeHint
          )}
        </div>
        <button
          type="button"
          disabled={!!missing.length || blocked}
          onClick={() => void saveRecipe()}
          className="mw-primary"
        >
          {collision ? (t("更新配方", "Update recipe", "更新配方", "설정 업데이트", "レシピを更新")) : text.recipeSave}
        </button>
      </div>
    </div>
  );
}
