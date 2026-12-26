import type { FineTuneRecipeFormState, NumericRecipeFieldKey } from "./setup-state";

// Mirror the persisted ranges in saveFineTuneRecipe. Reject changes that would be silently clamped.
export const recipeLimits: Record<NumericRecipeFieldKey, readonly [number, number]> = {
  sequenceLength: [1024, 32768],
  batchSize: [1, 64],
  epochs: [1, 12],
  learningRate: [0.000001, 0.01],
  numLayers: [-1, 96],
  gradientAccumulationSteps: [1, 64],
  loraRank: [2, 128],
  loraAlpha: [4, 256],
  validationSplitPct: [5, 30],
  warmupRatio: [0, 0.25],
  evalEverySteps: [1, 5000],
  saveEverySteps: [0, 5000],
  seed: [1, 999999],
};

export const recipeKeys = Object.keys(recipeLimits) as NumericRecipeFieldKey[];
export type RecipeNumbers = Pick<FineTuneRecipeFormState, NumericRecipeFieldKey>;

export function integerField(key: NumericRecipeFieldKey) {
  return key !== "learningRate" && key !== "warmupRatio";
}

export function parseRecipeNumber(key: NumericRecipeFieldKey, raw: string) {
  const text = raw.normalize("NFKC").trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
  const value = Number(text);
  const [low, high] = recipeLimits[key];
  return Number.isFinite(value) &&
    value >= low &&
    value <= high &&
    (!integerField(key) || Number.isInteger(value))
    ? value
    : null;
}

export type RecipeChange = { key: NumericRecipeFieldKey; before: number; after: number };

// A historical recipe may predate some fields. Never synthesize missing values or transfer its identity.
export function changedRecipeNumbers(current: RecipeNumbers, source: Partial<RecipeNumbers>) {
  const changes: RecipeChange[] = [];
  for (const key of recipeKeys) {
    const after = source[key];
    if (
      typeof after === "number" &&
      parseRecipeNumber(key, String(after)) !== null &&
      after !== current[key]
    ) {
      changes.push({ key, before: current[key], after });
    }
  }
  return changes;
}

export function updateRecipeNumbers<T extends RecipeNumbers>(
  current: T,
  changes: RecipeChange[],
  undo = false,
): T {
  const next = { ...current };
  for (const { key, before, after } of changes) {
    // A refresh or subsequent manual edit must take precedence over an old preview.
    if (current[key] === (undo ? after : before)) next[key] = undo ? before : after;
  }
  return next;
}

export function parseRecipeModules(raw: string) {
  const modules = [...new Set(raw.split(/[\s,，、]+/).filter(Boolean))];
  return modules.length <= 32 && modules.every((item) => /^[A-Za-z0-9_.-]+$/.test(item)) ? modules : null;
}
