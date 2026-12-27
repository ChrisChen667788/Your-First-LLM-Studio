import { choiceTasks, type ChoiceTask } from "./choice-review";
import { hasCompletedReview } from "./decision-insights";
import { isPrivateReturnTask, returnTaskKey } from "./return-material";
import { dispatchManifest } from "./upgrade-planner";
import { sameUpgradeScope } from "./upgrade-regression-types";
import {
  prepareUpgradeReview, scenarioPolicy, type UpgradeDecisionSettings as Criteria,
  type UpgradeReportInput, type UpgradeScenarioReport as Scene, type UpgradeVerdict,
} from "./upgrade-report";
import { countsForDecision } from "./upgrade-score-breakdown";
import { reportInput, type UpgradeDetail, type UpgradeSession } from "./upgrade-session";

type Log = UpgradeReportInput["log"];
export type ActiveReturn = {session:UpgradeSession;input:UpgradeReportInput;scene:Scene};
type Snapshot = {session:UpgradeSession;log:Log};
export const returnIssues=["link","scope","unfinished","manifest","scene","blind","consent","anchor","unavailable"] as const;
export type ReturnIssue=typeof returnIssues[number];

export function canTrace(session:UpgradeSession, log:Log) {
  const link=session.plan.input.reuseOf;
  return !!link?.id && !!link.runId && !!session.plan.manifestDigest &&
    !!session.plan.input.pack.scope && !session.plan.input.supplementOf &&
    session.jobs.evaluation?.status==="completed" && !!log.runId && log.runId===session.jobs.evaluation.runId;
}
async function verified(snapshot:Snapshot) {
  const {session,log}=snapshot;
  const {jobs,plan,settings,policy,identities}=session;
  if(!session.id || !log.id || !log.runId || jobs.evaluation?.status!=="completed" || jobs.evaluation.retryable ||
    jobs.evaluation.runId!==log.runId || plan.input.supplementOf || plan.input.rounds!==plan.rounds ||
    plan.rounds!==log.runs || !Number.isInteger(plan.rounds) || plan.rounds<1 || plan.rounds>10 ||
    plan.input.mode!==plan.mode || plan.input.baselineId!==plan.baselineId ||
    plan.input.candidateId!==plan.candidateId || !plan.selected.length || plan.selected.length>256 ||
    plan.totalCalls!==plan.selected.length*plan.rounds*2 ||
    new Set(plan.selected.map(t=>t.caseId)).size!==plan.selected.length) return "unfinished";
  const text=dispatchManifest(plan,settings,policy,identities.map(i=>i.variantKey));
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  const digest=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");
  return digest===plan.manifestDigest ? null : "manifest";
}

export const policyGroups = {
  evidence:["minSources","requireHoldout"],
  gates:["criticalGate","maxLatencyMs","maxMemoryGiB"],
  quality:["minimumQuality","maxQualityLoss"],
  weighting:["qualityWeight","latencyWeight","latencyStepMs"],
  improvement:["minGain"],
} as const;
export type PolicyGroup=keyof typeof policyGroups;
export type Setting=keyof Criteria;
export const settings=Object.values(policyGroups).flat();

function point(scene:Scene) {
  return {verdict:scene.verdict,score:scene.score,sources:scene.sources,
    gaps:scene.gaps.length,scored:scene.scoredPairs,
    hard:scene.rows.filter(row=>row.candidateHard).length};
}
export function difference(old:UpgradeVerdict,previousUnderNew:UpgradeVerdict,currentUnderOld:UpgradeVerdict,now:UpgradeVerdict) {
  if([old,previousUnderNew,currentUnderOld,now].includes("insufficient")) return "unproven";
  const policy=previousUnderNew!==old || currentUnderOld!==now;
  const run=old!==currentUnderOld || previousUnderNew!==now;
  if(old===now) return policy||run ? "masked" : "unchanged";
  if(policy && run) return "mixed";
  return policy ? "policy" : "run";
}

function prepare(snapshot:Snapshot,name:string) {
  const {session,log}=snapshot;
  if(!session.plan.selected.some(t=>t.scenario===name && isPrivateReturnTask(t))) return null;
  const input=reportInput(session,log);
  const prepared=prepareUpgradeReview(input);
  const pairs=new Map(prepared.pairs.filter(p=>p.scenario===name).map(p=>[p.id,p]));
  const votes=new Map(session.votes.map(v=>[v.pairId,v]));
  const blind=Array.from(pairs.values()).filter(p=>p.preference);
  const reviewed=blind.every(p=>hasCompletedReview(p,votes.get(p.id))) && votes.size===session.votes.length;
  const criteria=scenarioPolicy(session.policy,name);
  const scene=prepared.preview(name,criteria,session.votes);
  const tasks=choiceTasks({scene,criteria,pairs,runs:input.runs});
  const privateRows=tasks.flatMap(t=>{
    const pair=pairs.get(t.row.pairId);
    if(!pair || !isPrivateReturnTask(pair)) return [];
    const safe=t.aligned && t.points.every(p=>pairs.get(p.row.pairId)?.sameCase);
    return [{task:t,pair,safe,key:returnTaskKey(pair),body:returnTaskKey({...pair,jsonRule:undefined})}];
  });
  return {name,session,prepared,scene,criteria,reviewed,manual:blind.length>0,privateRows};
}
type Run=NonNullable<ReturnType<typeof prepare>>;
type PrivateRow=Run["privateRows"][number];
function index(rows:PrivateRow[],field:"body"|"key") {
  const map=new Map<string,PrivateRow|null>();
  for(const row of rows) map.set(row[field],map.has(row[field]) ? null : row);
  return map;
}
function exposure(row:PrivateRow,policy:Criteria) {
  if(!row.safe) return "unknown" as const;
  if(row.pair.regressionId) return "regression" as const;
  if(row.pair.seen) return "seen" as const;
  return countsForDecision(row.pair,policy.requireHoldout) ? "scored" as const : "outside" as const;
}

export const rowFilters=["all","uncertain","hard","score","coverage","rule","added","common","priority"] as const;
export type RowFilter=typeof rowFilters[number];
function matchTasks(before:Run,after:Run,projection:Scene|null) {
  const a=index(before.privateRows,"key"),b=index(after.privateRows,"key");
  const prev=index(before.privateRows,"body"),next=index(after.privateRows,"body");
  const projected=new Map(projection?.rows.map(r=>[r.pairId,r]));
  const mentioned=new Set(after.scene.decidingIds);
  const linked=new Set<number>();
  const rows=after.privateRows.map(row=>{
    const {task:t}=row;
    const exact=a.get(row.key);
    const changed=prev.get(row.body);
    const ambiguous=exact===null || b.get(row.key)===null ||
      (!exact && (changed===null || next.get(row.body)===null));
    const ancestor=ambiguous || !row.safe ? null : exact ?? changed;
    const paired=ancestor?.safe ? ancestor : null;
    if(paired) linked.add(paired.task.ordinal);
    const kind=!row.safe || ambiguous || (ancestor && !paired) ? "uncertain" as const :
      exact?"common" as const : paired?"rule" as const:"added" as const;
    const was=paired ? exposure(paired,before.criteria) : null;
    const now=exposure(row,after.criteria);
    const excluded=!!projection && exposure(row,before.criteria)!==now;
    const gate=t.points.find(({row:r})=>{
      const p=projected.get(r.pairId);
      return p && (p.baselineHard!==r.baselineHard || p.candidateHard!==r.candidateHard);
    });
    const score=t.points.find(({row:r})=>{
      const p=projected.get(r.pairId);
      return p && p.delta!==r.delta;
    });
    const focus=(t.pending || t.unknown ? t.notable : gate??score??t.notable).row;
    const priority=t.points.some(({row:r})=>mentioned.has(r.pairId));
    const uncertain=kind==="uncertain" || t.unknown || t.pending || t.reused;
    const coverage=excluded || (!!paired && was!==now);
    return {
      ordinal:t.ordinal,previous:paired?.task.ordinal??null,kind,was,now,coverage,excluded,
      hard:!!gate,score:!!score,priority,uncertain,critical:t.critical,
      criticalChanged:kind==="common" && paired?.task.critical!==t.critical,
      pairId:focus.pairId, round:focus.round,action:taskAction(t,kind,!!gate,coverage,!!score,priority),
    };
  });
  return {rows,previous:before.privateRows.length,unmatched:before.privateRows.length-linked.size};
}

function taskAction(t:ChoiceTask,kind:string,gate:boolean,coverage:boolean,score:boolean,priority:boolean):
  "dispatch"|"verify"|"rubric"|"limit"|"scope"|"answer"|"none" {
  if(t.pending) return "dispatch";
  if(t.unknown || t.reused || kind==="uncertain") return "verify";
  if(kind==="rule") return "rubric";
  if(gate || t.hard) return "limit";
  if(coverage) return "scope";
  if(score || priority || t.failed) return "answer";
  return "none";
}
export type ReturnRow=ReturnType<typeof matchTasks>["rows"][number];
export function filterReturnRows(rows:ReturnRow[],filter:RowFilter) {
  return rows.filter(row=>filter==="all" || (filter==="common" || filter==="added" || filter==="rule" ?
    row.kind===filter : row[filter]));
}
const order=["dispatch","verify","rubric","limit","scope","answer"];
export function nextReturnRows(rows:ReturnRow[]) {
  return rows.filter(r=>r.action!=="none").sort((x,y)=>order.indexOf(x.action)-order.indexOf(y.action)||x.ordinal-y.ordinal);
}
function replay(run:Run,criteria:Criteria) {
  return run.prepared.preview(run.name,criteria,run.session.votes);
}
function config(before:UpgradeSession,after:UpgradeSession) {
  const changed=(["changeKind","thinkingMode","maxTokens","contextWindow"] as const)
    .filter(k=>before.settings[k]!==after.settings[k]);
  const signature=(s:UpgradeSession,i:number)=>JSON.stringify([
    i===0?s.plan.baselineId:s.plan.candidateId,s.identities[i].variantKey]);
  const current=signature(after,0);
  return {changed,
    baseline:!after.baselineChanged && before.plan.candidateId===after.plan.baselineId && signature(before,1)===current ?
      "promoted" as const : signature(before,0)===current && !after.baselineChanged?"same" as const:"changed" as const,
    candidate:signature(before,1)!==signature(after,1),
    rounds:before.plan.rounds!==after.plan.rounds,mode:before.plan.mode!==after.plan.mode,
  };
}
function trialGroups(before:Run,after:Run,changes:Setting[]) {
  return (Object.keys(policyGroups) as PolicyGroup[]).flatMap(key=>{
    const fields=policyGroups[key];
    if(!fields.some(name=>changes.includes(name))) return [];
    const subset=Object.fromEntries(fields.map(name=>[name,before.criteria[name]]));
    const result=replay(after,{...after.criteria,...subset});
    return [{key,result:point(result),altered:after.scene.verdict!==result.verdict}];
  });
}

function comparison(before:Run,after:Run) {
  const locked=before.criteria.decisionScope==="confirmation" || after.criteria.decisionScope==="confirmation";
  const changed:Setting[]=[...settings,"decisionScope" as const].filter(k=>before.criteria[k]!==after.criteria[k]);
  const currentUnderOld=locked ? null : replay(after,before.criteria);
  const previousUnderNew=locked ? null : replay(before,after.criteria);
  const pattern=currentUnderOld && previousUnderNew ? difference(before.scene.verdict,previousUnderNew.verdict,
    currentUnderOld.verdict,after.scene.verdict) : "locked";
  return {
    pattern,config:config(before.session,after.session),
    before:point(before.scene),now:point(after.scene),
    previousUnderNew:previousUnderNew && point(previousUnderNew),
    currentUnderOld:currentUnderOld && point(currentUnderOld),
    differences:changed.map(key=>({key,from:before.criteria[key],to:after.criteria[key]})),
    trials:locked?[]:trialGroups(before,after,changed),
    tasks:matchTasks(before,after,currentUnderOld),
    needed:Math.max(0,after.criteria.minSources-after.scene.sources),
  };
}
export type DecisionReturn=ReturnType<typeof comparison>;
export type ReadDecision={issue:ReturnIssue}|{result:DecisionReturn};

export async function checkDecisionReturn(active:ActiveReturn,detail:UpgradeDetail,revealPrevious=false):Promise<ReadDecision> {
  try {
    const {session,input,scene}=active;
    const link=session.plan.input.reuseOf,prior=detail.session,log=detail.evaluation;
    if(!link || !log || prior.id!==link.id || prior.jobs.evaluation?.runId!==link.runId ||
      log.runId!==link.runId || prior.id===session.id || log.id===input.log.id || log.runId===input.log.runId) return {issue:"link"};
    const old=prior.plan.input.pack.scope,current=session.plan.input.pack.scope;
    if(!old?.projectId || !old.lineageId || !sameUpgradeScope(old,current)) return {issue:"scope"};
    const left={session:prior,log},right={session,log:input.log};
    const [first,second]=await Promise.all([verified(left),verified(right)]);
    if(first || second) return {issue:first??second!};
    const before=prepare(left,scene.scenario),after=prepare(right,scene.scenario);
    if(!before || !after) return {issue:"scene"};
    if(!before.reviewed || !after.reviewed) return {issue:"blind"};
    if(before.manual && !revealPrevious) return {issue:"consent"};
    // The panel can sit beside a draft policy. Never compare a different
    // projection or stale set of votes to the current on-screen result.
    if(JSON.stringify(after.scene)!==JSON.stringify(scene)) return {issue:"anchor"};
    return {result:comparison(before,after)};
  } catch {return {issue:"unavailable"};}
}
