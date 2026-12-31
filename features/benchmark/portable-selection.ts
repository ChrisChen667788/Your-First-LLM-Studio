import { makeBudget } from "./portable-scope";
import type { PortablePlan, PortableSide } from "./portable-types";
export function proposeSelection(
  plan: PortablePlan,
  selected: number[],
  suggestion: number[],
  merge: boolean,
  side: PortableSide | "both",
  limit: number,
) {
  const valid = new Set(plan.tasks.map((t) => t.line));
  if (
    !suggestion.length ||
    [...suggestion, ...selected].some((n) => !valid.has(n)) ||
    !Number.isSafeInteger(limit) ||
    limit < 1
  )
    return;
  const chosen = new Set(merge ? [...selected, ...suggestion] : suggestion);
  const lines = plan.tasks.filter((t) => chosen.has(t.line)).map((t) => t.line);
  const previous = makeBudget(plan, selected, side);
  const budget = makeBudget(plan, lines, side);
  return {
    lines,
    previous,
    budget,
    excess: Math.max(0, budget.total - limit),
    added: lines.filter((n) => !selected.includes(n)),
    removed: selected.filter((n) => !chosen.has(n)),
  };
}
