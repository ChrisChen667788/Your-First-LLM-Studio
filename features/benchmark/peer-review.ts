import { calibrationSources } from "./review-calibration";
import { outputAvailable, type UpgradeChoice, type UpgradePair } from "./upgrade-report";
import { buildWilsonInterval } from "./wilson-interval";

type Meta = NonNullable<UpgradePair["language"]>;
export type PeerGroup = {
  meta: Meta;
  holdout: boolean;
  items: Array<{ pair: UpgradePair; number: number }>;
  duplicateSources: number;
  ineligible: number;
};

// Deliberately choose the first usable round for each original source in a stratum.
// Neither the machine verdict nor a previous human vote can affect this queue.
export function peerGroups(pairs: UpgradePair[]) {
  const { group, exposed, duplicate, contaminated } = calibrationSources(pairs);
  const groups = new Map<string, PeerGroup>();
  const seen = new Map<string, Set<number>>();
  // Match the original review picker's numbering, which includes only canVote
  // pairs, before narrowing the list to a language group or dropping aliases.
  let number=0;
  pairs.forEach(pair => {
    if (pair.canVote) number++;
    const meta = pair.language;
    if (!meta || !pair.preference || meta.rubric === "rule") return;
    const key = JSON.stringify([meta.input, meta.answer, meta.rubric, meta.locale, meta.format, pair.holdout]);
    const row: PeerGroup = groups.get(key) ?? {meta, holdout: pair.holdout, items: [], duplicateSources: 0, ineligible: 0};
    groups.set(key, row);
    const id = group.get(pair)!;
    if (duplicate.has(pair.id) || exposed.has(id) || contaminated.has(id) || !pair.canVote || !pair.sameCase ||
        !pair.baselineVerified || !pair.candidateVerified || pair.problems.length ||
        !outputAvailable(pair.baseline) || !outputAvailable(pair.candidate)) {
      row.ineligible++;
      return;
    }
    const ids = seen.get(key) ?? new Set<number>();
    seen.set(key, ids);
    if (ids.has(id)) {
      row.duplicateSources++;
      return;
    }
    ids.add(id);
    row.items.push({pair, number});
  });
  return [...groups.values()];
}

export type DisplayChoice = "a" | "b" | "tie" | "both-bad" | "skip";
export function canonicalChoice(choice: DisplayChoice, reversed: boolean): UpgradeChoice {
  return choice === "a" || choice === "b" ? (choice === "a") !== reversed ? "baseline" : "candidate" : choice;
}

export function peerAgreement(row: PeerGroup, first: UpgradeChoice[], second: UpgradeChoice[]) {
  const planned = row.items.length;
  if (!planned || first.length !== planned || second.length !== planned) return null;
  const disagreements: number[] = [], skipped: number[] = [];
  let opposed = 0, bothBad = 0, tied = 0;
  for (let i = 0; i < planned; i++) {
    const a = first[i], b = second[i];
    const number = row.items[i].number;
    if (!a || !b || a === "skip" || b === "skip") skipped.push(number);
    else if (a !== b) {
      disagreements.push(number);
      if ((a === "baseline" && b === "candidate") || (a === "candidate" && b === "baseline")) opposed++;
    } else if (a === "tie") tied++;
    else if (a === "both-bad") bothBad++;
  }
  const comparable = planned - skipped.length;
  const matched = comparable - disagreements.length;
  // Suppress the range for a partial sample. Abstentions never imply agreement.
  const interval = !skipped.length && comparable >= 2 ? buildWilsonInterval(matched, comparable) : null;
  // Only counts are shareable. Never include row indices, task languages, prompts, names or file locations.
  const summary = {
    schema:"studio.paired-review-counts.v1",
    scope:"local-unverified",
    split:row.holdout ? "holdout" : "development",
    planned, comparable, skipped:skipped.length, disagreements:disagreements.length,
    matched, bothBad, tied, opposed, interval,
    excluded:row.ineligible, repeated:row.duplicateSources,
  };
  return { summary, disagreements, skipped };
}
