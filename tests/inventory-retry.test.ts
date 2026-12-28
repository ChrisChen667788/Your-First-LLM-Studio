import assert from "node:assert/strict";
import test from "node:test";
import {inventoryBytes,inventorySchema,parseStock,stockTasks} from "../features/benchmark/inventory";
import {openRetry,parseRetry,retryCommand,retrySchema,type StockRetry} from "../features/benchmark/inventory-retry";
import {inventoryArgs} from "../scripts/inventory-protocol";

const source="ab".repeat(32);
const options={A:"vllm",B:"ollama",order:"BA",mode:"prompt",timeoutMs:120000,budgetMs:360000} as const;
const file="inventory-0123456789abcdef01234567.json";

function retry(slots:number[]):StockRetry{
  const rows=slots.map(slot=>({slot,ms:23,status:"complete" as const,output:'{"value":0.000000000000000001}'}));
  return {...options,schema:retrySchema,slots,source,stop:null,A:{service:options.A,rows},
    B:{service:options.B,rows:structuredClone(rows)}};
}

test("9.24 · accept only canonical, paired built-in slots and a complete byte digest",()=>{
  const base=["vllm","local-a","ollama","local-b"];
  const flags=["--retry","1,3,6","--source",source];
  assert.equal(inventoryArgs(base).loadTiming,false);
  assert.equal(inventoryArgs([...base,"--load-timing"]).loadTiming,true);
  assert.equal(inventoryArgs([...base,...flags]).loadTiming,true);
  assert.throws(()=>inventoryArgs([...base,"--load-timing","--load-timing"]));
  assert.deepEqual(inventoryArgs([...base,...flags]).retry,{slots:[1,3,6],source});
  for(const invalid of ["","0","7","6,5","1,1","1,"," 2","1, 2","01","+1","-1","1e0","1.0","1,2,3,4,5,6,1"]){
    assert.throws(()=>inventoryArgs([...base,"--retry",invalid,"--source",source]));
  }
  for(const invalid of [source.toUpperCase(),"0".repeat(63),source+"0","z".repeat(64),"../parent.json",source+"; echo"]){
    assert.throws(()=>inventoryArgs([...base,"--retry","1","--source",invalid]));
    assert.throws(()=>retryCommand(options,file,true,[1],invalid));
  }
  for(const extra of [flags.slice(0,2),flags.slice(2),[...flags,"--retry","1"],[...flags,"--source",source]]){
    assert.throws(()=>inventoryArgs([...base,...extra]));
  }
  assert.throws(()=>retryCommand(options,file,true,[3,3],source));
  assert.throws(()=>retryCommand(options,"../../outside.json",true,[1],source));
  for(const run of [true,false]){
    const command=retryCommand(options,file,run,[1,3,6],source);
    assert.equal(command.includes("--run --out "+file),run);
    assert.ok(command.includes("--retry 1,3,6 --source "+source));
    assert.ok(command.includes("--order BA --mode prompt"));
  }
});

test("9.25 · every stopped prefix keeps source slot numbers, never a full-run format",()=>{
  for(const order of ["AB","BA"] as const)for(const slots of [[2],[1,3,6],stockTasks.map((_,i)=>i+1)]){
    const n=slots.length;
    for(let done=0;done<=2*n;done++){
      const report=retry(slots);
      report.order=order;
      if(done<2*n)report.stop=done%2?"identity":"budget";
      const [first,second]=order==="AB"?[report.A,report.B]:[report.B,report.A];
      first.rows.splice(Math.min(n,done));
      second.rows.splice(Math.max(0,done-n));
      const raw=JSON.stringify(report);
      assert.deepEqual(parseRetry(raw),report);
      assert.throws(()=>parseStock(raw));
    }
  }
});

test("9.25 · reject wrong slot histories, polluted envelopes and malformed files",async()=>{
  const report=retry([2,6]);
  const raw=JSON.stringify(report);
  assert.deepEqual(await openRetry(new Blob([raw])),report);
  await assert.rejects(openRetry(new Blob([new Uint8Array([0xff])])));
  await assert.rejects(openRetry(new Blob([" ".repeat(inventoryBytes),raw])));
  for(const fields of [{schema:inventorySchema},{slots:[2,5]},{slots:[2,2]},{slots:[2]},{slots:[2,6,7]},
    {slots:[]},{source:undefined},{source:"bad"},{stop:"timeout"},{history:[report]},{prompt:"unsafe"}]){
    assert.throws(()=>parseRetry(JSON.stringify({...report,...fields})));
  }
  assert.throws(()=>parseRetry(raw.replace('"slots":[2,6]','"slots":[2.00000000000000000001,6]')));
  assert.throws(()=>parseRetry(raw.replace('"slots":','"slots":[],"sl\\u006fts":')));
  report.B.rows.pop();
  report.stop="service";
  assert.throws(()=>parseRetry(JSON.stringify(report)));
  report.A.rows=[];
  assert.deepEqual(parseRetry(JSON.stringify(report)),report);
  report.B.rows[0].slot=1;
  assert.throws(()=>parseRetry(JSON.stringify(report)));
});
