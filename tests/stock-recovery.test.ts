import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {stockRuns} from "./fixtures/stock-repeat";
import {retrySchema,type StockRetry} from "../features/benchmark/inventory-retry";
import {addAttempt,formatSlots,initialSlots,makeStockRecipe,maxAttempts,readRecoverySource,readStockRecipe,
  retryCost,retryIssue,stockConstraintsMatch} from "../features/benchmark/stock-recovery";

test("only omitted slots are preselected, format errors are opt-in and cost respects both budgets",()=>{
  const {first:r}=stockRuns();
  assert.deepEqual(initialSlots(r),[]);
  r.A.rows[1]={slot:2,status:"format",ms:100};
  r.B.rows[1]={slot:2,status:"format",ms:300};
  r.B.rows.splice(4);r.stop="timeout";
  assert.deepEqual(initialSlots(r),[5,6]);
  assert.deepEqual(formatSlots(r),[2]);
  assert.deepEqual(retryCost(r,[],5000),{requests:0,covered:0,upperMs:0,estimateMs:0,over:false});
  assert.deepEqual(retryCost(r,[5,6],400),{requests:4,covered:2,upperMs:400,estimateMs:506,over:true});
  assert.equal(retryCost(r,[2,5,6],999999).upperMs,8*r.timeoutMs);
  r.B.rows.splice(1);
  assert.equal(retryCost(r,[2],1000).estimateMs,250);
  assert.equal(retryCost(r,[2,5],1000).estimateMs,null);
  r.B.rows=[];
  assert.equal(retryCost(r,[2],1000).estimateMs,null);
  r.stop="identity";
  assert.deepEqual(initialSlots(r),[]);
  assert.deepEqual(formatSlots(r),[]);
  assert.throws(()=>makeStockRecipe(r,[2],[],1200));
});
test("fingerprint uses raw bytes and binds retries to their source, setup and selected order",async()=>{
  const {first:r}=stockRuns();
  const data="\ufeff"+JSON.stringify(r)+"\n";
  const {source,report}=await readRecoverySource(new Blob([data]));
  assert.equal(source,createHash("sha256").update(data).digest("hex"));
  assert.deepEqual(report,r);
  const retry:StockRetry={...r,schema:retrySchema,slots:[1,2,3,4,5,6],source,budgetMs:150000};
  assert.equal(retryIssue(r,source,retry),null);
  assert.equal(retryIssue(r,source,{...retry,stop:"identity"}),"identity");
  assert.equal(retryIssue(r,source,{...retry,order:"BA"}),"settings");
  assert.equal(retryIssue(r,source,{...retry,A:{...retry.A,service:"vllm"}}),"settings");
  assert.equal(retryIssue(r,(await readRecoverySource(new Blob([data.trim()]))).source,retry),"source");
  await assert.rejects(readRecoverySource(new Blob([new Uint8Array([0xff])])));
  await assert.rejects(readRecoverySource(new Blob([" ".repeat(100000)])));
  const attempts=Array.from({length:maxAttempts},(_,i)=>({...retry,budgetMs:12000+i}));
  assert.equal(addAttempt(attempts,retry),null);
  assert.equal(addAttempt(attempts,{...attempts[2]})!.index,2);
  const fresh=addAttempt([],retry)!;
  assert.deepEqual(fresh.attempts,[retry]);
  assert.equal(addAttempt(fresh.attempts,retry)!.repeated,true);
});
test("checklists carry no answers, identifiers or paths and reject a changed task set",async()=>{
  const {first}=stockRuns();
  const checklist=makeStockRecipe(first,[1,4],[4,6],3000);
  const text=JSON.stringify(checklist);
  assert.doesNotMatch(text,/sensitive|ollama|lm-studio|model|source|output|sku|units/i);
  assert.deepEqual(await readStockRecipe(new Blob([text])),checklist);
  assert.ok(stockConstraintsMatch(first,checklist));
  assert.ok(!stockConstraintsMatch(first,{...checklist,mode:"schema"}));
  for(const p of [{slots:[]},{slots:[2,2]},{slots:[7]},{critical:[4,1]},{url:"remote"},{budgetMs:0},
    {tasks:"inventory.zh.2"},{schema:"unknown"},{critical:[1,"2"]}]){
    await assert.rejects(readStockRecipe(new Blob([JSON.stringify({...checklist,...p})])));
  }
  for(const v of [text.replace("[1,4]","[1.0000000000000000001,4]"),
    text.replace('"slots"', '"slots":[1],"slots"'),text+" ".repeat(2048),new Uint8Array([255])])
    await assert.rejects(readStockRecipe(new Blob([v])));
});
