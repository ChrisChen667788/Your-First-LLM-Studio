import test from "node:test";
import assert from "node:assert/strict";
import { receiptExamples,receiptFixture } from "./fixtures/receipt-pairs";
import { compareReceipts } from "../features/benchmark/receipt-comparison";
import {
  followupCandidates,initialPlan,inspectStep,previewSteps,readReceiptPlan,receiptFollowupBytes,
  receiptPlan,stepKey,updateFollowup as update,type ReceiptStep,type ReceiptFollowupState,
} from "../features/benchmark/receipt-followup";

const {A,B}=receiptExamples();
const data=compareReceipts(A,B).comparison!;
const candidates=followupCandidates(data,"strict");
const encoded=JSON.stringify(receiptPlan(1,"strict",candidates));
const item:ReceiptStep={slot:1,check:1};
function read(state:ReceiptFollowupState,steps:ReceiptStep[],ticket=1){
  return update(update(state,{type:"start",ticket}),{type:"read",ticket,steps});
}

test("8.13.0-dev.1 recover the exact task and method in the reversed second round",()=>{
  const a=receiptFixture([],100,2),b=receiptFixture([],105,2);
  b.rows[8].grade=A.rows[0].grade;
  const pair=compareReceipts(a,b).comparison!;
  const [single]=followupCandidates(pair,"strict");
  assert.deepEqual(single,{slot:9,check:1});
  assert.deepEqual(inspectStep(pair,single),{task:1,round:2,arm:"schema",A:"pass",B:"fail",group:"returned"});
});
test("8.13.0-dev.2 keep individual fields separate on a single failed reply",()=>{
  const x=receiptFixture(["case"]),y=receiptFixture([],122);
  const g=x.rows[0].grade!;assert.equal(g.kind,"fields");
  g.checks[0]="precision";g.checks[4]="type";
  const pair=compareReceipts(x,y).comparison!;
  assert.deepEqual(followupCandidates(pair,"strict").map(stepKey),["1-1","1-3","1-5"]);
});
test("8.13.0-dev.3 distinguish completion from a valid object without inventing value checks",()=>{
  assert.deepEqual(candidates.filter(s=>s.slot===8).map(stepKey),["8-complete","8-object"]);
  assert.equal(inspectStep(data,{slot:8,check:"complete"}).group,"fixed");
  assert.equal(inspectStep(data,{slot:8,check:"object"}).group,"unknown");
});
test("8.13.0-dev.4 only strict review offers an extra-field goal",()=>{
  assert.deepEqual(candidates.filter(s=>s.check==="extra").map(s=>s.slot),[5,6]);
  assert.equal(followupCandidates(data,"relaxed").some(s=>s.check==="extra"),false);
  assert.throws(()=>receiptPlan(1,"relaxed",candidates));
});
test("8.13.0-dev.5 no automatic selection, individual removal and no empty export",()=>{
  assert.throws(()=>receiptPlan(1,"strict",initialPlan.steps));
  const one=update(initialPlan,{type:"toggle",item});
  assert.deepEqual(one.steps,[item]);
  assert.deepEqual(update(one,{type:"toggle",item}),initialPlan);
  assert.deepEqual(initialPlan.steps,[]);
});
test("8.14.0-dev.1 export only task version, rounds, policy and anonymous positions",()=>{
  assert.deepEqual(Object.keys(JSON.parse(encoded)).sort(),["policy","rounds","schema","steps","task"]);
  assert.doesNotMatch(encoded,/USD|CNY|MINT|service|model|prompt|schemaOnly|answer|echoed|extraField|time|pairs\.v2/);
  assert.deepEqual(readReceiptPlan(encoded,1,"strict"),candidates);
  const all=Array.from({length:16},(_,i)=>[1,2,3,4,5,"complete","object","extra"].map(check=>({slot:i+1,check} as ReceiptStep))).flat();
  const full=JSON.stringify(receiptPlan(2,"strict",all));
  assert.ok(Buffer.byteLength(full)<receiptFollowupBytes);
  assert.equal(readReceiptPlan(full,2,"strict").length,128);
});
test("8.14.0-dev.2 reject oversized, duplicate, escaped, and extra keys",()=>{
  for(const s of [encoded+" ".repeat(receiptFollowupBytes),encoded.replace('"slot":1','"slot":1,"sl\\u006ft":1'),
    encoded.replace('"slot":1','"slot":1,"note":"x"'),encoded.replace('"slot":1','"slot":1.000000000000000001')])
    assert.throws(()=>readReceiptPlan(s,1,"strict"));
});
test("8.14.0-dev.3 reject another plan format, task, schedule or review policy",()=>{
  for (const s of [encoded.replace("receipt-followup","total-checklist"),encoded.replace("receipt-pairs","total-pairs")])
    assert.throws(()=>readReceiptPlan(s,1,"strict"));
  assert.throws(()=>readReceiptPlan(encoded,2,"strict"));
  assert.throws(()=>readReceiptPlan(encoded,1,"relaxed"));
});
test("8.14.0-dev.4 enforce valid positions, check types, uniqueness and canonical order",()=>{
  for(const steps of [[],[item,item],[{slot:0,check:1}],[{slot:9,check:1}],[{slot:1,check:0}],
    [{slot:1,check:6}],[{slot:1,check:"1"}],[{slot:1,check:"unknown"}],[{slot:2,check:1},item]])
    assert.throws(()=>readReceiptPlan(JSON.stringify({...JSON.parse(encoded),steps}),1,"strict"));
});
test("8.14.0-dev.5 newest import wins, cancel and clear ignore late files",()=>{
  let p=initialPlan;
  for(const ticket of [1,2,3])p=update(p,{type:"start",ticket});
  const current=update(p,{type:"read",ticket:3,steps:[item]});
  assert.equal(update(current,{type:"read",ticket:2}),current);
  assert.equal(update(current,{type:"read",ticket:1,steps:candidates}),current);
  for(const type of ["clear","cancel"] as const) {
    const cleared=update(p,{type});
    assert.equal(update(cleared,{type:"read",ticket:3,steps:candidates}),cleared);
    assert.equal(cleared.pending,undefined);
  }
});
test("8.15.0-dev.1 preview never replaces selections and separates overlaps from new checks",()=>{
  const select=update(initialPlan,{type:"toggle",item});
  const p=read(select,candidates);
  assert.deepEqual(previewSteps(p),{newItems:candidates.slice(1),overlap:[item]});
  assert.deepEqual(p.steps,[item]);
  assert.deepEqual(update(p,{type:"cancel"}),select);
});
test("8.15.0-dev.2 explicit incremental merge, no-op on repeats and undo only new steps",()=>{
  const select=update(initialPlan,{type:"toggle",item});
  const merged=update(read(select,candidates),{type:"merge"});
  assert.deepEqual(merged.steps,candidates);
  const overlap=read(merged,candidates,2);
  assert.equal(update(overlap,{type:"merge"}),overlap);
  const altered=update(update(overlap,{type:"toggle",item:candidates[1]}),{type:"toggle",item:candidates[1]});
  assert.deepEqual(update(altered,{type:"undo"}).steps,candidates.slice(0,2));
});
test("8.15.0-dev.3 re-evaluate a plan on new replies without inheriting earlier failures",()=>{
  const next=compareReceipts(receiptFixture([],110),receiptFixture([],130)).comparison!;
  assert.ok(readReceiptPlan(encoded,1,"strict").every(i=>inspectStep(next,i).group==="both"));
  assert.equal(inspectStep(data,item).group,"fixed");
  assert.equal(inspectStep(data,{slot:4,check:2}).group,"persistent");
  assert.equal(inspectStep(data,{slot:2,check:1}).group,"returned");
});
test("8.15.0-dev.4 missing, invalid and omitted optional fields cannot count as repaired",()=>{
  const a=receiptFixture(),b=receiptFixture(["optional","array"],130);
  b.rows.length=2;b.stopped="budget";
  const current=compareReceipts(a,b).comparison!;
  for(const slot of [1,2,3]) assert.equal(inspectStep(current,{slot,check:5}).group,"unknown");
  assert.equal(inspectStep(current,{slot:3,check:"complete"}).group,"unknown");
});
test("8.15.0-dev.5 locate each underlying request even after filtering and restoring selected items",()=>{
  const restored=readReceiptPlan(encoded,1,"strict");
  for(const check of restored.filter(s=>inspectStep(data,s).group==="persistent")) {
    const row=data.slots.find(r=>r.id===check.slot)!;
    const detail=inspectStep(data,check);
    assert.deepEqual([detail.round,detail.task,detail.arm],[row.round,row.task,row.arm]);
  }
  assert.equal(restored.filter(s=>inspectStep(data,s).group==="persistent").length,2);
});
