import test from "node:test";
import assert from "node:assert/strict";
import {parseStock,stockReasons,type StockReport} from "../features/benchmark/inventory";
import {diagnoseStock} from "../features/benchmark/stock-diagnosis";
import {stockRuns} from "./fixtures/stock-repeat";

function read(report:StockReport){return diagnoseStock(parseStock(JSON.stringify(report)));}

test("9.20 reports every possible AB/BA interruption without claiming that the missing request started",()=>{
  for(const order of ["AB","BA"] as const)for(const reason of stockReasons)for(let n=0;n<12;n++){
    const {first}=stockRuns();
    first.order=order;
    first.stop=reason;
    (order==="AB"?first.A:first.B).rows.splice(Math.min(6,n));
    (order==="AB"?first.B:first.A).rows.splice(Math.max(0,n-6));
    const output=read(first);
    assert.equal(output.recorded,n);
    assert.equal(output.missing,12-n);
    assert.deepEqual(output.firstMissing,{side:order[Math.floor(n/6)],slot:n%6+1});
    assert.equal(output.action,reason);
    assert.equal(output.planned,12);
    assert.doesNotMatch(JSON.stringify(output),/sensitive-answer/);
  }
});

test("9.20 treats unscorable responses separately from missing records and wrong field values",()=>{
  const {first}=stockRuns();
  const full=read(first);
  assert.equal(full.invalid,2);
  assert.equal(full.recorded,12);
  assert.equal(full.missing,0);
  assert.equal(full.action,null);
  assert.equal(full.firstMissing,null);
  first.A.rows=(["empty","truncated","filtered","format","incomplete","tool"] as const).map((status,i)=>({slot:i+1,status,ms:1}));
  first.B.rows=[];
  first.stop="cancelled";
  const half=read(first);
  assert.equal(half.invalid,6);
  assert.equal(half.recorded,6);
  assert.equal(half.missing,6);
  assert.deepEqual(half.lanes.B,{firstMs:null,medianMs:null,entries:[]});
});

test("9.20 includes the 90 percent timeout boundary and preserves BA order",()=>{
  const {first}=stockRuns();
  first.order="BA";
  first.timeoutMs=1001;
  first.A.rows[0].ms=901;
  first.A.rows[2].ms=900;
  first.B.rows[0].ms=1001;
  assert.deepEqual(read(first).near,[{side:"B",slot:1,ms:1001},{side:"A",slot:1,ms:901}]);
  first.timeoutMs=1000;
  assert.equal(read(first).near.at(-1)?.slot,3);
});

test("9.21 keeps the first full request separate from later medians and preserves the original records",()=>{
  const {first}=stockRuns();
  [20000,3,0,2,1,5].forEach((ms,i)=>{first.A.rows[i].ms=ms;});
  const before=structuredClone(first);
  const lane=diagnoseStock(first).lanes.A;
  assert.deepEqual(first,before);
  assert.equal(lane.firstMs,20000);
  assert.equal(lane.medianMs,2);
  first.B.rows=[];
  first.stop="budget";
  first.A.rows.pop();
  assert.equal(read(first).lanes.A.medianMs,1.5);
  first.A.rows.splice(2);
  assert.equal(read(first).lanes.A.medianMs,null);
  first.A.rows[0].ms=0;
  first.A.rows.pop();
  assert.equal(read(first).lanes.A.firstMs,0);
  assert.equal(read(first).lanes.A.medianMs,null);
});

test("9.21 distinguishes unknown loading time, zero, credible server measurements and conflicting clocks",()=>{
  const {first}=stockRuns();
  const rows=first.A.rows;
  rows[1].loadNs=0;
  rows[2].ms=2;rows[2].loadNs=2499999;
  rows[3].ms=2;rows[3].loadNs=2500000;
  rows[4].ms=0;rows[4].loadNs=1;
  rows[5].ms=0;rows[5].loadNs=Number.MAX_SAFE_INTEGER;
  assert.deepEqual(read(first).lanes.A.entries.map(e=>e.load),[
    {state:"unknown",ns:null},{state:"reported",ns:0},{state:"reported",ns:2499999},
    {state:"conflict",ns:2500000},{state:"reported",ns:1},{state:"conflict",ns:Number.MAX_SAFE_INTEGER},
  ]);
  for(const v of [-1,1.5,Number.MAX_SAFE_INTEGER+1]){
    rows[1].loadNs=v;
    assert.throws(()=>read(first));
  }
});
