import test from "node:test";
import assert from "node:assert/strict";
import { inventoryBytes,parseStock,sides,stockSheets,type StockReport } from "../features/benchmark/inventory";
import { compareStockRuns,readStockRepeat,repeatView } from "../features/benchmark/stock-repeat";
import { stockRuns } from "./fixtures/stock-repeat";

const blob=(r:StockReport)=>new Blob([JSON.stringify(r)]);
const pair=stockRuns();
function review(a:StockReport=pair.first,b:StockReport=pair.second){
  const result=compareStockRuns(parseStock(JSON.stringify(a)),parseStock(JSON.stringify(b)));
  assert.ok(result.review);
  return result.review;
}

test("9.17 · cap a second file before loading; reject invalid encoding, duplicate keys and omissions",async()=>{
  const {first,second}=stockRuns();
  for(const f of [new Blob(),{size:inventoryBytes+1} as Blob]){
    assert.deepEqual(await readStockRepeat(first,f),{issues:["size"]});
  }
  const raw=JSON.stringify(second);
  for(const f of [new Blob([new Uint8Array([255])]),new Blob([raw.replace("{",'{"order":"BA",')]),new Blob([raw.slice(0,-2)])]){
    assert.deepEqual(await readStockRepeat(first,f),{issues:["format"]});
  }
  assert.deepEqual(await readStockRepeat(first,blob(second)),{review:review()});
});
test("9.17 · byte formatting and different top-level key order cannot create a second run",async()=>{
  const {first}=stockRuns();
  const reordered=Object.fromEntries(Object.entries(first).reverse());
  const raw=new Blob(["\uFEFF",JSON.stringify(reordered,null,2)]);
  assert.deepEqual(await readStockRepeat(parseStock(JSON.stringify(first)),raw),{issues:["same"]});
});
test("9.17 · check both service assignments even if the service set did not change",()=>{
  const {first,second}=stockRuns();
  [second.B.service,second.A.service]=[second.A.service,second.B.service];
  second.mode="schema";second.timeoutMs++;second.budgetMs++;
  assert.deepEqual(compareStockRuns(first,second),{issues:["serviceA","serviceB","mode","timeout","budget"]});
});
test("9.17 · a model identity stop invalidates even an otherwise scorable prefix",async()=>{
  const {first,second}=stockRuns();
  second.stop="identity";second.A.rows.pop();
  assert.deepEqual(await readStockRepeat(first,blob(second)),{issues:["identity"]});
  assert.deepEqual(compareStockRuns(second,first),{issues:["identity"]});
});
test("9.18 · compare a side to itself through time without mixing up request order",()=>{
  const data=review();
  assert.equal(data.comparable,4);
  assert.deepEqual(data.A.counts,{passed:1,persistent:1,recovery:1,regression:1,gap:2});
  assert.deepEqual(data.B.counts,{passed:2,persistent:1,recovery:1,regression:1,gap:1});
  for(const key of sides)assert.equal(Object.values(data[key].counts).reduce((a,b)=>a+b),6);
});
test("9.18 · reuse stockSheets default scoring instead of counting valid JSON as correct",()=>{
  const data=review();
  for(const key of sides) {
    const before=stockSheets(pair.first).review!;
    const after=stockSheets(pair.second).review!;
    assert.equal(data.rows.filter(r=>r[key].before==="pass").length,before[key].baselinePassed);
    assert.equal(data.rows.filter(r=>r[key].after==="pass").length,after[key].baselinePassed);
  }
});
test("9.18 · gaps preserve individual nonanswer states and are not treated as fixes",()=>{
  for(const status of ["empty","truncated","filtered","format","incomplete","tool"] as const){
    const {first,second}=stockRuns();
    first.A.rows[0]={slot:1,ms:5,status};
    const data=review(first,second);
    assert.deepEqual(data.rows[0].A,{before:status,after:"fail",change:"gap"});
    assert.equal(data.rows[0].left,"gap");
    assert.equal(data.reversed,0);
  }
});
test("9.18 · a tie or missing evidence is not the opposite lead",()=>{
  const data=review();
  assert.deepEqual(data.rows.map(r=>[r.left,r.right]),[
    ["A","B"],["B","tie"],["tie","tie"],["tie","A"],["gap","tie"],["gap","gap"],
  ]);
  assert.equal(data.reversed,1);
  assert.equal(review(pair.second,pair.first).reversed,1);
});
test("9.18 · no silent dropping of the first arm if the second never started",()=>{
  const {first,second}=stockRuns();
  second.A.rows=[];
  second.stop="budget";
  const data=review(first,second);
  assert.equal(data.A.counts.gap,6);
  assert.equal(data.B.counts.gap,1);
  assert.equal(data.rows[0].A.after,"missing");
  assert.equal(data.rows[0].B.change,"recovery");
  assert.equal(data.comparable,0);
});
test("9.19 · preserve both service orders and never swap the A and B clocks",()=>{
  const {first,second}=stockRuns();
  const data=review(first,second);
  assert.deepEqual(data.order,["AB","BA"]);
  assert.equal(data.A.time.firstDelta,-100);
  assert.equal(data.B.time.firstDelta,100);
  second.order="AB";
  const same=review(first,second);
  assert.deepEqual(same.order,["AB","AB"]);
  assert.deepEqual(same.rows,data.rows);
  assert.deepEqual(same.A.time,data.A.time);
});
test("9.19 · use common elapsed positions even when a run is interrupted",()=>{
  const {first,second}=stockRuns();
  second.A.rows=second.A.rows.slice(0,2);
  second.stop="timeout";
  const data=review(first,second);
  assert.deepEqual(data.A.time,{
    old:{count:6,totalMs:1215,firstMs:200,commonMs:401},
    next:{count:2,totalMs:201,firstMs:100,commonMs:201},
    common:2,firstDelta:-100,commonDelta:-200,
  });
  assert.equal(data.A.counts.gap,4);
});
test("9.19 · unavailable time is not a zero millisecond measurement",()=>{
  const {first,second}=stockRuns();
  second.B.rows[0].ms=0;
  second.A.rows=[];second.stop="cancelled";
  const data=review(first,second);
  assert.equal(data.A.time.firstDelta,null);
  assert.equal(data.A.time.commonDelta,null);
  assert.equal(data.A.time.next.totalMs,null);
  assert.equal(data.B.time.next.firstMs,0);
  assert.equal(data.B.time.firstDelta,-50);
});
test("9.19 · filters match a task once if either side qualifies; retain all denominators",()=>{
  const data=review();
  assert.deepEqual(repeatView(data,"reversed").map(i=>i.slot),[1]);
  assert.deepEqual(repeatView(data,"regression").map(i=>i.slot),[1,4]);
  assert.deepEqual(repeatView(data,"recovery").map(i=>i.slot),[1,2]);
  assert.deepEqual(repeatView(data,"gap").map(i=>i.slot),[5,6]);
  assert.deepEqual(repeatView(data,"persistent").map(i=>i.slot),[3]);
  assert.equal(repeatView(data,"all").length,6);
  assert.equal(data.comparable,4);
});
test("9.19 · no raw fields, filenames or response fragments retained in the view model",()=>{
  const data=review();
  assert.doesNotMatch(JSON.stringify(data),/sensitive-answer|custom_id|slotPath|sku|units|output|raw|filename/i);
});
