import { evidenceSchema, humanKey, judgeBinding } from "./review-calibration";
import { z } from "zod";
import type { UpgradeChoice, UpgradePair, UpgradeVote } from "./upgrade-report";

const side = z.enum(["baseline", "candidate"]);
const choice = z.enum(["baseline", "candidate", "tie", "both-bad"]);
export const factLabels = {
  pass: "关键事实正确",
  fail: "有关键事实错误",
  na: "无事实要求",
  unknown: "无法核实",
} as const;
const fact = z.enum(["pass", "fail", "na", "unknown"]);
export const assessment = z.strictObject({
  baseline: fact,
  candidate: fact,
  left: side,
  // Optional, independently recorded result. It never casts a vote.
  judge: choice.optional(),
  evidence: evidenceSchema.optional(),
  binding: judgeBinding.optional(),
});
export type Assessment = z.infer<typeof assessment>;
export type SwapCheck = z.infer<typeof swapCheck>;
export const swapCheck = z.strictObject({
  original: side,
  left: side,
  reversed: side.optional(),
});

export function canChoose(v: UpgradeChoice, check: Assessment) {
  if (v === "skip") return true;
  if (check.baseline === "unknown" || check.candidate === "unknown") return false;
  if (v === "both-bad") return true;
  if (v === "tie") return check.baseline !== "fail" && check.candidate !== "fail";
  return check[v] !== "fail";
}

// Preserve the first directional judgment per display order. Further votes
// edit the current decision but cannot manufacture additional comparisons.
export function recordBlindVote(votes: UpgradeVote[], next: UpgradeVote): UpgradeVote[] {
  const check = next.check;
  if (!check || !canChoose(next.choice, check))
    throw new Error("请先核对两份回答的关键事实，无法核实时可跳过。");
  const previous = votes.find((v) => v.pairId === next.pairId);
  if (check.binding && (!check.judge || !previous || previous.choice==="skip" || humanKey(previous)!==humanKey(next)))
    throw Error("请先独立保存人评，再对照裁判。 Save the independent review first.");
  if(previous?.check?.binding && previous.check.binding.digest!==check.binding?.digest)
    throw Error("本对已锁定，请用新评测核对其他裁判。 This pair is locked. Start a new run to change judges.");
  let swap = previous?.swap;
  if (next.choice === "baseline" || next.choice === "candidate") {
    if (!swap) swap = { original: next.choice, left: check.left };
    else if (!swap.reversed && swap.left !== check.left) swap = { ...swap, reversed: next.choice };
  }
  const row: UpgradeVote = { ...next, swap };
  return [...votes.filter((v) => v.pairId !== next.pairId), row];
}

function reviewDetails(votes: UpgradeVote[]) {
  let reviewed = 0,
    matched = 0,
    disagreement = 0,
    errors = 0,
    allowed = 0,
    swapped = 0,
    flips = 0;
  const rows = new Map(votes.map((v) => [v.pairId, v]));
  const flags = new Map<string, string[]>();
  function flag(id: string, reason: string) {
    flags.set(id, [...(flags.get(id) ?? []), reason]);
  }
  const accepted = new Map<string, boolean>();
  for (const { pairId, check, choice, swap } of rows.values()) {
    if (choice === "skip" || !check || !canChoose(choice, check)) continue;
    accepted.set(pairId, !!check.judge);
    reviewed++;
    if (swap?.reversed) {
      swapped++;
      if (swap.reversed !== swap.original) {
        flips++;
        flag(pairId, "换边后改选");
      }
    }
    if (!check.judge) continue;
    matched++;
    if (check.judge !== choice) {
      disagreement++;
      flag(pairId, "人评与裁判不同");
    }
    const previous = allowed;
    for (const side of ["baseline", "candidate"] as const) {
      if (check[side] !== "fail") continue;
      errors++;
      if (check.judge === "tie" || check.judge === side) allowed++;
    }
    if (allowed > previous) flag(pairId, "裁判放过事实错误");
  }
  return { accepted, flags, counts: { reviewed, matched, disagreement, errors, allowed, swapped, flips } };
}

export function reviewCounts(votes: UpgradeVote[]) {
  return reviewDetails(votes).counts;
}

export function reviewBreakdown(votes: UpgradeVote[], pairs: UpgradePair[]) {
  const eligible = pairs.filter((p) => p.canVote);
  const ids = new Set(eligible.map((p) => p.id));
  const rows = votes.filter((v) => ids.has(v.pairId));
  const { accepted, flags, counts } = reviewDetails(rows);
  const sources = new Set<string>();
  const judgedSources = new Set<string>();
  const issues: Array<{ id: string; number: number; reasons: string[] }> = [];
  eligible.forEach((pair, i) => {
    if (!accepted.has(pair.id)) return;
    if (pair.sourceGroupId && pair.sourceGroupId !== "legacy:unassigned") {
      sources.add(pair.sourceGroupId);
      if (accepted.get(pair.id)) judgedSources.add(pair.sourceGroupId);
    }
    const reasons = flags.get(pair.id);
    if (reasons) issues.push({ id: pair.id, number: i + 1, reasons });
  });
  return { ...counts, sources: sources.size, judgedSources: judgedSources.size, issues };
}
