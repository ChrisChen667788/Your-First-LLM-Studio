import assert from "node:assert/strict";
import test from "node:test";
import { receiptExamples,receiptFixture } from "./fixtures/receipt-pairs";
import { type ExtractionReport,parseExtraction } from "../features/benchmark/extraction-probe";
import {
  compareReceipts,fieldCounts,receiptSelection,receiptTiming,
} from "../features/benchmark/receipt-comparison";
import { blankReceipts, receiptReducer as reduce,type ReceiptSlots } from "../features/benchmark/receipt-workspace";
import {
  receiptV2,metaDifferences,parseReceiptFile,type StructuredMeta,
} from "../features/benchmark/structured-report";

const parse=(r:ExtractionReport)=>parseReceiptFile(JSON.stringify(r));
const {A,B}=receiptExamples();
const both=compareReceipts(parse(A).report,parse(B).report).comparison!;
const begin=(side:"A"|"B",ticket:number)=>({type:"start",side,ticket} as const);
const settle=(side:"A"|"B",ticket:number,r?:ExtractionReport)=>({type:"settle",side,ticket,file:r&&parse(r)} as const);
function two():ReceiptSlots {
  let s=reduce(reduce(blankReceipts,begin("A",1)),begin("B",2));
  s=reduce(s,settle("B",2,B));
  return reduce(s,settle("A",1,A));
}

test("7.30.0-dev.1 open either receipt independently and pair only once both are loaded",()=>{
  const b=reduce(reduce(blankReceipts,begin("B",2)),settle("B",2,B));
  assert.deepEqual(b.B.file?.report,B);assert.equal(b.A.file,undefined);
  assert.deepEqual(two().A.file?.report,A);
  assert.equal(both.slots.length,A.rows.length);
});
test("7.30.0-dev.2 latest selection wins per slot without preventing the other side from settling",()=>{
  const old=reduce(reduce(blankReceipts,begin("B",2)),begin("A",1));
  const next=reduce(reduce(old,begin("A",3)),begin("A",4));
  const settled=reduce(reduce(next,settle("A",4,A)),settle("B",2,B));
  assert.equal(reduce(reduce(settled,settle("A",3)),settle("A",1,B)),settled);
  assert.deepEqual(settled.B.file?.report,B);
});
test("7.30.0-dev.3 clear one or both slots and ignore later file completions",()=>{
  const s=reduce(two(),begin("A",3));
  const cleared=reduce(s,{type:"clear",side:"A"});
  assert.deepEqual(cleared.A,{});
  assert.deepEqual(cleared.B.file?.report,B);
  assert.equal(reduce(cleared,settle("A",3,A)),cleared);
  const reset=reduce(s,{type:"reset"});
  assert.deepEqual([reset.A,reset.B],[{},{}]);
  assert.equal(reduce(reset,settle("A",3,A)),reset);
});
test("7.30.0-dev.4 replace, reject and restore a single report without exposing stale results",()=>{
  const failed=reduce(reduce(two(),begin("B",3)),settle("B",3));
  assert.ok(failed.B.failed);assert.equal(failed.B.file,undefined);
  assert.deepEqual(reduce(failed,{type:"undo",side:"B"}).B.file?.report,B);
  const updated=reduce(reduce(failed,begin("B",4)),settle("B",4,A));
  const restored=reduce(updated,{type:"undo",side:"B"});
  assert.deepEqual(restored.B.file?.report,B);
  assert.equal(restored.B.previous,undefined);
});
test("7.30.0-dev.5 swap independent A/B reports and flip improvement direction",()=>{
  const swapped=reduce(two(),{type:"swap"});
  const opposite=compareReceipts(swapped.A.file!.report,swapped.B.file!.report).comparison!;
  assert.equal(both.slots[0].results[0],"fixed");assert.equal(opposite.slots[0].results[0],"new");
});
test("7.31.0-dev.1 same answers and wait times block duplicate observations despite formatting changes",()=>{
  const dup=parseExtraction(JSON.stringify(A,null,2));
  dup.rows[0].echoed=false;
  const v=compareReceipts(A,dup);
  assert.deepEqual(v.reasons,["duplicate"]);assert.equal(v.comparison,null);
});
test("7.31.0-dev.2 list mismatches in schedule, timeout and overall budget separately",()=>{
  const other=receiptFixture([],100,2);other.budgetMs++;other.timeoutMs++;
  assert.deepEqual(compareReceipts(A,other).reasons,["schedule","budget","timeout"]);
  const invalid=structuredClone(A);invalid.rows.reverse();
  assert.ok(compareReceipts(B,invalid).reasons.includes("schedule"));
  assert.throws(()=>parse(invalid));
});
test("7.31.0-dev.3 identity stop blocks comparisons while absent model echoes remain visible",()=>{
  const b=structuredClone(B);
  b.rows[1].echoed=false;
  assert.equal(compareReceipts(A,b).comparison!.B.unconfirmed,1);
  b.stopped="identity";b.rows.length=0;
  assert.deepEqual(compareReceipts(A,parse(b).report).reasons,["identity"]);
});
test("7.31.0-dev.4 metadata gates linked batch order, protocol and legacy/current mixing",()=>{
  function wrap(report:ExtractionReport,side:"A"|"B") {
    const meta:StructuredMeta={rejectedInput:false,protocol:"ollama",batch:{id:"a".repeat(24),side},
      catalog:{loaded:null,maximum:null,quantization:false,revision:false,variant:false},
      observations:report.rows.map(()=>({mode:null,submitted:null,context:null,inputCut:null,revision:false,quantization:false}))};
    return parseReceiptFile(JSON.stringify({schema:receiptV2,report,meta}));
  }
  const left=wrap(A,"A"),right=wrap(B,"B");
  assert.deepEqual(metaDifferences(left.meta,right.meta),[]);
  assert.deepEqual(metaDifferences(right.meta,left.meta),["order"]);
  assert.deepEqual(metaDifferences(null,right.meta),["format"]);
  assert.ok(metaDifferences({...left.meta!,protocol:"vllm"},right.meta).includes("protocol"));
  assert.deepEqual(compareReceipts(left.report,right.report,true).reasons,["context"]);
});
test("7.31.0-dev.5 coverage separates missing, unfinished and malformed replies from field checks",()=>{
  const partial=receiptFixture(["truncated","duplicate","original"],100);
  partial.rows.length=4;partial.rows[3].grade=null;partial.rows[3].echoed=false;partial.stopped="budget";
  const result=compareReceipts(A,parse(partial).report).comparison!;
  assert.deepEqual(result.B,{fields:1,missing:5,invalid:1,unfinished:1,unconfirmed:0});
  assert.equal(result.objectPairs,1);
  assert.equal(result.slots[3].B.ms,106);
  assert.equal(result.slots[4].B.ms,undefined);
});

test("7.32.0-dev.1 stable field errors are separate from other errors on the same request",()=>{
  assert.equal(both.slots[3].results[1],"persistent");
  assert.equal(fieldCounts(both,"prompt")[1].persistent,1);
  assert.equal(fieldCounts(both,"schema")[1].persistent,0);
});
test("7.32.0-dev.2 track errors whose cause changed without calling them a recovery",()=>{
  assert.equal(both.slots[6].results[3],"changed");
  assert.equal(fieldCounts(both,"all")[3].changed,1);
  assert.equal(fieldCounts(both,"all")[3].fixed,0);
});
test("7.32.0-dev.3 localize new failures by field and request method",()=>{
  assert.deepEqual(receiptSelection(both,"new","schema",0,"strict").map(p=>p.id),[2]);
  assert.equal(receiptSelection(both,"new","all",1,"strict").length,0);
});
test("7.32.0-dev.4 separate genuine field repairs from disappearing optional members",()=>{
  const a=receiptFixture(),b=receiptFixture(["optional"],99);
  const g=a.rows[0].grade!;
  assert.equal(g.kind,"fields");g.checks[4]="type";
  const v=compareReceipts(a,b).comparison!;
  assert.equal(v.slots[0].results[4],"omitted");
  assert.equal(fieldCounts(v,"all")[4].observed,7);
  assert.equal(fieldCounts(v,"all")[4].fixed,0);
  assert.equal(fieldCounts(both,"all")[0].fixed,1);
});
test("7.32.0-dev.5 inspect abnormal requests without inventing field failures",()=>{
  assert.ok(both.slots[7].results.every(k=>k==="unavailable"));
  for(const filter of ["invalid","unfinished"] as const)
    assert.deepEqual(receiptSelection(both,filter,"prompt",-1,"strict").map(p=>p.id),[8]);
  assert.deepEqual(receiptSelection(both,"changed","all",-1,"strict").map(p=>p.id),[7]);
});
test("7.33.0-dev.1 use a single review policy for both runs and keep source grades immutable",()=>{
  const before=JSON.stringify([A,B]);
  assert.equal(both.slots[4].A.verdict.strict,false);
  assert.equal(both.slots[4].A.verdict.relaxed,true);
  assert.deepEqual(receiptSelection(both,"timed","all",-1,"relaxed").map(p=>p.id),[3,5,6]);
  assert.equal(JSON.stringify([A,B]),before);
});
test("7.33.0-dev.2 extra fields only alter verdicts when all required fields and present optional values match",()=>{
  const a=structuredClone(A);const grade=a.rows[0].grade!;
  assert.equal(grade.kind,"fields");grade.extra=true;
  const view=compareReceipts(a,B).comparison!;
  assert.equal(view.sensitive,2);
  assert.deepEqual(receiptSelection(view,"sensitive","all",-1,"strict").map(p=>p.id),[5,6]);
});
test("7.33.0-dev.3 pair effects across the same four completed replies and remove incomplete groups",()=>{
  assert.equal(both.strict.count,3);
  assert.equal(both.strict.tasks[3].eligible,false);
  assert.deepEqual(both.strict.A,{gain:3,loss:0,net:3});
  assert.deepEqual(both.strict.B,{gain:1,loss:2,net:-1});
  const first=receiptFixture(["array"]);const next=receiptFixture([],120);
  assert.equal(compareReceipts(first,next).comparison!.strict.A.net,1);
});
test("7.33.0-dev.4 expose net reversal and opposite task directions even when effects cancel",()=>{
  assert.equal(both.strict.flip,true);
  assert.equal(both.strict.reversed,2);
  assert.deepEqual(receiptSelection(both,"reversed","all",-1,"strict").map(p=>p.id),[1,2,5,6]);
  const a=receiptFixture(["unit","original","case"]),b=receiptFixture(["original","unit","original","case"],110);
  const same=compareReceipts(a,b).comparison!;
  assert.equal(same.strict.flip,false);assert.equal(same.strict.reversed,2);
});
test("7.33.0-dev.5 identify task groups whose schema effect depends on the policy",()=>{
  assert.equal(both.policyChanges,1);assert.equal(both.relaxed.reversed,1);
  assert.equal(both.relaxed.B.net,0);
  assert.deepEqual(receiptSelection(both,"policyChange","all",-1,"strict").map(p=>p.id),[5,6]);
});
test("7.34.0-dev.1 keep first vs second in pair separate for each method over repeated rounds",()=>{
  const view=compareReceipts(receiptFixture([],100,2),receiptFixture([],150,2)).comparison!;
  const groups=receiptTiming(view,"strict");
  assert.deepEqual(groups.map(g=>g.planned),[4,4,4,4]);
  assert.deepEqual(receiptSelection(view,"first","schema",-1,"strict").map(p=>p.id),[3,7,9,13]);
});
test("7.34.0-dev.2 inspect key-order changes without penalizing their timing or verdicts",()=>{
  const data=compareReceipts(receiptFixture(["reorder"]),receiptFixture([],140)).comparison!;
  assert.deepEqual(receiptSelection(data,"reordered","all",-1,"strict").map(p=>p.id),[1]);
  assert.equal(receiptTiming(data,"strict")[0].usable,2);
});
test("7.34.0-dev.3 compare only matching slots that passed on both attempts",()=>{
  assert.deepEqual(receiptTiming(both,"strict").map(r=>r.usable),[0,0,1,0]);
  assert.deepEqual(receiptTiming(both,"relaxed").map(r=>r.usable),[1,0,1,1]);
  assert.equal(receiptTiming(both,"strict")[0].ms,null);
});
test("7.34.0-dev.4 use median paired wait changes instead of differences of medians",()=>{
  const a=receiptFixture([],100,2),b=receiptFixture([],140,2);
  [0,4,10,14].forEach((i,j)=>{a.rows[i].ms=[5,60,1,40][j];b.rows[i].ms=[85,30,9,50][j];});
  const data=compareReceipts(a,b).comparison!;
  assert.equal(receiptTiming(data,"strict")[0].ms,9);
  assert.equal(receiptTiming(compareReceipts(b,a).comparison!,"strict")[0].ms,-9);
});
test("7.34.0-dev.5 first-request exclusion affects only the timing preview, never score counts",()=>{
  const all=compareReceipts(receiptFixture([]),receiptFixture([],99)).comparison!;
  const old=structuredClone(all.strict);
  assert.deepEqual(receiptTiming(all,"strict",true).map(r=>r.planned),[1,2,2,2]);
  assert.deepEqual(receiptTiming(all,"strict").map(r=>r.planned),[2,2,2,2]);
  assert.deepEqual(all.strict,old);
});
