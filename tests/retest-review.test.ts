import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { candidateTransitions } from "@/features/benchmark/retest-history";
import { retestBreakdown, retestCoverage } from "@/features/benchmark/retest-coverage";
import { reviewDefaults, reviewMatches, reviewSummary, triage, wrongRound } from "@/features/benchmark/retest-review";
import { retestFixture, sealRetest } from "./fixtures/retest-history";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function fixture(blind=false){
  const input=upgradeReportFixture(6,blind,2);
  input.cases.forEach(task=>{task.regressionId=task.caseId;task.critical=true;});
  const [a,b]=input.log.results;
  for (const i of [0,1,2,5]) b.samples[i].passed=false;
  a.samples[0].passed=false;
  const rows=buildUpgradeReport(input,defaultUpgradePolicy(),[]).scenarios[0].rows;
  const pairs=new Map(buildUpgradePairs(input).map(pair=>[pair.id,pair]));
  const cases=(selected=rows)=>retestBreakdown(selected,pairs,2).items;
  return {rows,pairs,cases};
}

test("review distinguishes dispatch uncertainty, missing rounds, clipping, errors, grading and cached responses",()=>{
  const {cases,pairs,rows}=fixture();
  const item=rows[0];
  const candidate=pairs.get(item.pairId)!.candidate!;
  const base={...candidate};
  const byId=()=>cases().find(t=>t.caseId===item.caseId)!;
  for(const [update,key] of [
    [{dispatchUnknown:true},"dispatch"],
    [{outputTruncated:true},"truncated"],
    [{skipped:true},"incomplete"],
    [{ok:false,dispatched:true},"failed"],
    [{passed:undefined},"grading"],
    [{resumedFromCheckpoint:true},"checkpoint"],
  ] as const){
    const pair=pairs.get(item.pairId)!;
    pair.candidate={...base,...update};
    const task=byId();
    assert.deepEqual(task.issues,[key]);
    assert.deepEqual(reviewMatches(cases(),2,{...reviewDefaults,issue:key},new Set(),new Set()).map(t=>t.caseId),[task.caseId]);
    assert.ok(triage(task,2).gaps);
  }
  pairs.get(item.pairId)!.candidate=base;
  assert.deepEqual(cases([item])[0].issues,["incomplete"]);
  assert.deepEqual(cases([item,item])[0].issues,["conflict","incomplete"]);
});

test("prioritize every miss, mixed outcomes, required failures and the exact first missed round",()=>{
  const {cases}=fixture();
  const tasks=cases(), empty=new Set<string>();
  const misses=reviewMatches(tasks,2,{...reviewDefaults,order:"misses",mode:"wrong"},empty,empty);
  assert.equal(misses.length,3);
  assert.equal(misses[0].caseId,"case-0");
  assert.equal(reviewMatches(tasks,2,{...reviewDefaults,mode:"mixed"},empty,empty).length,2);
  assert.equal(reviewMatches(tasks,2,{...reviewDefaults,mode:"required"},empty,empty).length,3);
  const first=reviewMatches(tasks,2,{...reviewDefaults,order:"first-miss"},empty,empty);
  assert.deepEqual(first.slice(0,3).map(t=>wrongRound(t)?.round),[1,1,2]);
  const numeric=reviewMatches(tasks,2,{...reviewDefaults,order:"identifier"},empty,empty);
  assert.equal(numeric[0].caseId,"case-0");
  assert.ok(tasks!==numeric);
});

test("checklist only contains marked tasks, keeps repeated failures distinct from relapses and emits counts only",()=>{
  const tasks=fixture().cases();
  const marked=new Set(["case-1","case-2"]), checked=new Set(["case-1"]);
  const history=new Map(tasks.map((task,i)=>[task.caseId,{state:i===1?"relapsed" as const:"still-wrong" as const,previous:0,current:0}]));
  assert.deepEqual(reviewMatches(tasks,2,{...reviewDefaults,mode:"unread"},marked,checked).map(t=>t.caseId),["case-2"]);
  assert.equal(reviewMatches(tasks,2,{...reviewDefaults,mode:"flagged"},marked,checked).length,2);
  assert.equal(reviewMatches(tasks,2,{...reviewDefaults,mode:"recurring"},marked,checked,history).length,5);
  const data=reviewSummary(tasks,2,history);
  assert.equal(data.previousCandidate?.relapsed,1);
  assert.equal(data.scoredRounds,12);
  assert.equal(data.candidateMisses,4);
  assert.doesNotMatch(JSON.stringify(data),/prompt|case-|source-|回答|发票|题目|outputText/);
});

test("blind tasks never expose diagnostics, candidate misses or factual wins",()=>{
  const {cases,pairs}=fixture(true);
  for (const pair of pairs.values()) if (pair.candidate) pair.candidate.dispatchUnknown=true;
  const items=cases();
  assert.ok(items.length>0);
  assert.ok(items.every(item=>item.state==="human" && !item.issues.length));
  assert.equal(reviewSummary(items,2).scoredRounds,0);
  assert.equal(reviewSummary(items,2).candidateMisses,0);
  assert.equal(reviewMatches(items,2,{...reviewDefaults,mode:"gaps"},new Set(),new Set()).length,0);
});

test("paired comparison explains all incompatible settings, never revealing settings values, and rejects either cached side",()=>{
  const {prior,next}=retestFixture(3);
  Object.assign(next.session.settings,{contextWindow:12345,maxTokens:222,thinkingMode:"thinking",changeKind:"quantization"});
  sealRetest(next.session);
  const data=candidateTransitions(prior,next)!;
  assert.deepEqual(data.settingsChanged,["contextWindow","maxTokens","thinkingMode","changeKind"]);
  assert.ok(data.entries.every(x=>x?.state==="conditions"));
  assert.doesNotMatch(JSON.stringify(data.settingsChanged),/12345|222|quantization/);
  for(const side of [0,1]){
    const {prior,next}=retestFixture(1);
    prior.log.results[side].samples[0].resumedFromCheckpoint=true;
    assert.equal(candidateTransitions(prior,next)!.entries[0]!.state,"unverified");
  }
});

test("previous sample counts duplicates individually and estimates only newly selected calls",()=>{
  const {next}=retestFixture(3);
  const before=next.session.plan;
  const after=structuredClone(before);
  before.selected.push({...before.selected[0],caseId:"duplicate"});
  after.selected[1]={...after.selected[1],prompt:"another task"};
  after.population=after.selected;
  const result=retestCoverage(before,after)!;
  assert.equal(result.previous,4);
  assert.equal(result.retained,1);
  assert.equal(result.omittedFailures,3);
  assert.deepEqual(result.changes.map(c=>c.reason),["ambiguous","changed","ambiguous"]);
  assert.equal(result.added.length,1);
  assert.equal(result.extraCalls,4);
});
