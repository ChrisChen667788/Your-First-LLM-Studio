import { z } from "zod";
import type { UpgradePair, UpgradeDecisionRow, UpgradeDecisionSettings } from "./upgrade-report";
import { summarizeSources } from "./upgrade-decision";
import { countsForDecision } from "./upgrade-score-breakdown";

// These are worksheet declarations, not language guesses made from the UI locale.
export const tag = z
  .string()
  .trim()
  .min(2)
  .max(45)
  .transform((value, ctx) => {
    try {
      const locale = new Intl.Locale(value);
      if (locale.language && locale.language !== "und" && locale.baseName === locale.toString())
        return locale.baseName;
    } catch {
      /* report a stable, non-reflective error */
    }
    ctx.addIssue({ code: "custom", message: "Invalid language tag" });
    return z.NEVER;
  });
export const taskLanguage = z.strictObject({
  input: tag,
  answer: tag,
  locale: tag.refine((x) => !!new Intl.Locale(x).region).optional(),
  format: z.enum(["plain", "iso", "regional"]),
  rubric: z.enum(["minutes", "translation", "rewrite", "grounded", "rule"]),
  weight: z.number().int().min(1).max(100),
  translationOf: z.string().trim().min(1).max(256).optional(),
});
export type TaskLanguage = z.infer<typeof taskLanguage>;
export const languageRequirement = z.strictObject({
  scenario: z.string().min(1).max(8192),
  answer: tag,
  weight: z.number().int().min(1).max(100),
});
type Row = {
  language?: TaskLanguage;
  caseId: string;
  sourceGroupId: string;
  scenario: string;
  choiceRule?: unknown;
  jsonRule?: unknown;
  regressionId?: string;
};
export type LanguageRequirement = z.infer<typeof languageRequirement>;
export function readTaskLanguage(value: unknown, index: number) {
  const res = taskLanguage.safeParse(value);
  if (!res.success)
    throw Error(
      `第 ${index + 1} 题需有效语言、地区和权重。 Task ${index + 1} needs language tags, a region if supplied (e.g. en-GB), and a weight (1–100).`,
    );
  return res.data;
}
export function validateLanguages(cases: Row[]) {
  const byId = new Map(cases.map((c) => [c.caseId, c]));
  const weights = new Map<string, number>();
  for (const c of cases) {
    const meta = c.language;
    if (!meta) continue;
    if (c.choiceRule || !!c.jsonRule !== (meta.rubric === "rule") || c.sourceGroupId === "legacy:unassigned")
      throw Error(
        "请指定独立来源，并为 JSON 题选择规则判分。 Assign a source and match the rubric to the task type.",
      );
    if (meta.translationOf) {
      const original = byId.get(meta.translationOf);
      if (
        !original ||
        original.language?.translationOf ||
        !original.language ||
        original.sourceGroupId !== c.sourceGroupId ||
        original.scenario !== c.scenario
      )
        throw Error(
          "译本须指向同场景、同来源组的已标记原作。 Translations must reference a tagged original in the same scenario and source group.",
        );
    }
    const key = JSON.stringify([c.scenario, meta.answer]);
    if (weights.has(key) && weights.get(key) !== meta.weight)
      throw Error("同场景同一回答语言的权重必须一致。 Use one weight per answer language in a scenario.");
    weights.set(key, meta.weight);
  }
}
export function languageRequirements(rows: Row[]) {
  const entries = rows.flatMap((r) =>
    r.language && !r.regressionId
      ? [
          [
            JSON.stringify([r.scenario, r.language.answer]),
            { scenario: r.scenario, answer: r.language.answer, weight: r.language.weight },
          ] as const,
        ]
      : [],
  );
  return [...new Map(entries).values()];
}

export function languageScore(
  pairs: UpgradePair[],
  rows: UpgradeDecisionRow[],
  policy: UpgradeDecisionSettings,
  requirements: z.infer<typeof languageRequirement>[],
) {
  const required = new Map(requirements.map((r) => [r.answer, r.weight]));
  const byId = new Map(pairs.map((p) => [p.id, p]));
  const issues: string[] = [];
  if (!required.size && !pairs.some((p) => p.language)) return;
  for (const p of pairs) {
    if (p.regressionId || p.choiceRule) continue;
    if (!p.language) {
      issues.push("同场景仍有未标注语言的私题");
      continue;
    }
    const { answer, weight } = p.language;
    if (required.has(answer) && required.get(answer) !== weight) issues.push(answer + " · 权重不符");
    required.set(answer, weight);
  }
  // Within a language, repeated rounds and rewrites have the same source weight.
  // Across languages, each explicit weight occurs once. Never redistribute a
  // missing language's share or count translations as independent observations.
  const groups = [...required.entries()].map(([language, weight]) => {
    const group = rows.filter((r) => byId.get(r.pairId)?.language?.answer === language);
    const scored = group.filter((r) => countsForDecision(byId.get(r.pairId)!, policy.requireHoldout));
    const { score, sources, quality } = summarizeSources(scored);
    const critical = group.filter((r) => r.critical);
    const pending = critical.filter((r) => r.delta === null).length;
    if (score === null || scored.some((r) => r.delta === null) || pending)
      issues.push(language + " · 补齐该语言的有效配对");
    return {
      language,
      weight,
      sources: sources.length,
      score,
      quality,
      critical: critical.length,
      pending,
      baselineFailures: critical.filter((r) => r.baselineHard).length,
      candidateFailures: critical.filter((r) => r.candidateHard).length,
    };
  });
  if (!groups.length) return;
  const weight = groups.reduce((n, g) => n + g.weight, 0);
  const mean = (values: number[]) =>
    Math.round((1e9 * values.reduce((n, x, i) => n + x * groups[i].weight, 0)) / weight) / 1e9;
  const score = issues.length ? null : mean(groups.map((g) => g.score!));
  if (groups.some((g) => g.quality) && groups.some((g) => !g.quality))
    issues.push("请分场景查看规则与偏好成绩");
  const quality =
    score !== null && groups.every((g) => g.quality)
      ? {
          baseline: mean(groups.map((g) => g.quality!.baseline)),
          candidate: mean(groups.map((g) => g.quality!.candidate)),
          delta: mean(groups.map((g) => g.quality!.delta)),
        }
      : null;
  // The standard confidence bound presumes one equally weighted value per
  // independent source. Do not reuse it for a language-weighted comparison.
  if (groups.length > 1 && policy.decisionScope === "confirmation") issues.push("多语权重仅用于本批比较");
  return { groups, score, quality, issues: [...new Set(issues)] };
}
