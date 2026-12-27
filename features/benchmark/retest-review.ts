import type { CandidateTransition } from "./retest-history";
import { reviewIssues, retestStates, type RetestTask, type ReviewIssue } from "./retest-coverage";

export type ReviewMode = "all" | "wrong" | "mixed" | "gaps" | "required" | "recurring" | "flagged" | "unread";
export type ReviewOrder = "risk" | "misses" | "identifier" | "first-miss";
export type ReviewOptions = { mode: ReviewMode; order: ReviewOrder; issue: ReviewIssue | "all"; hidePrompts: boolean };
export const reviewDefaults: ReviewOptions = { mode:"all",order:"risk",issue:"all",hidePrompts:false };

export function wrongRound(task: RetestTask) {
  return task.rounds.find(round=>round.state==="worse" || round.state==="miss");
}

export function triage(task: RetestTask, runs: number) {
  const missed = task.checked - task.passed;
  const blind = task.state==="human";
  return {
    wrong: missed>0,
    missed, mixed:missed>0 && task.passed>0,
    gaps: !blind && (task.checked<runs || task.issues.length>0),
    required: task.critical && !blind && (missed>0 || task.checked<runs),
    manual: blind,
    first:wrongRound(task)?.round ?? Number.POSITIVE_INFINITY,
  };
}

export function reviewMatches(items: RetestTask[], runs:number, options: ReviewOptions,
  marked: Set<string>, checked: Set<string>, history?: Map<string,CandidateTransition>) {
  const matched = items.filter(task=>{
    if (options.issue!=="all" && !task.issues.includes(options.issue)) return false;
    if (options.mode==="all") return true;
    if (options.mode==="flagged") return marked.has(task.caseId);
    if (options.mode==="unread") return marked.has(task.caseId) && !checked.has(task.caseId);
    if (options.mode==="recurring") return history?.get(task.caseId)?.state==="still-wrong";
    return triage(task,runs)[options.mode];
  });
  if (options.order==="risk") return matched;
  const byId = new Intl.Collator("en",{numeric:true});
  return matched.sort((left,right)=>{
    if (options.order==="identifier") return byId.compare(left.caseId,right.caseId);
    const a=triage(left,runs), b=triage(right,runs);
    if (options.order==="misses") return b.missed - a.missed;
    return a.first-b.first || b.missed-a.missed;
  });
}

type Change = CandidateTransition["state"];
const knownChanges: Change[] = ["relapsed","recovered","variable","still-pass","still-wrong"];
export function reviewDelta(items: RetestTask[], history: Map<string,CandidateTransition>) {
  let matched=0, fixed=0, persistent=0, relapsed=0, mixed=0, allPass=0;
  for (const task of items) {
    const state = history.get(task.caseId)?.state;
    if (!state || !knownChanges.includes(state) || task.state==="human") continue;
    matched++;
    if (state==="recovered") fixed++;
    if (state==="still-wrong") persistent++;
    if (state==="relapsed") relapsed++;
    if (state==="variable") mixed++;
    if (state==="still-pass") allPass++;
  }
  return {matched, fixed, persistent, relapsed, mixed, allPass, unmatched:items.length-matched};
}

// Only aggregates are allowed out of the view. Never include even case IDs,
// source names, model names, filtering text, answers, votes, or project labels.
export function reviewSummary(items: RetestTask[], runs: number, history?: Map<string,CandidateTransition>) {
  const totals = Object.fromEntries(retestStates.map(s=>[s,items.filter(t=>t.state===s).length]));
  const issues = Object.fromEntries(reviewIssues.map(s=>[s,items.filter(t=>t.issues.includes(s)).length]));
  const observed = items.filter(item=>item.state!=="human");
  return {
    format:"studio.retest-review.v1", selection:"visible-filter", tasks:items.length,
    sourceGroups: new Set(items.map(t=>t.sourceGroupId)).size,
    roundsPerTask: runs, statuses:totals, tasksByIssue:issues,
    scoredRounds:observed.reduce((n,item)=>n+item.checked,0),
    candidateMisses:observed.reduce((n,item)=>n+item.checked-item.passed,0),
    incompleteTasks:observed.filter(item=>item.checked<runs).length,
    ...(history && {previousCandidate:reviewDelta(items,history)}),
  };
}
