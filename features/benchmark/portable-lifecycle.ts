import { assessHistory, type HistoryRound } from "./portable-history";
import type { PortableObservation } from "./portable-types";
import type { ReturningPlan } from "./portable-reminders";

// These are private review notes. Never use them to change coverage or scores.
export type ReviewState = { deferred: boolean; keep: boolean; archived: boolean; resolved: number | null };
export type Lifecycle = Record<string, ReviewState>;
export const emptyReview: ReviewState = { deferred: false, keep: false, archived: false, resolved: null };
export const tracked = (s: ReviewState) => s.deferred || s.keep || s.archived || s.resolved !== null;

export function changeReview(lifecycle: Lifecycle, id: string, state: ReviewState) {
  const next = { ...lifecycle };
  if (tracked(state)) next[id] = state;
  else delete next[id];
  return next;
}

// A note names a round of B. This is not an independent paired comparison.
// Only the frozen personal verdict on a complete, identified, non-cached
// answer is eligible. A repair preview is never part of the input history.
function verifiedCandidate(round: HistoryRound) {
  const slot = round.B;
  if (!slot.backed || slot.path.issue || !slot.answer?.reply.model) return;
  return slot.answer.verdict;
}

export function rollbackLifecycle(plan: ReturningPlan, lifecycle: Lifecycle, rows: readonly PortableObservation[]) {
  let next = lifecycle;
  for (const { task, rounds } of assessHistory(plan, rows).tasks) {
    const state = lifecycle[task.id];
    const saved = plan.reminders?.lifecycle?.[task.id]?.resolved ?? null;
    if (state?.resolved == null || state.resolved === saved) continue;
    if (!rounds.some((r) => r.round === state.resolved && verifiedCandidate(r) === "pass"))
      next = changeReview(next, task.id, { ...state, resolved: saved });
  }
  return next;
}

export function reviewItems(plan: ReturningPlan, lifecycle: Lifecycle, rows: readonly PortableObservation[]) {
  return assessHistory(plan, rows).tasks.map(({ task, rounds }) => {
    const state = lifecycle[task.id] ?? emptyReview;
    // Round numbering restarts with a new candidate. A saved round is a
    // historical annotation, never used as this session's starting number.
    const latest = rounds.findLast((r) => r.B.entries.length > 0);
    const verdict = latest && verifiedCandidate(latest);
    const prior = plan.reminders?.lifecycle?.[task.id]?.resolved;
    const changed = plan.reminders?.changed.includes(task.line) ?? false;
    const recurred =
      !changed &&
      state.resolved !== null &&
      verdict === "fail" &&
      (prior === state.resolved || (latest && latest.round > state.resolved)) === true;
    return { task, state, changed, recurred, eligible: verdict === "pass" ? latest?.round : undefined };
  });
}

export function orderReview(items: ReturnType<typeof reviewItems>, plan: ReturningPlan, pending: string[]) {
  function rank({ task, recurred, state }: (typeof items)[number]) {
    if (state.archived) return 6;
    if (recurred) return 0;
    if (state.deferred) return 5;
    if (state.keep) return 1;
    if (plan.reminders?.notes[task.id]) return 2;
    if (pending.includes(task.id)) return 3;
    return 4;
  }
  return [...items].sort((a, b) => rank(a) - rank(b) || a.task.line - b.task.line);
}
