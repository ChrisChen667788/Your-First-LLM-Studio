import {randomUUID} from "node:crypto";
import {strict as assert} from "node:assert";
import test from "node:test";
import {aggregateReceipt, auditBatch, inspectReceipts, verifiedSwitchVisits} from "../features/benchmark/return-audit";
import {makeFollowUp,withFeedback,attachInterruption} from "../features/benchmark/follow-up";
import {linkedRecord} from "../features/benchmark/return-evidence";
import type {FirstUseReceipt} from "../features/benchmark/first-use";
import {inspectReturnGroups} from "../features/benchmark/return-inspection";

const first=():FirstUseReceipt=>({
  schema:"studio.first-use.v1",participant:randomUUID(),attempt:"first",kind:"participant",
  seconds:[0,1,2,3],blockedAt:null,problem:"无",outcome:"还没判断",helped:false
});
const hash=(i:number)=>i.toString(16).padStart(64,"0");
const run=(n:number)=>({
  report:hash(n),job:hash(n+1),log:hash(n+2),current:hash(n+3),candidate:hash(n+4),pack:hash(n+5),scope:hash(0)
});
const pair=(i:number)=>({before:run(i),after:run(i+10),common:3,coverage:{privateCommon:2,covered:1,required:2}});
async function review(...items:unknown[]){
  const entries=await inspectReceipts(items.map(item=>new File([typeof item==="string"?item:JSON.stringify(item)],"hidden-receipt.json")));
  const audit=auditBatch(entries);
  const groups=inspectReturnGroups(entries,audit);
  const issues=groups.flatMap(g=>"findings" in g?g.findings:[]);
  const reasons=issues.map(f=>f.reason);
  const people=groups.filter(g=>"advice" in g);
  assert.doesNotMatch(JSON.stringify(groups),/hidden-receipt|[\da-f]{8}-|[a-f0-9]{64}|participant|checksum|\.json/);
  if(audit.issues.size){
    assert.equal(audit.summary,null);
    assert.equal(people.length,0);
    assert.equal(aggregateReceipt(audit,true),null);
    assert.equal(verifiedSwitchVisits(audit,true),null);
  }
  return {groups,people,audit,issues,reasons};
}

test("reports, jobs and logs join transitive collisions without merging unrelated stops",async()=>{
  const a=pair(10),b=pair(30),c=pair(50);
  b.before.report=a.after.report;
  b.after.log=c.before.log;
  c.after.job=b.before.job;
  const own=first();
  const raw=await Promise.all([linkedRecord({first:own,pair:a},"self"),linkedRecord({first:first(),pair:b},"self"),
    linkedRecord({first:first(),pair:c},"self")]);
  const {issues,groups}=await review(raw[0],own,raw[1],"",raw[2],"[]","{");
  assert.deepEqual(groups.map(g=>g.files),[[1,2,3,5],[4],[6],[7]]);
  assert.deepEqual(issues.find(i=>i.reason==="report")?.files,[1,3]);
  for(const key of ["log","job"])assert.deepEqual(issues.find(i=>i.reason===key)?.files,[3,5]);
  assert.deepEqual(issues.slice(-3).map(i=>i.reason),["size","invalid","json"]);
});

test("first comparison differences point to steps, assistance, blocking, scope and result",async()=>{
  const start=first();
  const {groups,reasons}=await review(start,{...start,helped:true,kind:"internal",seconds:[0,1,2,5],
    blockedAt:1,problem:"其他",outcome:"能说明缺口"},{...start,attempt:"retest",seconds:[0]});
  assert.equal(groups.length,1);
  assert.deepEqual(reasons,["kind","timing","help","block","outcome"]);
});

test("responses, annotations and interruptions disclose separate mismatch reasons and file numbers",async()=>{
  const start=first();
  const a=makeFollowUp(start,"self");
  const {issues}=await review(start,attachInterruption(withFeedback(a,"confirmed"),{cause:"pressure",retries:2}),
    attachInterruption(withFeedback(a,"changed"),{cause:"other",retries:1}),makeFollowUp(start,"assisted"));
  assert.deepEqual(issues,[
    {reason:"reply",files:[2,3,4]},{reason:"feedback",files:[2,3]},
    {reason:"cause",files:[2,3]},{reason:"retries",files:[2,3]}
  ]);
});

test("pinpoint before, after, coverage and contradictions instead of trusting the latest receipt",async()=>{
  const start=first(), initial=pair(4);
  const a=await linkedRecord({first:start,pair:initial},null);
  for(const field of ["before","after","coverage"] as const){
    const other=pair(4);
    if(field==="coverage")other.coverage.required=3;
    else other[field].job=hash(85);
    const b=await linkedRecord({first:start,pair:other},null);
    assert.deepEqual((await review(a,b)).reasons,[field]);
  }
  for(const answer of ["none","lost","declined"] as const)
    assert.deepEqual((await review(a,makeFollowUp(start,answer))).reasons,["denial"]);
});

test("a participant's decision flag is distinct from their reply and choice of sample",async()=>{
  const proof=await linkedRecord({first:first(),pair:pair(35)},"self");
  assert.equal(proof.schema,"studio.follow-up.v4");
  // Exercise the post-validation presentation layer only. Never serialize fabricated consent.
  const entries=[{index:1,record:proof},{index:2,record:{...proof,decision:{final:true as const,sample:false}}}];
  const audit=auditBatch(entries);
  const groups=inspectReturnGroups(entries,audit);
  assert.equal(audit.summary,null);
  assert.deepEqual(groups,[{kind:"fix",files:[1,2],findings:[{reason:"consent",files:[1,2]}]}]);
});

test("answers and proof from different files pair without double counting copies",async()=>{
  const start=first(), reply=makeFollowUp(start,"reminded");
  const proof=await linkedRecord({first:start,pair:pair(31)},null);
  const {people,groups,audit}=await review(reply,proof,reply,start,reply);
  assert.deepEqual(groups.find(g=>g.kind==="copy")?.files,[1,3,5]);
  assert.equal(people.length,1);
  assert.deepEqual(people[0],{kind:"gap",files:[1,2,4],first:4,answer:1,evidence:2,verify:1,
    advice:"missing",coverage:{covered:1,required:2,privateCommon:2}});
  assert.equal(audit.summary?.opportunities,1);
  assert.equal(aggregateReceipt(audit,true),null);
  assert.equal(verifiedSwitchVisits(audit,true),null);
});

test("proof gaps, incomplete initial comparisons, absence, proxy runs and lost contact remain distinct",async()=>{
  const item=pair(1); item.coverage.required=item.coverage.covered=0;
  const legacy=pair(35);
  const {people,audit}=await review(
    {...first(),seconds:[0]},first(),await linkedRecord({first:first(),pair:pair(61)},null),
    makeFollowUp(first(),"none"),makeFollowUp(first(),"lost"),makeFollowUp(first(),"assisted"),makeFollowUp(first(),"declined"),
    makeFollowUp(first(),"self"),await linkedRecord({first:first(),pair:item},"reminded"),
    await linkedRecord({first:first(),pair:{...legacy,coverage:undefined,before:{...legacy.before,scope:undefined},
      after:{...legacy.after,scope:undefined,pack:legacy.before.pack}}},"self"),
    {...first(),kind:"internal"},{...first(),attempt:"retest"});
  assert.deepEqual(people.map(p=>p.advice),["unfinished","unanswered","noOrigin","none","lost","assisted","declined","noProof","decision","legacy"]);
  assert.deepEqual(people.filter(p=>p.kind==="excluded").map(p=>p.first),[4,5]);
  assert.deepEqual(people.flatMap(p=>p.verify?[p.verify]:[]),[6,7,8,9,10]);
  assert.equal(people[8].coverage?.required,0);
  assert.equal(people[9].coverage,undefined);
  assert.equal(audit.summary?.opportunities,5);
  assert.equal(aggregateReceipt(audit,false),null);
  const exported=JSON.stringify(aggregateReceipt(audit,true));
  assert.doesNotMatch(exported,/findings|advice|files|verify|privateCommon|checksum/);
});

test("100 repeated files create a single duplicate group and one opportunity",async()=>{
  const {groups,audit}=await review(...Array(100).fill(makeFollowUp(first(),"self")));
  assert.equal(groups.length,2);
  assert.equal(groups.find(g=>g.kind==="copy")?.files.length,100);
  assert.equal(audit.summary?.opportunities,1);
});
