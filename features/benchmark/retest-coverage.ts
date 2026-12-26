import { returnTaskKey } from "./return-material";
import { callState, ruleGrade, sides } from "./upgrade-accounting";
import type { UpgradeCase, UpgradePlan } from "./upgrade-planner";
import { sameUpgradeScope } from "./upgrade-regression-types";
import { outputAvailable, type UpgradeDecisionRow, type UpgradePair } from "./upgrade-report";

type CoverageChange = "changed" | "outside" | "removed" | "ordinary";

// Compare the last *selected* tasks with the new sample. Worksheet edits
// alone cannot show losses due to a different budget, seed or retired case.
export function retestCoverage(before: UpgradePlan, after: UpgradePlan) {
  if (!sameUpgradeScope(before.input.pack.scope, after.input.pack.scope)) return null;
  const previous = new Map(before.selected.map(row => [returnTaskKey(row), row]));
  const selected = new Map(after.selected.map(row => [returnTaskKey(row), row]));
  const pool = new Set(after.population.map(returnTaskKey));
  const ids = new Set(after.population.map(row => row.caseId));
  const changes: { row: UpgradeCase; reason: CoverageChange }[] = [];
  let retained = 0, retainedFailures = 0, priorFailures = 0;
  for (const [key, row] of previous) {
    if (row.regressionId) priorFailures++;
    const next = selected.get(key);
    if (!next) {
      const reason = pool.has(key) ? "outside" : ids.has(row.caseId) ? "changed" : "removed";
      changes.push({row, reason});
    } else {
      retained++;
      if (row.regressionId && next.regressionId) retainedFailures++;
      if (row.regressionId && !next.regressionId) changes.push({row, reason: "ordinary"});
    }
  }
  return { previous: previous.size, retained, priorFailures, retainedFailures, changes };
}

export const retestStates = ["worse", "miss", "mixed", "unknown", "human", "gain", "both"] as const;
export type RetestState = typeof retestStates[number];

export function transitionOf(previous: number, previousRuns: number, current: number, currentRuns: number) {
  if ((previous > 0 && previous < previousRuns) || (current > 0 && current < currentRuns)) return "variable";
  return previous > 0 ? (current > 0 ? "still-pass" : "relapsed") : (current > 0 ? "recovered" : "still-wrong");
}

type RetestRound = { id: string; round: number; state: RetestState };
export type RetestTask = {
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
      caseId: pair.caseId, prompt: pair.prompt, state: "unknown", passed: 0, checked: 0, rounds: [],
    };
    const state = roundStatus(row, pair);
    const duplicate = item.rounds.find(r => r.round === pair.round);
    if (duplicate) duplicate.state = pair.preference || duplicate.state === "human" ? "human" : "unknown";
    else item.rounds.push({ id: pair.id, round: pair.round, state });
    grouped.set(pair.caseId, item);
  }
  const items = [...grouped.values()];
  const counts = Object.fromEntries(retestStates.map(key => [key, 0])) as Record<RetestState, number>;
  for (const item of items) {
    item.rounds.sort((a, b) => a.round - b.round);
    const malformed = item.rounds.some(r => !Number.isInteger(r.round) || r.round < 1 || r.round > planned);
    const blind = item.rounds.some(r => r.state === "human");
    for (const round of item.rounds) {
      if (blind) round.state = "human";
      else if (malformed) round.state = "unknown";
      if (round.state === "gain" || round.state === "both") item.passed++;
      if (round.state !== "unknown" && round.state !== "human") item.checked++;
    }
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
