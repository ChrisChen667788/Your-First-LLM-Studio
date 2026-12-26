import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RECIPE_FORM } from "@/features/finetune/setup-state";
import {
  changedRecipeNumbers,
  parseRecipeModules,
  parseRecipeNumber,
  recipeKeys,
  recipeLimits,
  updateRecipeNumbers,
} from "@/features/finetune/recipe-parameters";

test("recipe fields distinguish zero from a blank, partial or out-of-range value", () => {
  for (const key of recipeKeys) {
    const [min, max] = recipeLimits[key];
    assert.equal(parseRecipeNumber(key, String(min)), min);
    assert.equal(parseRecipeNumber(key, String(max)), max);
    for (const value of [
      "",
      "\t",
      ".",
      "0x1",
      "1e",
      "NaN",
      "Infinity",
      "1e900",
      String(max + 1),
      String(min - 1),
    ]) {
      assert.equal(parseRecipeNumber(key, value), null, key + " = " + value);
    }
  }
  assert.equal(parseRecipeNumber("batchSize", "2.5"), null);
  assert.equal(parseRecipeNumber("saveEverySteps", "０"), 0);
  assert.equal(parseRecipeNumber("learningRate", " 3e-5 "), 0.00003);
  assert.equal(parseRecipeNumber("warmupRatio", ".025"), 0.025);
});

test("selective recipe reuse and undo preserve identity, missing fields and later manual edits", () => {
  const current = { ...DEFAULT_RECIPE_FORM, label: "current", batchSize: 4, epochs: 3, seed: 42 };
  const source = { label: "old", epochs: 2, batchSize: 1, seed: 11, learningRate: NaN, numLayers: 1000 };
  const changes = changedRecipeNumbers(current, source);
  assert.deepEqual(
    changes.map((c) => c.key),
    ["batchSize", "epochs", "seed"],
  );
  const selected = changes.filter((c) => c.key !== "seed");
  const applied = updateRecipeNumbers(current, selected);
  assert.deepEqual(applied, { ...current, epochs: 2, batchSize: 1 });
  assert.deepEqual(updateRecipeNumbers({ ...applied, epochs: 5 }, selected, true), { ...current, epochs: 5 });
  assert.equal(current.batchSize, 4);
});

test("module editing preserves order and detects entries the server would discard", () => {
  assert.deepEqual(parseRecipeModules("q_proj,  v_proj，q_proj、blocks.1.k_proj"), [
    "q_proj",
    "v_proj",
    "blocks.1.k_proj",
  ]);
  assert.equal(parseRecipeModules("q_proj, ???"), null);
  assert.equal(parseRecipeModules(Array.from({ length: 33 }, (_, i) => "p" + i).join(",")), null);
});
