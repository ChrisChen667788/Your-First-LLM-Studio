import { z } from "zod";
import { publicShards, publicSubjects } from "./public-catalog";

// This exchanges the exact public question order. Never serialize a user
// prompt, model, project name, operator ID, address or free-form seed.
export const publicRecipeSchema = z
  .object({
    format: z.literal("first-llm-studio/public-selection/1"),
    protocol: z.literal("choice-v1"),
    subject: z.string().max(64).optional(),
    files: z
      .array(z.object({ id: z.string().max(64), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict())
      .min(1)
      .max(2),
    items: z
      .array(
        z.tuple([
          z.number().int().min(0).max(1),
          z.string().regex(/^(?:mmmlu\.[a-z0-9_]{1,60}|belebele\.[a-f0-9]{32})\.\d{1,8}$/),
        ]),
      )
      .min(1)
      .max(200),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type PublicRecipe = z.infer<typeof publicRecipeSchema>;
// Display version conflicts without ever making them eligible for execution.
export function inspectPublicRecipe(value: unknown) {
  const recipe = publicRecipeSchema.parse(value);
  const files = recipe.files.map((ref) => {
    const found = publicShards.find((s) => s.id === ref.id);
    if (!found) throw new Error("Unrecognized dataset revision.");
    return found;
  });
  if (
    recipe.subject !== undefined &&
    (!publicSubjects.includes(recipe.subject) ||
      recipe.items.some(([, k]) => !k.startsWith("mmmlu." + recipe.subject + ".")))
  )
    throw new Error("Invalid subject.");
  if (
    new Set(files.map((f) => f.family)).size !== 1 ||
    new Set(files.map((f) => f.id)).size !== files.length ||
    new Set(recipe.items.map(([n, key]) => n + ":" + key)).size !== recipe.items.length ||
    files.some((_, i) => !recipe.items.some(([n]) => i === n)) ||
    recipe.items.some(([index, key]) => !files[index] || !key.startsWith(files[index].family + ".") ||
      (files[index].family === "mmmlu" && !publicSubjects.includes(key.split(".")[1])))
  )
    throw new Error("Invalid public selection.");
  return { files, recipe };
}

export function readPublicRecipe(value:unknown) {
  const result=inspectPublicRecipe(value);
  if(result.files.some((s,i)=>s.sha256!==result.recipe.files[i].sha256))throw Error("Unrecognized dataset revision.");
  return result;
}

// Counts describe the IDs in the file, not the authenticity of its contents.
// Old receipts can omit one translation, which remains useful for inspection.
export function summarizePublicRecipe(recipe: PublicRecipe) {
  const variants = new Map<string, Set<number>>();
  const perLanguage = recipe.files.map(() => 0);
  const sources = new Set<string>();
  for (const [file, key] of recipe.items) {
    const translated = variants.get(key) ?? new Set<number>();
    translated.add(file);
    variants.set(key, translated);
    perLanguage[file]++;
    sources.add(key.startsWith("belebele.") ? key.slice(0, key.lastIndexOf(".")) : key);
  }
  const paired = [...variants.values()].filter(ids => ids.size === 2).length;
  return {
    items: variants.size,
    sources: sources.size,
    paired,
    unmatched: perLanguage.length === 2 ? variants.size - paired : 0,
    perLanguage,
  };
}
