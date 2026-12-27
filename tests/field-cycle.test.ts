import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {correctTime,markStep,resumeClock,timerLimit,timingProblem,undoStep,type TimedTrial} from "@/features/benchmark/first-timing";
import { type FirstUseReceipt, receiptSchema } from "@/features/benchmark/first-use";
import { aggregateReceipt, auditBatch, inspectReceipts } from "@/features/benchmark/return-audit";
import { fieldBreakdown } from "@/features/benchmark/field-review";
import { crosscheckTotals } from "@/features/benchmark/field-crosscheck";
import { makeFollowUp, withFeedback, type FollowUpResult } from "@/features/benchmark/follow-up";
import { linkedRecord, type ReturnMarker } from "@/features/benchmark/return-evidence";

function trial(overrides:Partial<FirstUseReceipt>={}): FirstUseReceipt {
  return {schema:"studio.first-use.v1",participant:randomUUID(),kind:"participant",attempt:"first",
    seconds:[0,9,15,28],blockedAt:null,problem:"无",helped:false,outcome:"能说明缺口",...overrides};
}
const file=(item:unknown)=>new File([JSON.stringify(item)],"DO-NOT-EXPOSE.json");
const batch=async (...items:unknown[])=>auditBatch(await inspectReceipts(items.map(file)));
const reply=(result: FollowUpResult="self", overrides: Partial<FirstUseReceipt>={})=>makeFollowUp(trial(overrides),result);
const five=()=>["self","self","declined","reminded","assisted"].map(k=>reply(k as FollowUpResult));
const original:TimedTrial={...trial(),started:1_000_000_000};
function pair() {
  let n=0;
  const hash=()=> (++n).toString(16).padStart(64,"f");
  const scope=hash(), pack=hash();
  const run=()=>({scope,pack,report:hash(),job:hash(),log:hash(),current:hash(),candidate:hash()});
  return {before:run(),after:run(),common:4,coverage:{required:2,covered:1,privateCommon:2}};
}

test("5.25 correct cumulative marks without changing later durations or silently reversing time",()=>{
  const corrected=correctTime(original,2,16)!;
  assert.equal(timingProblem(corrected),-1);
  assert.equal(corrected.started,original.started);
  assert.equal(timingProblem(correctTime(corrected,2,2)!),2);
  assert.equal(markStep(correctTime(corrected,2,2)!,original.started+60000),null);
  const later=correctTime(corrected,3,36)!;
  assert.equal(later.started,original.started-8000);
  assert.deepEqual(markStep(later,original.started+31000)?.seconds,[0,9,16,36,39]);
  assert.deepEqual(original.seconds,[0,9,15,28]);
  for(const out of [NaN,Infinity,-1,1.5,timerLimit+1])assert.equal(correctTime(original,2,out),null);
  assert.equal(correctTime(original,0,1),null);
  assert.equal(correctTime(original,9,1),null);
});

test("5.25 undoing evidence retracts dependent claims and respects the first milestone",()=>{
  const all:TimedTrial={...original,seconds:[0,9,15,28,35],outcome:"能指出一条原答",blockedAt:4,problem:"找不到原答"};
  const corrected=undoStep(all);
  assert.equal(corrected.outcome,"还没判断");
  assert.equal(corrected.blockedAt,4);
  const again=undoStep(corrected);
  assert.equal(again.problem,"无");
  assert.equal(again.blockedAt,null);
  assert.equal(undoStep(original).outcome,"还没判断");
  const start={...again,seconds:[0]};
  assert.equal(undoStep(start),start);
  const {started,...fields}=again;
  assert.ok(started>0);
  assert.ok(receiptSchema.safeParse(fields).success);
});

test("5.25 clock rollback or a seven-day interruption requires explicit manual resume",()=>{
  const now = original.started+(timerLimit+1)*1000;
  assert.equal(markStep(original,now),null);
  assert.equal(markStep(original,original.started),null);
  assert.equal(markStep(original,now-1000)?.seconds.at(-1),timerLimit);
  assert.equal(markStep(resumeClock(original,now),now+5000)?.seconds.at(-1),33);
  assert.equal(markStep({...original,seconds:[0,1,2,3,4]},now),null);
});

test("5.27 group separate returns by file index and expose the exact shortfall, never the ID",async()=>{
  const first=trial();
  const proof=await linkedRecord({first,pair:pair()},null);
  const answer=makeFollowUp(first,"self");
  const a=await batch(first,proof,answer,answer,{...first,attempt:"retest"},trial({kind:"internal"}));
  assert.equal(a.people.length,1);
  assert.deepEqual(a.people[0].files,[1,2,3]);
  assert.equal(a.people[0].replyFile,3);
  assert.equal(a.people[0].status,"missing");
  assert.equal(a.people[0].missing,1);
  assert.doesNotMatch(JSON.stringify(a.people), /[0-9a-f]{8}-|DO-NOT|[a-f0-9]{64}/);
  assert.equal((await batch(proof)).people[0].status,"origin");
  const complete=pair(); complete.coverage.covered=2;
  assert.equal((await batch(await linkedRecord({first,pair:complete},"self"))).people[0].status,"decision");
  const old:ReturnMarker["pair"]=pair();
  delete old.coverage;delete old.before.scope;delete old.after.scope;
  assert.equal((await batch(await linkedRecord({first,pair:old},"self"))).people[0].status,"legacy");
  assert.deepEqual((await batch(first,answer,makeFollowUp(first,"reminded"))).people,[]);
  assert.deepEqual((await batch(first,{bad:true})).people,[]);
});

test("5.28 partition overlapping first-use barriers once and separate genuine missing outcomes",async()=>{
  const a=await batch(reply("self",{helped:true,blockedAt:1,problem:"目录或端口"}),
    reply("declined",{blockedAt:2,problem:"其他"}),reply("self",{seconds:[0],outcome:"还没判断"}),
    trial({seconds:[0,2],outcome:"还没判断"}),trial({seconds:[0,2,3,4,9]}),
    reply("none"),reply("lost"),trial({kind:"internal"}),trial({attempt:"retest"}));
  const result=fieldBreakdown(a.people);
  assert.deepEqual(result.buckets.map(b=>[b.stage,b.total,b.eligible,b.unresolved]),
    [["unaided",3,0,2],["helped",1,1,0],["blocked",1,1,0],["unfinished",2,0,0]]);
  assert.equal(result.buckets[0].found,1);
  assert.deepEqual(result.sensitivity,{unknown:2,total:4,low:0.25,high:0.75,flips:true});
  assert.equal(result.buckets.reduce((n,b)=>n+b.eligible,0),a.summary?.opportunities);
  assert.equal(result.buckets.reduce((n,b)=>n+b.total,0),a.summary?.participants);
  assert.equal(result.buckets.reduce((n,b)=>n+b.self,0),a.summary?.totals.self);
  assert.equal(fieldBreakdown((await batch(trial())).people).sensitivity,null);
  assert.equal(fieldBreakdown((await batch(...five())).people).sensitivity,null);
});

test("5.28 handle an exact half and separate unresolved origin from missing follow-up",async()=>{
  const noFlip=await batch(reply(),reply(),reply(),reply("declined"),reply("lost"),trial());
  assert.equal(fieldBreakdown(noFlip.people).sensitivity?.flips,false);
  const unknown=await linkedRecord({first:trial(),pair:pair()},null);
  const flip=await batch(...five(),unknown);
  assert.deepEqual(fieldBreakdown(flip.people).sensitivity,{unknown:1,total:6,low:2/6,high:0.5,flips:true});
  assert.equal(flip.summary?.unknownOrigin,1);
  assert.equal(flip.summary?.pending,0);
});

test("5.29 separate stated impact by return type and show missing feedback without inferring reasons",async()=>{
  const self=withFeedback(reply(),"changed");
  const a=await batch(self,self,reply(),withFeedback(reply("reminded"),"changed"),withFeedback(reply("assisted"),"untested"),
    withFeedback(reply("declined"),"find"),reply("declined"),withFeedback(reply("self",{kind:"internal"}),"confirmed"));
  assert.deepEqual(fieldBreakdown(a.people).reasons,[
    {result:"self",total:2,missing:1,counts:[["changed",1]],unverified:1},
    {result:"reminded",total:1,missing:0,counts:[["changed",1]],unverified:1},
    {result:"assisted",total:1,missing:0,counts:[["untested",1]],unverified:0},
    {result:"declined",total:2,missing:1,counts:[["find",1]],unverified:0},
  ]);
  const corroboration=withFeedback(await linkedRecord({first:trial(),pair:pair()},"self"),"confirmed");
  assert.equal(fieldBreakdown((await batch(corroboration)).people).reasons[0].unverified,0);
});

test("5.29 peer comparison rechecks denominator and confidence interval, rejects raw or ambiguous input",async()=>{
  const local=aggregateReceipt(await batch(...five()),true)!;
  assert.deepEqual(await crosscheckTotals(local,file(local)),[]);
  const other=aggregateReceipt(await batch(...five(),reply("none"),reply("self")),true)!;
  assert.deepEqual(await crosscheckTotals(local,file(other)),["base","unknown","eligible"]);
  for(const bad of [trial(),{...local,participants:9},{...local,strict:4},{...local,strictRate:1},
    {...local,voluntaryRate:1},{...local,voluntaryIntervalPercent:{...local.voluntaryIntervalPercent,high:100}},
    {...local,explained:7},{...local,personal:"raw detail"}])await assert.rejects(crosscheckTotals(local,file(bad)));
  for(const raw of ["{}",JSON.stringify(local).replace('"pending":0','"pending":0,"pending":0'),
    JSON.stringify(local).replace('"participants":5','"participants":5.00000000000000001'),
    JSON.stringify(local).padEnd(9000)])await assert.rejects(crosscheckTotals(local,new File([raw],"a.json")));
});
