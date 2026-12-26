import type { UpgradePair, UpgradeVote } from "./upgrade-report";
import { canChoose } from "./blind-review";
import { validReviewEvidence } from "./review-calibration";

export const reviewStates = [
  "pending",
  "skipped",
  "unchecked",
  "facts",
  "changed",
  "disagree",
  "missed",
  "unbound",
  "locked",
] as const;
export type ReviewState = (typeof reviewStates)[number];

// Never infer equivalence from a repeated answer or a second vote on the same pair.
export function reviewFlags(p: UpgradePair, v?: UpgradeVote): ReviewState[] {
  if (!v) return ["pending"];
  if (v.choice === "skip") return ["skipped"];
  const check = v.check;
  if (!check || !canChoose(v.choice, check) || !validReviewEvidence(p, v)) return ["unchecked"];
  const flags: ReviewState[] = [];
  if (v.swap?.reversed && v.swap.original !== v.swap.reversed) flags.push("changed");
  if (check.judge && check.judge !== v.choice) flags.push("disagree");
  const failed = (["baseline", "candidate"] as const).filter((side) => check[side] === "fail");
  if (failed.length) flags.push("facts");
  if (failed.some((side) => check.judge === side || check.judge === "tie")) flags.push("missed");
  if (p.language) flags.push(check.binding ? "locked" : "unbound");
  return flags;
}

export function reviewIndex(pairs: UpgradePair[], votes: ReadonlyMap<string, UpgradeVote>) {
  return pairs.flatMap((p, i) =>
    p.canVote
      ? [
          {
            number: i + 1,
            id: p.id,
            round: p.round,
            language: p.language?.answer ?? "",
            prompt: p.prompt,
            scenario: p.scenario,
            critical: p.critical,
            flags: reviewFlags(p, votes.get(p.id)),
            // Only task text is searchable. Keep the model, output, vote reason and path out of blind search.
            search: [p.scenario, p.prompt].join("\n").normalize("NFC").toLowerCase(),
          },
        ]
      : [],
  );
}

export function selectReviews(
  index: ReturnType<typeof reviewIndex>,
  language: string,
  critical: boolean,
  query: string,
  state: ReviewState | "",
) {
  const term = query.trim().normalize("NFC").toLowerCase();
  const counts = new Map<ReviewState, number>();
  const rows = index.filter((item) => {
    if (
      (language && item.language !== language) ||
      (critical && !item.critical) ||
      (term && !item.search.includes(term))
    )
      return false;
    for (const flag of item.flags) counts.set(flag, (counts.get(flag) ?? 0) + 1);
    return true;
  });
  return { total: rows.length, counts, rows: state ? rows.filter((item) => item.flags.includes(state)) : rows };
}
