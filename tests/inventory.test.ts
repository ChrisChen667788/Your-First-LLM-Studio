import assert from "node:assert/strict";
import test from "node:test";
import {inventoryBytes,inventorySchema,openStock,parseStock,stockCommand,stockSheets,type StockReport} from "../features/benchmark/inventory";

function sample():StockReport {
  const rows=[["0032",9],["0048",24],["0136",21],["0007",0],["0030",8],["0099",15]]
    .map(([sku,units],i)=>({slot:i+1,ms:2,status:"complete" as const,output:JSON.stringify({units,sku})}));
  return {schema:inventorySchema,order:"AB",mode:"schema",timeoutMs:5000,budgetMs:45000,stop:null,
    A:{service:"lm-studio",rows},B:{service:"ollama",rows:structuredClone(rows)}};
}
const read=(p:StockReport)=>parseStock(JSON.stringify(p));

test("independent answers, non-coercion, large decimals and field order",()=>{
  const data=sample();
  assert.equal(stockSheets(read(data)).review!.base.passed,6);
  data.B.rows[0]={slot:1,ms:2,status:"complete",output:'{"sku":"32","units":9}'};
  data.B.rows[1]={slot:2,ms:2,status:"complete",output:'{"sku":"0048","units":24.000000000000000001}'};
  data.B.rows[2]={slot:3,ms:2,status:"complete",output:'{"sku":"0136","units":2.1e1}'};
  const {B,review}=stockSheets(read(data));
  assert.match(B,/24\.000000000000000001/);
  assert.equal(review!.base.regression,2);
  assert.equal(review!.base.passed,4);
});
test("both orders retain every possible stop prefix and never score identity drift",()=>{
  for(const order of ["AB","BA"] as const)for(let i=0;i<12;i++)for(const stop of ["timeout","budget","cancelled","identity"] as const){
    const run=sample();
    run.order=order;
    run.stop=stop;
    (order==="AB"?run.A:run.B).rows.splice(Math.min(6,i));
    (order==="AB"?run.B:run.A).rows.splice(Math.max(0,i-6));
    const {review}=stockSheets(read(run));
    if(stop==="identity"||i<=6) assert.equal(review,null);
    else {
      assert.equal(review!.base.passed,i-6);
      assert.equal(review!.base.gap,12-i);
    }
  }
});
test("an interrupted answer, filter, tool call or bad JSON cannot earn a pass",()=>{
  const run=sample();
  run.B.rows=(["truncated","filtered","incomplete","tool","format","empty"] as const).map((status,i)=>({status,slot:i+1,ms:9}));
  const {review}=stockSheets(read(run));
  assert.equal(review!.base.gap,6);
  assert.equal(review!.B.partial,2);
  assert.equal(review!.B.error,4);
});
test("reject misleading headers, skipped slots, duplicate keys, bad encodings and oversized files",async()=>{
  const text=JSON.stringify(sample());
  for(const change of ['"slot":1.0000000000000000001','"slot":2','"slot":1,"sl\\u006ft":1','"slot":1,"trace":"x"']){
    assert.throws(()=>parseStock(text.replace('"slot":1',change)));
  }
  assert.throws(()=>parseStock(text.replace('"ms":2','"ms":3600000')));
  assert.throws(()=>parseStock(text.replaceAll('"ms":2','"ms":4999')));
  const run=sample();
  run.A.rows.shift();
  assert.throws(()=>read(run));
  run.A.rows=[];
  run.stop="timeout";
  assert.throws(()=>read(run));
  await assert.rejects(openStock(new Blob([new Uint8Array([0xff])])));
  await assert.rejects(openStock(new Blob([text," ".repeat(inventoryBytes)])));
  assert.deepEqual(await openStock(new Blob([text])),sample());
});
test("command stays a preview until explicitly switched to run",()=>{
  const opt={A:"ollama",B:"vllm",mode:"schema",order:"BA",timeoutMs:3000,budgetMs:10000} as const;
  const path="inventory-0123456789abcdef00000000.json";
  assert.doesNotMatch(stockCommand(opt,path,false),/--run|--out/);
  assert.match(stockCommand(opt,path,true),/--order BA --mode schema --timeout-ms 3000 --budget-ms 10000 --run --out inventory-/);
  assert.throws(()=>stockCommand(opt,"../../unsafe",true));
});
