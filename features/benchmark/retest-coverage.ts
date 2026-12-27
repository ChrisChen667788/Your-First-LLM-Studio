import { returnTaskKey } from "./return-material";
import { callState, ruleGrade, sides } from "./upgrade-accounting";
import type { UpgradeCase, UpgradePlan } from "./upgrade-planner";
import { sameUpgradeScope } from "./upgrade-regression-types";
import { outputAvailable, type UpgradeDecisionRow, type UpgradePair } from "./upgrade-report";

export type CoverageChange = "ambiguous" | "changed" | "outside" | "removed" | "ordinary";

// Compare the last *selected* tasks with the new sample. Worksheet edits
// alone cannot show losses due to a different budget, seed or retired case.
export function retestCoverage(before: UpgradePlan, after: UpgradePlan) {
  if (!sameUpgradeScope(before.input.pack.scope, after.input.pack.scope)) return null;
  const tally = (items: UpgradeCase[]) => {
    const counts = new Map<string, number>();
    for (const row of items) {
      const k = returnTaskKey(row);
      counts.set(k,(counts.get(k) ?? 0)+1);
    }
    return counts;
  };
  const previous = tally(before.selected);
  const present = tally(after.population);
  const sampled = tally(after.selected);
  const selected = new Map(after.selected.map(row => [returnTaskKey(row), row]));
  const pool = new Set(after.population.map(returnTaskKey));
  const ids = new Set(after.population.map(row => row.caseId));
  const changes: { row: UpgradeCase; reason: CoverageChange }[] = [];
  let retained = 0, retainedFailures = 0, priorFailures = 0;
  for (const row of before.selected) {
    const key = returnTaskKey(row);
    if (row.regressionId) priorFailures++;
    const next = selected.get(key);
    if (previous.get(key)! > 1 || (present.get(key) ?? 0)>1 || (sampled.get(key) ?? 0)>1) {
      changes.push({row, reason:"ambiguous"});
    } else if (!next) {
      const reason = pool.has(key) ? "outside" : ids.has(row.caseId) ? "changed" : "removed";
      changes.push({row, reason});
    } else {
      retained++;
      if (row.regressionId && next.regressionId) retainedFailures++;
      if (row.regressionId && !next.regressionId) changes.push({row, reason: "ordinary"});
    }
  }
  const added = after.selected.filter(row => !previous.has(returnTaskKey(row)));
  const fromOutside = added.filter(row => !row.regressionId && !row.previousRun);
  return { previous: before.selected.length, retained, priorFailures, retainedFailures, changes, added,
    newToSample: fromOutside.length, extraCalls: added.length * after.rounds * 2,
    omittedFailures: changes.filter(c => c.row.regressionId).length,
  };
}

export const retestStates = ["worse", "miss", "mixed", "unknown", "human", "gain", "both"] as const;
export type RetestState = typeof retestStates[number];

export function transitionOf(previous: number, previousRuns: number, current: number, currentRuns: number) {
  if ((previous > 0 && previous < previousRuns) || (current > 0 && current < currentRuns)) return "variable";
  return previous > 0 ? (current > 0 ? "still-pass" : "relapsed") : (current > 0 ? "recovered" : "still-wrong");
}

export const reviewIssues = ["dispatch","incomplete","truncated","failed","grading","conflict","checkpoint"] as const;
export type ReviewIssue = typeof reviewIssues[number];
type RetestRound = { id: string; round: number; state: RetestState; issue?: ReviewIssue };

function unresolvedReason(pair: UpgradePair): ReviewIssue {
  const states = sides.map(side=>callState(pair[side]));
  if (states.includes("unknown")) return "dispatch";
  if (states.includes("missing") || states.includes("skipped")) return "incomplete";
  if (sides.some(side=>pair[side]?.outputTruncated)) return "truncated";
  if (states.some(x=>x !== "completed" && x !== "reused")) return "failed";
  if (sides.some(side=>ruleGrade(pair,side)==="unverified")) return "grading";
  return "conflict";
}
export type RetestTask = {
  sourceGroupId: string; critical: boolean; issues: ReviewIssue[];
  caseId: string; prompt: string; state: RetestState; passed: number; checked: number; rounds: RetestRound[];
};

export function verifiedRetestRound(pair: UpgradePair): Exclude<RetestState, "mixed"> {
  // Preferences are kept blind. Never infer factual correctness from a vote,
  // a speed advantage, a skipped generation, or one verified side alone.
  if (pair.preference) return "human";
  if (!pair.sameCase || pair.problems.length ||
      sides.some(side => !["completed", "reused"].includes(callState(pair[side])) ||
        !outputAvailable(pair[side]) || ruleGrade(pair, side) === "unverified")) return "unknown";
  const passed = ruleGrade(pair, "candidate") === "pass";
  return ruleGrade(pair, "baseline") === "pass" ? (passed ? "both" : "worse") : (passed ? "gain" : "miss");
}

const expectedOutcome = { both: "tied", worse: "regressed", gain: "improved", miss: "both-failed" };
function roundStatus(row: UpgradeDecisionRow, pair: UpgradePair): RetestState {
  const verified = verifiedRetestRound(pair);
  if (verified === "human" || verified === "unknown") return verified;
  // A stored decision row is a pointer, not a substitute for the grades.
  if (row.pairId !== pair.id || row.caseId !== pair.caseId || row.round !== pair.round ||
      row.prompt !== pair.prompt || row.sourceGroupId !== pair.sourceGroupId ||
      row.outcome !== expectedOutcome[verified]) return "unknown";
  return verified;
}

// Count one item per case, not per round or per originating model. A
// known regression remains visible even if another round never finished.
export function retestBreakdown(rows: UpgradeDecisionRow[], pairs: Map<string, UpgradePair>, planned: number) {
  const grouped = new Map<string, RetestTask>();
  for (const row of rows) {
    const pair = pairs.get(row.pairId);
    if (!pair?.regressionId) continue;
    const item: RetestTask = grouped.get(pair.caseId) ?? {
      caseId: pair.caseId, sourceGroupId:pair.sourceGroupId, critical:pair.critical, issues:[], prompt: pair.prompt, state: "unknown", passed: 0, checked: 0, rounds: [],
    };
    const state = roundStatus(row, pair);
    const duplicate = item.rounds.find(r => r.round === pair.round);
    if (duplicate) {
      duplicate.state = pair.preference || duplicate.state === "human" ? "human" : "unknown";
      duplicate.issue = "conflict";
    } else {
      const issue = state === "unknown" ? unresolvedReason(pair) :
        sides.some(side=>pair[side]?.resumedFromCheckpoint) ? "checkpoint" : undefined;
      item.rounds.push({ id: pair.id, round: pair.round, state, ...(issue && {issue}) });
    }
    if (pair.prompt !== item.prompt || pair.sourceGroupId !== item.sourceGroupId) item.issues.push("conflict");
    grouped.set(pair.caseId, item);
  }
  const items = [...grouped.values()];
  const counts = Object.fromEntries(retestStates.map(key => [key, 0])) as Record<RetestState, number>;
  for (const item of items) {
    item.rounds.sort((a, b) => a.round - b.round);
    const malformed = item.issues.includes("conflict") || item.rounds.some(r => !Number.isInteger(r.round) || r.round < 1 || r.round > planned);
    const blind = item.rounds.some(r => r.state === "human");
    for (const round of item.rounds) {
      if (blind) { round.state = "human"; delete round.issue; }
      else if (malformed) { round.state = "unknown"; round.issue="conflict"; }
      if (round.state === "gain" || round.state === "both") item.passed++;
      if (round.state !== "unknown" && round.state !== "human") item.checked++;
    }
    item.issues = blind ? [] : [...new Set(item.rounds.flatMap(round=>round.issue?[round.issue]:[]))];
    if (!blind && item.rounds.length < planned && !item.issues.includes("incomplete")) item.issues.push("incomplete");
    const states = new Set(item.rounds.map(row => row.state));
    if (states.has("human")) item.state = "human";
    else if (states.has("worse")) item.state = "worse";
    else if (states.has("miss")) item.state = item.passed ? "mixed" : "miss";
    else if (item.checked === planned && planned > 0 && item.rounds.length === planned &&
        item.rounds.every((round, i) => round.round === i + 1)) item.state = states.has("gain") ? "gain" : "both";
    counts[item.state]++;
  }
  items.sort((a,b) => retestStates.indexOf(a.state) - retestStates.indexOf(b.state));
  return {items, counts};
}
