import assert from "node:assert/strict";
import test from "node:test";
import {contextGap,parseStockObservations,readStockObservations,observationsSchema,matchesObservationIdentity} from "../features/benchmark/stock-observations";
import {parseStockIdentity} from "../features/benchmark/stock-identity";
import {parseRetry,retrySchema} from "../features/benchmark/inventory-retry";
import {stockRuns} from "./fixtures/stock-repeat";
import {trackInventoryIdentity} from "../scripts/inventory-identity";
import {inventoryArgs} from "../scripts/inventory-protocol";

const {first}=stockRuns(),source="a".repeat(64);
const load=(file:unknown)=>parseStockObservations(JSON.stringify(file),first,source);
function fixture(){
  const lane=(key:"A"|"B")=>({expectedContext:8192,loadedContext:4096,maxContext:131072,preflightMs:20,
    rows:first[key].rows.map(({slot,ms})=>({slot,beforeMs:10,requestMs:ms-5,afterMs:4,promptTokens:65,
      cachedTokens:0,cacheInvalid:false,inputTruncated:key==="A"&&slot===6}))});
  return {schema:observationsSchema,source,condition:"unspecified",A:lane("A"),B:lane("B")};
}

test("context check is opt-in, positive, bounded and incompatible with generation",()=>{
  const cli=["lm-studio","example","ollama","test","--identity-v2"];
  const flags=[...cli,"--observe","--check-context"];
  const opts=inventoryArgs([...flags,"--expect-context-b","1000000000"]);
  assert.deepEqual(opts.expectations,{A:null,B:1e9});
  for(const extra of [["--run","--out","inventory-ab.json"],["--warmup-only"],["--load-timing"],["--after-warmup"],
    ["--source",source,"--retry","2"],["--check-context"],["--identity"]])
    assert.throws(()=>inventoryArgs([...flags,...extra]));
  for(const n of ["0","-1","01"," 9","1e3","1000000001","+2","2;exit","3.0"])
    assert.throws(()=>inventoryArgs([...flags,"--expect-context-a",n]));
  for(const extra of [["--check-context"],["--expect-context-b","16"],["--after-warmup"],["--observe","--warmup-only"]])
    assert.throws(()=>inventoryArgs([...cli,...extra]));
  assert.throws(()=>inventoryArgs([...cli.slice(0,-1),"--observe"]));
  assert.deepEqual(contextGap({expectedContext:null,maxContext:2048,loadedContext:768}),{exceedsDeclared:null,shortfall:null});
  assert.deepEqual(contextGap({expectedContext:2048,maxContext:2048,loadedContext:null}),{exceedsDeclared:false,shortfall:null});
  assert.deepEqual(contextGap({expectedContext:100,maxContext:null,loadedContext:200}),{exceedsDeclared:null,shortfall:0});
});

test("Ollama resident context must not exceed a known catalog limit",async()=>{
  const model="local";
  const observer=trackInventoryIdentity({service:"ollama",model,port:11434},
    async()=>Response.json({models:[{model,digest:source,context_length:8192}]}));
  await assert.rejects(observer.check({model,artifactRevision:source,maxContext:4096},new AbortController().signal),
    {reason:"resident-invalid"});
  assert.equal(observer.snapshot(0).loadedContext,null);
});

test("observation files reject wrong pair, false claims, malformed bytes, timing and unrecognized content",async()=>{
  const original=fixture(),raw=JSON.stringify(original);
  assert.deepEqual(await readStockObservations(new Blob([raw]),first,source),original);
  for(const data of [{...original,source:"b".repeat(64)},{...original,privatePath:"/not/allowed"},
    {...original,A:{...original.A,loadedContext:999999}},{...original,B:{...original.B,preflightMs:45001}},
    {...original,condition:"cold"}])assert.throws(()=>load(data));
  for(const patch of [{slot:2},{beforeMs:45000},{requestMs:202},{afterMs:-1},{inputTruncated:true},{answer:"private"}]){
    const data=fixture();
    Object.assign(data.A.rows[0],patch);
    assert.throws(()=>load(data));
  }
  assert.throws(()=>parseStockObservations(raw,{...first,stop:"identity"},source));
  assert.throws(()=>parseStockObservations(raw,{...first,budgetMs:1000},source));
  for(const value of [raw.replace('"A":','"A":{},"A":'),raw.replace('"beforeMs":10','"beforeMs":1e1'),
    "\n".repeat(16384)+raw,Buffer.from([0xff,0x80])])
    await assert.rejects(readStockObservations(new Blob([value]),first,source));
});

test("non-streaming observations cannot infer or import queue and first-token measurements",()=>{
  const row=load(fixture()).A.rows[0];
  assert.ok(row.requestMs>0);
  for(const field of ["queueMs","firstTokenMs","firstVisibleMs"]){
    assert.ok(!Object.hasOwn(row,field));
    for(const value of [0,1]){
      const forged=fixture();
      Object.assign(forged.A.rows[0],{[field]:value});
      assert.throws(()=>load(forged));
    }
  }
});

test("an impossible cache counter does not discard the other timings, explicit zeros, truncation or missing fields",()=>{
  const data=fixture();
  data.A.rows[0].cachedTokens=66;
  data.A.rows[1].cacheInvalid=true;
  Object.assign(data.B.rows[0],{promptTokens:null,cachedTokens:null,inputTruncated:null});
  const {A,B}=load(data);
  assert.equal(A.rows[0].cacheInvalid,true);
  assert.equal(A.rows[0].cachedTokens,null);
  assert.equal(A.rows[0].requestMs,195);
  assert.equal(A.rows[1].cachedTokens,null);
  assert.equal(A.rows[2].cachedTokens,0);
  assert.equal(A.rows[5].inputTruncated,true);
  assert.equal(B.rows[0].inputTruncated,null);
  assert.equal(B.rows[0].cacheInvalid,false);
});

test("an interrupted sparse retry binds to its own bytes and accepted slots, not the parent or a row offset",()=>{
  const retry=parseRetry(JSON.stringify({...first,schema:retrySchema,slots:[3,6],source:"b".repeat(64),stop:"timeout",
    A:{...first.A,rows:[first.A.rows[2],first.A.rows[5]]},B:{...first.B,rows:[first.B.rows[2]]}}));
  const data=fixture();
  data.A.rows=[data.A.rows[2],data.A.rows[5]];
  data.B.rows=[data.B.rows[2]];
  const raw=JSON.stringify(data);
  assert.deepEqual(parseStockObservations(raw,retry,source),data);
  assert.throws(()=>parseStockObservations(raw,retry,retry.source));
  data.B.rows=[];
  assert.throws(()=>parseStockObservations(JSON.stringify(data),retry,source));
  data.B.rows=[fixture().B.rows[0]];
  assert.throws(()=>parseStockObservations(JSON.stringify(data),retry,source));
});

test("cross-run timing requires matching v2 identity, including explicit unknown context fields",()=>{
  const data=load(fixture());
  const common={modelHash:source,reply:null,variantHash:null,quantizationHash:null,catalog:null,resident:null,
    maxContext:131072,loadedContext:4096,instanceHash:null,replyModelHash:null,revisionHash:null,serviceVersionHash:null,
    serviceVersion:null,templateHash:null,temperature:null,topP:null,maxTokens:null,stopHash:null};
  const id=parseStockIdentity(JSON.stringify({schema:"studio.stock-identity.v2",tasks:"inventory.zh.1",source,
    A:{...common,service:first.A.service},B:{...common,service:first.B.service}}));
  assert.ok(matchesObservationIdentity(data,id));
  assert.ok(!matchesObservationIdentity({...data,source:"b".repeat(64)},id));
  data.B.loadedContext=null;
  assert.ok(!matchesObservationIdentity(data,id));
});
