import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {parseStock,type StockReport} from "../features/benchmark/inventory";
import {parseRetry,retrySchema} from "../features/benchmark/inventory-retry";
import {diagnosticSchema,parseStockDiagnostic} from "../features/benchmark/stock-diagnostic";
import {parseStockFailure} from "../features/benchmark/stock-failure";
import {
  handoffBytes,legacyBytes,parseStockHandoff,readDiagnosticReceipt,readStockHandoff,
  serializeStockCounts,stockCounts,total,
} from "../features/benchmark/stock-handoff";
import {stockRuns} from "./fixtures/stock-repeat";

const {first}=stockRuns();
const diagnostic=(output='{"sku":"private-answer","units":21}')=>({
  ...first,schema:diagnosticSchema,slots:[3],
  A:{...first.A,rows:[{slot:3,status:"complete",output,ms:10}]},
  B:{...first.B,rows:[{slot:3,status:"format",ms:20}]},
});
const raw=JSON.stringify;
const parse=(v:unknown)=>parseStockHandoff(raw(v));
const full=stockCounts(first);
const saved=serializeStockCounts(full);
const source="b".repeat(64);
const privateTerms=/private|sensitive|sku|units|0136|[a-f0-9]{64}|model|ollama|lm-studio|\.json|slot|operator|service|mode|answer|source|output|[\\/]/i;
const result={
  slot:3,mode:"schema",order:"AB",stop:null,
  A:{status:"complete",state:"pass",fields:{},reply:{body:"text",format:"json",finish:"stop"}},
  B:{status:"format",state:"gap",fields:{},reply:{body:"text",format:"incomplete",finish:"stop"}},
};

test("stage counts preserve only non-identifying counts for full runs and sparse retries",async()=>{
  assert.deepEqual(Object.keys(full),["schema","planned","responses","stops"]);
  assert.equal(full.planned,12);
  assert.equal(full.responses.complete,10);
  assert.equal(total(full.stops),0);
  assert.doesNotMatch(saved,privateTerms);
  assert.deepEqual(await readStockHandoff(new Blob(["\ufeff",saved])),{counts:full,legacy:false});
  assert.throws(()=>parseStock(saved));
  assert.throws(()=>parseRetry(saved));
  assert.throws(()=>parseStockDiagnostic(saved));
  const sparse=parseRetry(raw({...diagnostic(),source,schema:retrySchema}));
  const counts=stockCounts(sparse);
  assert.equal(counts.planned,2);
  assert.equal(counts.responses.format,1);
  assert.equal(counts.responses.complete,1);
  assert.doesNotMatch(serializeStockCounts(counts),privateTerms);
  assert.throws(()=>serializeStockCounts({...counts,source} as typeof counts));
});

test("a bound first interruption counts once even with an entire missing lane",()=>{
  const stopped:StockReport={...first,stop:"timeout",B:{...first.B,rows:[]}};
  const sidecar={schema:"studio.stock-failure.v1",source,side:"B",slot:1,phase:"transport",
    delivery:"unknown",reason:null,stop:"timeout"};
  const failure=parseStockFailure(raw(sidecar),stopped,source);
  const missing=stockCounts(stopped);
  assert.equal(missing.stops.unknown,1);
  assert.equal(total(missing.responses),6);
  assert.equal(total(missing.stops),1);
  assert.throws(()=>parseStockFailure(raw(sidecar),stopped,"c".repeat(64)));
  const counted=stockCounts(stopped,failure.phase);
  assert.equal(counted.stops.transport,1);
  assert.equal(counted.stops.unknown,0);
  assert.doesNotMatch(serializeStockCounts(counted),privateTerms);
  for(const phase of ["budget-check","catalog","before-request","transport","response","after-response"] as const){
    const empty={...stopped,A:{...first.A,rows:[]}};
    const {counts}=parse(stockCounts(empty,phase));
    assert.equal(counts.stops[phase],1);
    assert.equal(total(counts.responses),0);
  }
});

test("legacy CLI documents and web receipts are reduced locally with explicit gaps",()=>{
  const old=parse(diagnostic());
  assert.equal(old.legacy,true);
  assert.deepEqual(parse({result}),old);
  assert.deepEqual(Object.keys(old).sort(),["counts","legacy"]);
  assert.doesNotMatch(raw(old),privateTerms);
  const partial=parse({...diagnostic(),stop:"service",B:{...first.B,rows:[]}});
  assert.deepEqual(parse({result:{...result,B:null,stop:"service"}}),partial);
  assert.equal(partial.counts.stops.unknown,1);
  assert.equal(partial.counts.responses.complete,1);
  assert.equal(parse(partial.counts).legacy,false);
  assert.throws(()=>parse(first));
  assert.throws(()=>parse({result,operator:"independent"}));
  assert.throws(()=>parse({result:{...result,A:{...result.A,answer:"private-answer"}}}));
});

test("live receipt rejects mismatched status counts or plan, old masked receipts never infer rows",()=>{
  const {counts}=parse(diagnostic());
  assert.throws(()=>readDiagnosticReceipt({result},{slot:1,mode:"schema",order:"AB"}));
  assert.throws(()=>parse({result,counts:full}));
  assert.throws(()=>parse({result,counts:{...counts,responses:{...counts.responses,format:0,tool:1}}}));
  const stopped={...result,B:null,stop:"timeout"};
  const partial={...counts,responses:{...counts.responses,format:0},stops:{...counts.stops,response:1}};
  assert.deepEqual(readDiagnosticReceipt({result:stopped,counts:partial}).counts,partial);
  assert.throws(()=>parse({result:stopped,counts}));
  const identity={...result,stop:"identity",A:null,B:null};
  assert.equal(total(parse({result:identity}).counts.responses),0);
  assert.equal(parse({result:identity}).counts.stops.unknown,1);
  assert.deepEqual(parse({result:identity,counts:partial}).counts,partial);
});

test("untrusted filenames, fields and shell paths never survive current or legacy readers",()=>{
  for(const value of ["/Users/name/model","C:\\Users\\name","\\\\server\\private","~/Library","../file",
    "file:///tmp/x","https://example.invalid","/home/user","%2fhome%2f","a\u202eb"]){
    assert.throws(()=>parse({...full,operator:value}));
    assert.throws(()=>parse({...full,stops:{...full.stops,catalog:value}}));
    assert.throws(()=>parse({...full,responses:{...full.responses,[value]:0}}));
    assert.throws(()=>parse(diagnostic(raw({sku:value,units:21}))));
  }
  for(const output of ['{"sku":"\\u002ftmp\\u002fdata"}','{"units":{"path":"/tmp/private"}}',
    '{"sku":"x","\\u0073ku":"y"}','{"sku":"ok","debug":1}',raw({sku:raw({a:1})})])
    assert.throws(()=>parse(diagnostic(output)));
  assert.throws(()=>parseStockHandoff(saved.replace('"responses": {','"responses": {"__proto__":0,')));
  assert.throws(()=>parseStockHandoff(saved.replace('"complete": 10','"complete":0,"\\u0063omplete":10')));
  assert.throws(()=>parseStockHandoff(saved.replace('"schema":','"schema":"old","schema":')));
  assert.throws(()=>parse({...full,stops:{...full.stops,debug:0}}));
  assert.throws(()=>parse(diagnostic('{"sku":"x","\\u005f_proto__":"hidden"}')));
  assert.throws(()=>parseStockHandoff(raw({result}).replace('"fields":{}','"fields":{"__proto__":"x"}')));
  assert.throws(()=>parseStockHandoff(saved.replace('"stops": {','"stops": {"\\u005f_proto__":"x",')));
  assert.throws(()=>parse({...diagnostic(),operator:true}));
});

test("invalid combinations, ambiguous numbers, overlong inputs and broken UTF-8 are refused",async()=>{
  for(const value of [
    {...full,schema:"studio.stock-handoff.v2"},{...full,planned:11},{...full,planned:14},
    {...full,planned:0},{...full,planned:2},{...full,responses:{...full.responses,tool:undefined}},
    {...full,responses:{...full.responses,empty:0}},{...full,stops:{...full.stops,response:1}},
    {...full,responses:{...full.responses,complete:7},stops:{...full.stops,unknown:1,transport:1}},
    {...full,responses:{...full.responses,complete:7},stops:{...full.stops,catalog:1}},
    {...full,responses:{...full.responses,empty:"1"}},null,{},[],
  ])assert.throws(()=>parse(value));
  for(const n of ["-0","0.0","0e0","1e-1000","false","null"])
    assert.throws(()=>parseStockHandoff(saved.replace('"format": 0','"format": '+n)));
  await assert.rejects(readStockHandoff(new Blob([saved," ".repeat(handoffBytes)])));
  await assert.rejects(readStockHandoff(new Blob([" ".repeat(legacyBytes+1)])));
  await assert.rejects(readStockHandoff(new Blob([])));
  await assert.rejects(readStockHandoff(new Blob([new Uint8Array([0xc0,0x80]),saved])));
});

test("an optional legacy sidecar must match the exact bytes and stop point in either selection order",async()=>{
  const report=diagnostic();
  const text="\ufeff"+raw({...report,B:{...report.B,rows:[]},stop:"timeout"})+"\r\n";
  const source=createHash("sha256").update(text).digest("hex");
  const file=new Blob([text]);
  const detail={schema:"studio.stock-failure.v1",source,side:"B",slot:3,phase:"transport",
    delivery:"unknown",reason:null,stop:"timeout"};
  const sidecar=new Blob([raw(detail)]);
  const single=await readStockHandoff(file);
  assert.equal(single.counts.stops.unknown,1);
  const bound=await readStockHandoff(file,sidecar);
  assert.deepEqual(await readStockHandoff(sidecar,file),bound);
  assert.equal(bound.legacy,true);
  assert.equal(bound.counts.stops.transport,1);
  assert.equal(bound.counts.stops.unknown,0);
  assert.doesNotMatch(raw(bound),privateTerms);
  for(const bad of [{slot:2},{side:"A"},{path:"/private/tmp"},{source:"a".repeat(64)},{phase:"response"}])
    await assert.rejects(readStockHandoff(file,new Blob([raw({...detail,...bad})])));
  await assert.rejects(readStockHandoff(sidecar,new Blob([text.trim()])));
  await assert.rejects(readStockHandoff(file,file));
  await assert.rejects(readStockHandoff(sidecar,sidecar));
  await assert.rejects(readStockHandoff(sidecar));
  await assert.rejects(readStockHandoff(new Blob([saved]),sidecar));
});
