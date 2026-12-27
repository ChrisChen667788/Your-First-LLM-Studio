import { difference, type DecisionReturn, type ReturnRow } from "./decision-return";

// A fixed, non-executable aggregate. Only integers, booleans and null can cross
// this boundary. Never pass the original report or a loaded file to the saver.
export const summaryBytes=1024;
export const directions=["insufficient","retain","replace","both-fail"] as const;
export const directionsCount=directions.length;
export function makeDecisionSummary(r:DecisionReturn) {
  const count=(kind:ReturnRow["kind"])=>r.tasks.rows.filter(row=>row.kind===kind).length;
  const c=r.config;
  return {
    version:1 as const,
    previous:directions.indexOf(r.before.verdict),
    current:directions.indexOf(r.now.verdict),
    previousWithCurrent:r.previousUnderNew?directions.indexOf(r.previousUnderNew.verdict):null,
    currentWithPrevious:r.currentUnderOld?directions.indexOf(r.currentUnderOld.verdict):null,
    criteriaChanges:r.differences.length,
    conditionsChanged:c.baseline!=="same" || c.candidate || c.mode || c.rounds || c.changed.length>0,
    priorTasks:r.tasks.previous,priorUnmatched:r.tasks.unmatched,tasks:r.tasks.rows.length,
    common:count("common"),ruleChanged:count("rule"),added:count("added"),uncertain:count("uncertain"),
    needsReview:r.tasks.rows.filter(row=>row.action!=="none").length,
    sourceGap:r.needed,
  };
}
export type DecisionSummary=ReturnType<typeof makeDecisionSummary>;
export const summaryKeys=[
  "previous","current","previousWithCurrent","currentWithPrevious","criteriaChanges","conditionsChanged",
  "priorTasks","priorUnmatched","tasks","common","ruleChanged","added","uncertain","needsReview","sourceGap",
] as const;
export type SummaryKey=typeof summaryKeys[number];

export function summaryPattern(data:DecisionSummary) {
  const {previous,current,previousWithCurrent,currentWithPrevious}=data;
  return previousWithCurrent===null || currentWithPrevious===null ? "locked":
    difference(directions[previous],directions[previousWithCurrent],directions[currentWithPrevious],directions[current]);
}
export function compareDecisionSummaries(current:DecisionSummary,other:DecisionSummary) {
  const changed=summaryKeys.filter(k=>current[k]!==other[k]);
  const evidence=[current,other].some(s=>summaryPattern(s)==="unproven" || s.sourceGap>0 ||
    s.current===0 || s.previous===0);
  const conditions=current.conditionsChanged || other.conditionsChanged || current.criteriaChanges!==other.criteriaChanges;
  const locked=summaryPattern(current)==="locked" || summaryPattern(other)==="locked";
  const coverage=changed.some(key=>["priorTasks","tasks","common","ruleChanged","added","uncertain"].includes(key));
  return {changed,evidence,conditions,locked,coverage};
}

function bounded(value:unknown,max=256,min=0):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=min && value<=max;
}
export type SummaryIssue="size"|"format"|"version"|"inconsistent";
export type SummaryRead={issue:SummaryIssue}|{data:DecisionSummary};

export function readDecisionSummary(source:string):SummaryRead {
  if(!source.length || source.length>summaryBytes || new TextEncoder().encode(source).length>summaryBytes)
    return {issue:"size"};
  try {
    const raw=source.replace(/^\uFEFF/,"");
    const parsed:unknown=JSON.parse(raw);
    // Reject duplicate/escaped fields, rounded numbers, exponents and nested
    // payloads. Legal whitespace and reordered fields need not match our file.
    if(!parsed || typeof parsed!=="object" || Array.isArray(parsed) ||
      JSON.stringify(parsed)!==raw.replace(/[ \t\n\r]/g,"")) return {issue:"format"};
    const s=parsed as DecisionSummary;
    if(!Object.hasOwn(s,"version")) return {issue:"format"};
    if(s.version!==1) return {issue:"version"};
    if(Object.keys(s).length!==summaryKeys.length+1 || !summaryKeys.every(k=>Object.hasOwn(s,k)) ||
      !bounded(s.previous,directionsCount-1) || !bounded(s.current,directionsCount-1) ||
      (s.previousWithCurrent!==null && !bounded(s.previousWithCurrent,directionsCount-1)) ||
      (s.currentWithPrevious!==null && !bounded(s.currentWithPrevious,directionsCount-1)) ||
      !bounded(s.criteriaChanges,12) || typeof s.conditionsChanged!=="boolean" ||
      !bounded(s.priorTasks,256,1) || !bounded(s.tasks,256,1) || !bounded(s.sourceGap,10000) ||
      ![s.priorUnmatched,s.common,s.ruleChanged,s.added,s.uncertain,s.needsReview].every(n=>bounded(n)))
      return {issue:"format"};
    const locked=s.previousWithCurrent===null;
    if(locked!==(s.currentWithPrevious===null) ||
      (!locked && !s.criteriaChanges && (s.previous!==s.previousWithCurrent || s.current!==s.currentWithPrevious)) ||
      s.common+s.ruleChanged+s.added+s.uncertain!==s.tasks ||
      s.priorUnmatched+s.common+s.ruleChanged!==s.priorTasks ||
      s.needsReview>s.tasks || s.needsReview<s.uncertain+s.ruleChanged ||
      (s.sourceGap>0 && directions[s.current]==="replace")) return {issue:"inconsistent"};
    return {data:s};
  } catch { return {issue:"format"}; }
}

// A fresh projection is required for every download, even while a reference is open.
export function writeDecisionSummary(r:DecisionReturn) {
  const source=JSON.stringify(makeDecisionSummary(r),null,2);
  if("issue" in readDecisionSummary(source)) throw Error("summary");
  return source;
}
