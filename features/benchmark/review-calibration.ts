import { z } from "zod";
import { tag } from "./task-language";
import type { UpgradePair, UpgradeVote } from "./upgrade-report";

export const evidenceSchema = z.strictObject({
  reviewerLanguage: tag,
  quote: z.string().trim().max(500),
  unavailable: z.string().trim().max(500),
});
export type ReviewEvidence = z.infer<typeof evidenceSchema>;
const revision = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\u0000-\u001f]+$/u);
export const judgeBinding = z.strictObject({
  modelRevision: revision,
  promptVersion: revision,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});

export function validReviewEvidence(pair: UpgradePair, vote: UpgradeVote) {
  const check = vote.check;
  if (!pair.language) return !check?.evidence && !check?.binding;
  if (!check?.evidence || (check.judge && !check.binding) || (check.binding && !check.judge)) return false;
  const { quote, unavailable } = check.evidence;
  if (quote && !pair.prompt.includes(quote)) return false;
  if (vote.choice === "skip") return !!unavailable && !check.judge;
  // For rewriting without factual requirements the reviewer may explicitly opt out.
  if (pair.language.rubric !== "rewrite" && (check.baseline === "na" || check.candidate === "na"))
    return false;
  return !!quote && !unavailable;
}

// The digest covers both answers in canonical order even if their display order
// was reversed. It binds the saved human vote and the judge settings and result.
// It is a consistency check, not a certificate of external execution.
export function humanKey(vote: UpgradeVote) {
  const check = vote.check;
  const e = check?.evidence;
  return JSON.stringify([
    vote.pairId,
    vote.choice,
    vote.reason,
    check?.left,
    check?.baseline,
    check?.candidate,
    e?.reviewerLanguage,
    e?.quote,
    e?.unavailable,
  ]);
}
export function judgePayload(pair: UpgradePair, vote: UpgradeVote) {
  const binding = vote.check?.binding;
  const meta = pair.language;
  return JSON.stringify([
    "local-judge-v1",
    humanKey(vote),
    pair.prompt,
    pair.sourceGroupId,
    meta?.rubric,
    meta?.input,
    meta?.answer,
    meta?.locale,
    meta?.format,
    meta?.translationOf,
    pair.holdout,
    pair.seen === true,
    pair.baseline?.outputText,
    pair.candidate?.outputText,
    binding?.modelRevision,
    binding?.promptVersion,
    vote.check?.judge,
  ]);
}

export function calibrationReport(pairs: UpgradePair[], votes: UpgradeVote[]) {
  const active = pairs.filter((p) => p.language && p.preference);
  if (!active.length) return;
  const byId = new Map<string, UpgradeVote>();
  const duplicate = new Set<string>();
  for (const v of votes) {
    if (byId.has(v.pairId)) duplicate.add(v.pairId);
    byId.set(v.pairId, v);
  }
  const protocol = new Set<string>();
  const partitions = new Map<string, boolean>();
  // A source used for a rule-scored example or an untagged task is still exposed.
  const contaminated = new Set<string>();
  for (const p of pairs) {
    const source = p.sourceGroupId;
    if (!source || source === "legacy:unassigned") continue;
    if ((partitions.has(source) && partitions.get(source) !== p.holdout) ||
        (p.holdout && (p.seen || p.regressionId))) contaminated.add(source);
    partitions.set(source, p.holdout);
  }
  let leaked = false;
  const strata = new Map<string, UpgradePair[]>();
  for (const p of active) {
    const key = JSON.stringify([p.language!.answer, p.language!.rubric]);
    const group = strata.get(key) ?? [];
    group.push(p);
    strata.set(key, group);
    if (contaminated.has(p.sourceGroupId) || (p.holdout && (p.seen || p.regressionId))) leaked = true;
    const binding = byId.get(p.id)?.check?.binding;
    if (binding && !p.regressionId && !p.seen && p.sourceGroupId && p.sourceGroupId !== "legacy:unassigned") protocol.add(JSON.stringify([binding.modelRevision, binding.promptVersion]));
  }
  const groups = [...strata.values()].map(items => {
    const { answer: language, rubric } = items[0].language!;
    function split(holdout: boolean) {
      const sources = new Map<string, { total: number; disagreements: number }>();
      let reused = 0;
      const reviewers = new Set<string>();
      let omitted = 0,
        abstained = 0,
        judged = 0,
        disagreements = 0,
        errors = 0,
        accepted = 0,
        swapped = 0,
        flips = 0;
      for (const p of items) {
        if (p.holdout !== holdout) continue;
        if (!p.sourceGroupId || p.regressionId || p.seen || p.sourceGroupId === "legacy:unassigned") {
          reused++;
          continue;
        }
        const v = byId.get(p.id);
        if (duplicate.has(p.id) || !p.canVote || !v || !p.baselineVerified || !p.candidateVerified ||
          p.problems.length || !validReviewEvidence(p, v)) {
          omitted++;
          continue;
        }
        if (v.choice === "skip") {
          abstained++;
          continue;
        }
        if (v.swap?.reversed) {
          swapped++;
          if (v.swap.reversed !== v.swap.original) flips++;
        }
        if (!v.check?.judge || !v.check.binding) {
          omitted++;
          continue;
        }
        const source = sources.get(p.sourceGroupId) ?? { total: 0, disagreements: 0 };
        source.total++;
        if (v.choice !== v.check.judge) source.disagreements++;
        sources.set(p.sourceGroupId, source);
        reviewers.add(v.check.evidence!.reviewerLanguage);
        judged++;
        if (v.choice !== v.check.judge) disagreements++;
        for (const side of ["baseline", "candidate"] as const) {
          if (v.check[side] === "fail") {
            errors++;
            if (v.check.judge === side || v.check.judge === "tie") accepted++;
          }
        }
      }
      return {
        sources: sources.size,
        reused,
        reviewerLanguages: [...reviewers].sort(),
        // A frequently repeated source must not dominate this diagnostic.
        disagreementBySource: sources.size < 2 ? null : [...sources.values()]
          .reduce((sum, r) => sum + r.disagreements / r.total, 0) / sources.size,
        omitted,
        abstained,
        judged,
        disagreements,
        errors,
        accepted,
        swapped,
        flips,
      };
    }
    return { language, rubric, calibration: split(false), independent: split(true) };
  });
  const drift = protocol.size > 1;
  const incomplete = groups.some((g) =>
    [g.calibration, g.independent].some((x) => x.sources < 2 || x.omitted || x.abstained || x.reused),
  );
  return { groups, leaked, drift, incomplete };
}
