import { createHash } from "node:crypto";
import { publicShards, type PublicShard } from "./public-catalog";
import { publicTask, questions } from "./public-adapter";
import { readPublicRecipe, type PublicRecipe } from "./public-recipe";
import { parseUpgradePack, type UpgradePoolCase } from "./upgrade-planner";
import { withPublicFiles } from "./public-store";

const digest = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
function binding(row: UpgradePoolCase) {
  const rule = row.choiceRule!;
  return [
    row.caseId,
    row.scenario,
    row.sourceGroupId,
    row.prompt,
    row.source,
    rule.shardId,
    rule.locale,
    rule.version,
    rule.itemKey,
    rule.answer,
  ];
}

async function resolve(files: PublicShard[], items: PublicRecipe["items"]) {
  const ordered = [...files].sort((a, b) => (a.id < b.id ? -1 : 1));
  return withPublicFiles(ordered, async (refs) => {
    const byCase = new Map<string, UpgradePoolCase>();
    const answer = new Map<string, string>();
    for (const ref of refs) {
      const requested = new Set(items.filter(([i]) => files[i].id === ref.shard.id).map(([, k]) => k));
      for await (const q of questions(ref)) {
        if (!requested.has(q.key)) continue;
        if (
          !q.question.trim() ||
          q.choices.some((c) => !c.trim()) ||
          (answer.has(q.key) && answer.get(q.key) !== q.answer)
        )
          throw new Error("Incomplete or conflicting public question.");
        answer.set(q.key, q.answer);
        const row = publicTask(ref.shard, q);
        if (byCase.has(row.caseId)) throw new Error("Duplicate public question.");
        byCase.set(row.caseId, row);
      }
    }
    return items.map(([index, key]) => {
      const row = byCase.get(files[index].id + ":" + key);
      if (!row) throw new Error("Missing public question.");
      return row;
    });
  });
}

// Resolve by upstream ID again: neither a pasted answer nor a browser-supplied
// source label can become a verified public item.
export async function verifiedPublicSelection(cases: UpgradePoolCase[], lineage?: string) {
  const chosen = cases.filter((row) => row.choiceRule);
  if (!chosen.length) return null;
  const ids = [...new Set(chosen.map((row) => row.choiceRule!.shardId))].sort();
  const files = ids.map((id) => publicShards.find((s) => s.id === id));
  if (files.some((f) => !f)) throw new Error("Unknown dataset revision.");
  const key = chosen[0].choiceRule!.itemKey;
  const subject =
    key.startsWith("mmmlu.") && lineage === "public-" + ids.join("+") + "-" + key.split(".")[1]
      ? key.split(".")[1]
      : undefined;
  const { recipe, files: refs } = readPublicRecipe({
    format: "first-llm-studio/public-selection/1",
    protocol: "choice-v1",
    ...(subject && { subject }),
    files: files.map((f) => ({ id: f!.id, sha256: f!.sha256 })),
    items: chosen.map((c) => [ids.indexOf(c.choiceRule!.shardId), c.choiceRule!.itemKey]),
    fingerprint: digest([subject ?? "", chosen.map(binding)]),
  });
  const actual = await resolve(refs, recipe.items);
  if (digest([subject ?? "", actual.map(binding)]) !== recipe.fingerprint)
    throw new Error("Public task differs from the installed revision.");
  return recipe;
}
export async function restorePublicSelection(value: unknown) {
  const { files, recipe } = readPublicRecipe(value);
  const cases = await resolve(files, recipe.items);
  if (digest([recipe.subject ?? "", cases.map(binding)]) !== recipe.fingerprint)
    throw new Error("Public task fingerprint mismatch.");
  return parseUpgradePack({
    label: files[0].repo + " · " + files.map((s) => s.name).join(" + "),
    sourcePackId: "choice-v1:" + recipe.fingerprint,
    cases,
  });
}
