import { z } from "zod";
import { materialKey } from "./upgrade-planner";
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

// Join aliases across *all* rows, before partitioning by language or rubric.
// An ungraded example can connect two otherwise distinct source labels.
// Keep material keys inside this calculation, never in the returned summary.
export function calibrationSources(pairs: UpgradePair[]) {
  const parent = pairs.map((_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const bySource = new Map<string, number>();
  const byPrompt = new Map<string, number>();
  const ids = new Set<string>();
  const duplicate = new Set<string>();
  function connect(index: Map<string, number>, key: string, i: number) {
    const other = index.get(key);
    if (other === undefined) index.set(key, i);
    else parent[root(i)] = root(other);
  }
  pairs.forEach((p, i) => {
    if (ids.has(p.id)) duplicate.add(p.id);
    ids.add(p.id);
    if (p.sourceGroupId && p.sourceGroupId !== "legacy:unassigned")
      connect(bySource, p.sourceGroupId.normalize("NFC"), i);
    if (p.prompt.trim()) connect(byPrompt, materialKey("", p.prompt), i);
  });
  const group = new Map<UpgradePair, number>();
  const partitions = new Map<number, boolean>();
  const exposed = new Set<number>();
  const contaminated = new Set<number>();
  pairs.forEach((p, i) => {
    const source = root(i);
    group.set(p, source);
    if (!p.sourceGroupId || p.sourceGroupId === "legacy:unassigned" || !p.prompt.trim() || p.seen || p.regressionId)
      exposed.add(source);
    if (partitions.has(source) && partitions.get(source) !== p.holdout) contaminated.add(source);
    partitions.set(source, p.holdout);
  });
  return { group, duplicate, exposed, contaminated };
}

export function calibrationReport(pairs: UpgradePair[], votes: UpgradeVote[]) {
  const active = pairs.filter((p) => p.language && p.preference);
  if (!active.length) return;
  const byId = new Map<string, UpgradeVote>();
  const { group, duplicate, exposed, contaminated } = calibrationSources(pairs);
  for (const v of votes) {
    if (byId.has(v.pairId)) duplicate.add(v.pairId);
    byId.set(v.pairId, v);
  }
  const protocol = new Set<string>();
  let leaked = false;
  const strata = new Map<string, UpgradePair[]>();
  for (const p of active) {
    const { input, answer, rubric, format, locale } = p.language!;
    const key = JSON.stringify([input, answer, rubric, format, locale]);
    const bucket = strata.get(key) ?? [];
    bucket.push(p);
    strata.set(key, bucket);
    const source = group.get(p)!;
    if (contaminated.has(source) || (p.holdout && exposed.has(source))) leaked = true;
    const binding = byId.get(p.id)?.check?.binding;
    if (binding && !exposed.has(source) && !duplicate.has(p.id))
      protocol.add(JSON.stringify([binding.modelRevision, binding.promptVersion]));
  }
  const drift = protocol.size > 1;
  const groups = [...strata.values()].map(items => {
    const { input, answer: language, rubric, format, locale } = items[0].language!;
    function split(holdout: boolean) {
      const sources = new Map<number, { total: number; disagreements: number }>();
      const labels = new Set<string>();
      let reused = 0;
      const directional = { baseline: 0, candidate: 0, tie: 0, bothBad: 0 };
      let unverifiedFacts = 0;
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
        const id = group.get(p)!;
        if (exposed.has(id)) {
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
        if (v.check.baseline === "unknown" || v.check.candidate === "unknown" ||
            (v.choice === "tie" && (v.check.baseline === "fail" || v.check.candidate === "fail")) ||
            ((v.choice === "baseline" || v.choice === "candidate") && v.check[v.choice] === "fail")) {
          unverifiedFacts++;
          omitted++;
          continue;
        }
        labels.add(p.sourceGroupId);
        const source = sources.get(id) ?? { total: 0, disagreements: 0 };
        source.total++;
        if (v.choice !== v.check.judge) source.disagreements++;
        sources.set(id, source);
        reviewers.add(v.check.evidence!.reviewerLanguage);
        judged++;
        if (v.choice !== v.check.judge) {
          disagreements++;
          directional[v.check.judge === "both-bad" ? "bothBad" : v.check.judge]++;
        }
        for (const side of ["baseline", "candidate"] as const) {
          if (v.check[side] === "fail") {
            errors++;
            if (v.check.judge === side || v.check.judge === "tie") accepted++;
          }
        }
      }
      const usable = !(leaked || drift || omitted || abstained || reused || sources.size < 2);
      const rates = Array.from(sources.values(), r => r.disagreements / r.total);
      const total = rates.reduce((sum, rate) => sum + rate, 0);
      // Descriptive influence of one original source, not a confidence interval.
      const leaveOneOut = usable && rates.length >= 3
        ? rates.map(rate => 1 - (total - rate) / (rates.length - 1))
        : [];
      return {
        directional,
        unverifiedFacts,
        agreementRange: leaveOneOut.length ? {
          low: Math.max(0, Math.min(...leaveOneOut)), high: Math.min(1, Math.max(...leaveOneOut)),
        } : null,
        sources: sources.size,
        mergedAliases: labels.size - sources.size,
        reused,
        reviewerLanguages: [...reviewers].sort(),
        // A frequently repeated source must not dominate this diagnostic.
        disagreementBySource: usable ? total / sources.size : null,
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
    const calibration = split(false), independent = split(true);
    const agreementChange = calibration.disagreementBySource == null || independent.disagreementBySource == null
      ? null : calibration.disagreementBySource - independent.disagreementBySource;
    return { language, rubric, input, format, locale, calibration, independent, agreementChange };
  });
  const incomplete = leaked || drift || groups.some((g) =>
    [g.calibration, g.independent].some((x) => x.sources < 2 || x.omitted || x.abstained || x.reused),
  );
  return { groups, leaked, drift, incomplete };
}
