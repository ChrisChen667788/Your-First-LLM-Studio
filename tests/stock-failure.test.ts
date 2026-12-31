import assert from "node:assert/strict";
import test from "node:test";
import {stockRuns} from "./fixtures/stock-repeat";
import {parseStockFailure,readStockFailure,failureSchema,type StockFailure} from "../features/benchmark/stock-failure";
import {retrySchema,type StockRetry} from "../features/benchmark/inventory-retry";
import {inventoryRequests} from "../features/benchmark/inventory-requests";
import {firstInterruption} from "../scripts/inventory-run";

const source="d".repeat(64);
const {first}=stockRuns();
const report={...first,stop:"cancelled" as const,B:{...first.B,rows:first.B.rows.slice(0,1)}};
const point:StockFailure={schema:failureSchema,source,side:"B",slot:2,phase:"response",stop:"cancelled",delivery:"headers",reason:null};
const raw=JSON.stringify(point);

test("interruption precedence uses the first deadline even if cancel and timers are observed together",()=>{
  // Monotonic offsets. No dependence on how quickly the test machine wakes up.
  assert.equal(firstInterruption(10,40,11,Infinity),null);
  assert.equal(firstInterruption(50,40,30,25),"cancelled");
  assert.equal(firstInterruption(50,40,20,25),"timeout");
  assert.equal(firstInterruption(50,20,40,25),"budget");
  assert.equal(firstInterruption(20,20,20,20),"budget");
  assert.equal(firstInterruption(22,30,20,20),"timeout");
  assert.equal(firstInterruption(22,30,Infinity,20),"cancelled");
});

test("require exact report binding and the next missing task for either order, including sparse retries",async()=>{
  const valid=await readStockFailure(new Blob([raw]),report,source);
  assert.deepEqual(valid,point);
  assert.throws(()=>parseStockFailure(raw,report,source.toUpperCase()));
  assert.throws(()=>parseStockFailure(raw,first,source));
  assert.throws(()=>parseStockFailure(raw,{...report,stop:"timeout"},source));
  const retry:StockRetry={...report,source:"a".repeat(64),schema:retrySchema,slots:[2,5],order:"BA",
    A:{...first.A,rows:[first.A.rows[1]]},B:{...first.B,rows:[first.B.rows[1],first.B.rows[4]]}};
  const stopped={...point,side:"A",slot:5};
  const read=(value:object)=>parseStockFailure(JSON.stringify({...stopped,...value}),retry,source);
  assert.equal(read({}).slot,5);
  for(const diff of [{side:"B"},{slot:2},{slot:1},{slot:null},{source:retry.source}])assert.throws(()=>read(diff));
});

test("never infer the preflight lane from a missing report prefix or accept impossible evidence",()=>{
  const empty={...report,A:{...first.A,rows:[]},B:{...first.B,rows:[]}};
  for(const side of ["A","B"]){
    const catalog=JSON.stringify({...point,phase:"catalog",delivery:"not-sent",slot:null,side});
    assert.equal(parseStockFailure(catalog,empty,source).side,side);
    assert.throws(()=>parseStockFailure(catalog,report,source));
  }
  for(const change of [{phase:"catalog"},{phase:"transport"},{phase:"after-response"},{phase:"before-request"},
    {phase:"budget-check"},{delivery:"not-sent"},{side:"A"},{slot:1},{slot:3},{reason:"reply-model"},
    {path:"local"},{output:"private"},{slot:null},{schema:"studio.stock-failure.v2"}])
    assert.throws(()=>parseStockFailure(JSON.stringify({...point,...change}),report,source));
  const identity={...report,stop:"identity" as const};
  const inspect=(change:object)=>parseStockFailure(JSON.stringify({...point,stop:"identity",delivery:"body",
    phase:"after-response",reason:"instance-changed",...change}),identity,source);
  assert.equal(inspect({}).reason,"instance-changed");
  for(const change of [{reason:null},{reason:"resident-changed"},{reason:"reply-model"},
    {phase:"transport",delivery:"unknown"},{phase:"response",reason:"catalog-missing"}])assert.throws(()=>inspect(change));
});

test("interruption import rejects duplicate fields, fractional slot disguises, oversized files and malformed encoding",async()=>{
  for(const text of [raw.replace('"slot":2','"slot":2e0'),raw.replace('"slot":2','"slot":2.00000000000000001'),
    raw.replace('"side":"B"','"side":"A","side":"B"'),raw.replace('"side":"B"','"\\u0073ide":"A","side":"B"')])
    assert.throws(()=>parseStockFailure(text,report,source));
  for(const file of [new Blob(),new Blob([raw," ".repeat(2048)]),new Blob([new Uint8Array([0xff]),raw])])
    await assert.rejects(readStockFailure(file,report,source));
});

test("preview distinguishes generation count and optional GET upper bounds, including separate warmup",()=>{
  const lanes={A:"lm-studio",B:"ollama"} as const;
  assert.deepEqual(inventoryRequests(lanes,6,true,true),{generations:12,catalog:52,residency:13,versionMax:13,extraMax:78});
  assert.deepEqual(inventoryRequests(lanes,1,true,true),{generations:2,catalog:12,residency:3,versionMax:3,extraMax:18});
  assert.equal(inventoryRequests({A:"vllm",B:"vllm"},1,true,true).extraMax,12);
});
