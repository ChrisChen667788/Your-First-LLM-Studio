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
  const byId = new Map(votes.map((v) => [v.pairId, v]));
  const protocol = new Set<string>();
  const partitions = new Map<string, boolean>();
  const byLang = new Map<string, UpgradePair[]>();
  let leaked = false;
  for (const p of active) {
    const language = p.language!.answer;
    const group = byLang.get(language) ?? [];
    group.push(p);
    byLang.set(language, group);
    const source = p.sourceGroupId;
    if ((partitions.has(source) && partitions.get(source) !== p.holdout) || (p.seen && p.holdout))
      leaked = true;
    partitions.set(source, p.holdout);
    const binding = byId.get(p.id)?.check?.binding;
    if (binding) protocol.add(JSON.stringify([binding.modelRevision, binding.promptVersion]));
  }
  const groups = [...byLang].map(([language, items]) => {
    function split(holdout: boolean) {
      const sources = new Set<string>();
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
        const v = byId.get(p.id);
        if (!p.canVote || !v || !validReviewEvidence(p, v)) {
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
        if (!p.regressionId && !p.seen && p.sourceGroupId !== "legacy:unassigned")
          sources.add(p.sourceGroupId);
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
    return { language, calibration: split(false), independent: split(true) };
  });
  const drift = protocol.size > 1;
  const incomplete = groups.some((g) =>
    [g.calibration, g.independent].some((x) => x.sources < 2 || x.omitted || x.abstained),
  );
  return { groups, leaked, drift, incomplete };
}
