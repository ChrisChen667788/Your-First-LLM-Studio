import assert from "node:assert/strict";
import test from "node:test";
import {stockTasks,type StockReport,type StockRow} from "../features/benchmark/inventory";
import {parseRetry,retrySchema} from "../features/benchmark/inventory-retry";
import {
  canDiagnose,diagnosticSchema,diagnosticSummary,parseStockDiagnostic,readDiagnosticResult,
} from "../features/benchmark/stock-diagnostic";
import {diagnosticChoices,diagnosticCommand,diagnosticPlan} from "../features/benchmark/stock-diagnostic-plan";
import type {ObservationRow} from "../features/benchmark/stock-observations";
import {choiceLifetime} from "../features/benchmark/trial-profile";
import {stockRuns} from "./fixtures/stock-repeat";

const pass:StockRow={slot:3,status:"complete",output:'{"sku":"0136","units":21}',ms:10};
const wrong:StockRow={...pass,output:'{"sku":"private-value","units":"21","private-key":"sensitive-answer"}'};
const format:StockRow={slot:3,status:"format",ms:9};
const privateData=/private-|sensitive-answer|0136|[a-f0-9]{64}|source|output|modelHash|file:\/\//;

function sparse(){
  const {second}=stockRuns();
  return parseRetry(JSON.stringify({...second,schema:retrySchema,slots:[3],source:"d".repeat(64),
    A:{...second.A,rows:[pass]},B:{...second.B,rows:[wrong]}}));
}

function diagnostic(order:StockReport["order"]="AB",B:StockRow=format){
  const {first}=stockRuns();
  return parseStockDiagnostic(JSON.stringify({...first,order,schema:diagnosticSchema,slots:[3],
    A:{...first.A,rows:[pass]},B:{...first.B,rows:[B]}}));
}

function observations(){
  const row=(format:"json"|"incomplete"):ObservationRow=>({
    slot:3,beforeMs:1,requestMs:8,afterMs:1,promptTokens:32,cachedTokens:null,cacheInvalid:false,
    inputTruncated:null,reply:{body:"text",finish:"stop",format},
  });
  return {A:{rows:[row("json")]},B:{rows:[row("incomplete")]}};
}

test("only a real failed answer on the selected side is eligible, including a sparse retry",()=>{
  const {first}=stockRuns(),retry=sparse();
  assert.ok(canDiagnose(first,"A",2));
  assert.ok(canDiagnose(first,"A",5)); // The service replied with an empty body.
  assert.ok(canDiagnose(first,"A",6));
  assert.ok(canDiagnose(retry,"B",3));
  assert.ok(!canDiagnose(retry,"A",3));
  for(const slot of [-1,0,1,2,3.5,stockTasks.length+1,NaN,Infinity]){
    assert.ok(!canDiagnose(retry,"B",slot));
    assert.throws(()=>diagnosticPlan(retry,"B",slot));
  }
  assert.ok(!canDiagnose({...retry,stop:"identity"},"B",3));
  assert.throws(()=>diagnosticPlan({...first,stop:"identity"},"A",2));
  assert.throws(()=>diagnosticPlan(first,"A",1));
});

test("a one-task preview retains request order and strips private details even after changing settings",()=>{
  const {first}=stockRuns();
  first.B.rows[2]=format;
  for(const original of [first,sparse()]){
    const saved=structuredClone(original);
    const plan=diagnosticPlan(original,"B",3);
    assert.equal(plan.options.order,original.order);
    assert.equal(plan.options.timeoutMs,original.timeoutMs);
    assert.equal(plan.slot,3);
    assert.equal(plan.side,"B");
    assert.equal(plan.before.B?.status,original.order==="AB"?"format":"complete");
    assert.doesNotMatch(JSON.stringify(plan),privateData);
    for(const mode of ["prompt","schema"] as const)for(const template of ["standard","compact"] as const){
      const command=diagnosticCommand(plan,mode,template);
      assert.ok(command.includes(" --order "+original.order+" --mode "+mode+" "));
      assert.ok(command.includes(" --identity-v2 --observe --explain --diagnose 3 --template "+template));
      assert.doesNotMatch(command,/--(source|retry|run|out|warmup-only|check-context|list-instances)\b/);
      assert.doesNotMatch(command,privateData);
    }
    assert.throws(()=>diagnosticCommand({...plan,slot:3.1},"schema","compact"));
    assert.throws(()=>diagnosticCommand(plan,"prompt","compact --retry 1" as "compact"));
    assert.throws(()=>diagnosticCommand(plan,"prompt --run" as "prompt","standard"));
    assert.deepEqual(original,saved);
  }
});

test("pair generations, extra checks and user-initiated catalog lookups have separate bounds",()=>{
  const {first}=stockRuns();
  const plan=diagnosticPlan(first,"A",2);
  assert.equal(plan.catalog,4);
  assert.deepEqual(plan.checks,{generations:2,catalog:12,residency:3,versionMax:3,extraMax:18});
  const shared=diagnosticPlan({...first,B:{...first.B,service:"ollama"}},"A",2);
  assert.equal(shared.catalog,2);
  assert.deepEqual(shared.checks,{generations:2,catalog:12,residency:6,versionMax:6,extraMax:24});
  const vllm=diagnosticPlan({...first,A:{...first.A,service:"vllm"}},"A",2);
  assert.equal(vllm.catalog,3);
  assert.deepEqual(vllm.checks,{generations:2,catalog:9,residency:0,versionMax:3,extraMax:12});
  for(const [budgetMs,timeoutMs,expected] of [[600000,60000,180000],[2750,5000,2750],[12000,1000,4000],[2000,100,1000]]){
    const result=diagnosticPlan({...first,budgetMs,timeoutMs},"A",2);
    assert.equal(result.options.budgetMs,expected);
  }
});

test("diagnostic receipts retain categories and task binding without either generated or expected values",()=>{
  const report=diagnostic("BA",wrong),observed=observations();
  observed.B.rows[0].reply!.format="json";
  const summary=diagnosticSummary(report,observed);
  assert.equal(summary.A?.state,"pass");
  assert.equal(summary.B?.state,"fail");
  assert.deepEqual(summary.B?.fields,{sku:"value",units:"type",extra:true});
  assert.doesNotMatch(JSON.stringify(summary),privateData);
  assert.deepEqual(readDiagnosticResult(summary,{slot:3,order:"BA",mode:"prompt"}),summary);
  for(const diff of [{slot:1},{order:"AB" as const},{mode:"schema" as const}])
    assert.throws(()=>readDiagnosticResult(summary,{slot:3,order:"BA",mode:"prompt",...diff}));
  assert.throws(()=>readDiagnosticResult(diagnosticSummary(report),summary));
  assert.throws(()=>diagnosticSummary(report,{...observed,A:{rows:[]}}));
  assert.throws(()=>diagnosticSummary(report,{...observed,A:{rows:[...observed.A.rows,...observed.A.rows]}}));
  observed.B.rows[0].slot=5;
  assert.throws(()=>diagnosticSummary(report,observed));
});

test("a stopped experiment keeps only the verified prefix and an identity conflict suppresses both sides",()=>{
  for(const order of ["AB","BA"] as const){
    const report=diagnostic(order),observed=observations();
    const [first,last]=order==="AB"?["A","B"] as const:["B","A"] as const;
    const expected={slot:3,order,mode:report.mode};
    report.stop="timeout";
    report[last].rows=[];
    assert.throws(()=>diagnosticSummary(report,observed));
    observed[last].rows=[];
    const partial=readDiagnosticResult(diagnosticSummary(report,observed),expected);
    assert.equal(partial[first]?.status,first==="A"?"complete":"format");
    assert.equal(partial[last],null);
    assert.throws(()=>readDiagnosticResult({...partial,stop:null},expected));
    assert.throws(()=>readDiagnosticResult({...partial,[first]:null,[last]:partial[first]},expected));
    assert.throws(()=>readDiagnosticResult({...partial,stop:"identity"},expected));
    report.stop="identity";
    const conflict=readDiagnosticResult(diagnosticSummary(report,observed),expected);
    assert.deepEqual(conflict,{...expected,stop:"identity",A:null,B:null});
    report.stop="service";
    report[first].rows=[];
    observed[first].rows=[];
    assert.deepEqual(readDiagnosticResult(diagnosticSummary(report,observed),expected),{...expected,stop:"service",A:null,B:null});
  }
});

test("unknown fields, mismatched errors, unverified rows and contradictory replies cannot be shown as a pass",()=>{
  const summary=diagnosticSummary(diagnostic(),observations());
  assert.equal(summary.B?.reply?.format,"incomplete");
  assert.equal(summary.B?.state,"gap");
  for(const patch of [
    {source:"private-path"},{slot:3.1},{stop:"service"},{A:null},{B:null},
    {A:{...summary.A,output:"private-value"}},{A:{...summary.A,fields:{sku:"value"}}},
    {A:{...summary.A,state:"fail",fields:{units:"leading"}}},
    {B:{...summary.B,state:"pass"}},{B:{...summary.B,reply:summary.A?.reply}},
    {B:{...summary.B,reply:undefined}},{B:{...summary.B,reply:{...summary.B?.reply,raw:"private-text"}}},
  ])assert.throws(()=>readDiagnosticResult({...summary,...patch},summary));
  const leading={...summary,A:{...summary.A,state:"fail",fields:{sku:"leading"}}};
  assert.deepEqual(readDiagnosticResult(leading,summary),leading);
  const standalone=diagnostic();
  for(const patch of [{slots:[3,4]},{slots:[2]},{slots:[]},{source:"d".repeat(64)},{schema:retrySchema}]){
    assert.throws(()=>parseStockDiagnostic(JSON.stringify({...standalone,...patch})));
  }
});

test("model choices must be bounded, short-lived and unambiguous across both sides",()=>{
  const a={id:"00000000-0000-0000-0000-000000000001",label:"local"};
  const b={...a,id:"00000000-0000-0000-0000-000000000002"};
  const catalog={A:[a],B:[b],ttlMs:choiceLifetime};
  assert.deepEqual(diagnosticChoices.parse(catalog),catalog);
  for(const patch of [{ttlMs:choiceLifetime+1},{A:[]},{A:[a,a]},{B:[a]},{A:[{...a,id:"raw-model-id"}]},
    {A:[{...a,label:"private\ntext"}]},{A:[{...a,label:"  "}]},{A:[{...a,url:"private"}]}]){
    assert.throws(()=>diagnosticChoices.parse({...catalog,...patch}));
  }
});
