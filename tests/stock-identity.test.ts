import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {bindingIssue,compareStockIdentity,parseStockIdentity,readStockIdentity} from "../features/benchmark/stock-identity";
import {readRecoverySource,readRetrySource,retryIssue} from "../features/benchmark/stock-recovery";

const digest=(value:string|Buffer)=>createHash("sha256").update(value).digest("hex");
const original=readFileSync("examples/stock-replay/inventory-stopped.json");
const retry=readFileSync("examples/stock-replay/inventory-retry.json");
function side(model:string,service="lm-studio"){
  const revision=digest(model);
  return {service,modelHash:digest("id-"+model),catalog:revision,reply:revision,
    resident:service==="ollama"?revision:null,quantizationHash:digest("q4"),
    variantHash:digest(model+"-variant"),maxContext:65536,loadedContext:4096};
}
function make(bytes=original){
  return {schema:"studio.stock-identity.v1",tasks:"inventory.zh.1",source:digest(bytes),
    A:side("first"),B:side("second","ollama")};
}
const parse=(doc:unknown)=>parseStockIdentity(JSON.stringify(doc));

test("binding uses the exact original and retry bytes independently, including BOM and LF",async()=>{
  const a=await readRecoverySource(new Blob([original])),b=await readRetrySource(new Blob([retry]));
  const first=parse(make()),second=parse(make(retry));
  assert.equal(retryIssue(a.report,a.source,b.report),null);
  assert.equal(bindingIssue(first,a.report,a.source),null);
  assert.equal(bindingIssue(second,b.report,b.source),null);
  assert.equal(bindingIssue(first,b.report,b.source),"source");
  assert.equal(bindingIssue(second,b.report,""),"source");
  for(const file of [new Blob([retry,"\n"]),new Blob(["\uFEFF",retry])]){
    const edited=await readRetrySource(file);
    assert.deepEqual(edited.report,b.report);
    assert.equal(bindingIssue(second,edited.report,edited.source),"source");
  }
  assert.equal(bindingIssue(second,{...b.report,stop:"identity"},b.source),"settings");
  assert.equal(bindingIssue(second,{...b.report,B:{...b.report.B,rows:[]}},b.source),"settings");
  assert.equal(bindingIssue(second,{...b.report,B:{...b.report.B,service:"vllm"}},b.source),"settings");
});
test("same ID, changed revision or quantization, and reversed sides are distinguishable",()=>{
  const start=make(),other=make(retry);
  assert.equal(compareStockIdentity(parse(start),parse(other)).status,"consistent");
  const revision=digest("weights-new");
  const changed=compareStockIdentity(parse(start),parse({...other,B:{...other.B,catalog:revision,reply:revision,resident:revision}}));
  assert.equal(changed.status,"conflict");
  assert.deepEqual(changed.rows.filter(d=>d.state==="conflict").map(d=>d.field),["catalog","resident","reply"]);
  assert.ok(changed.rows.some(d=>d.field==="modelHash"&&d.side==="B"&&d.state==="same"));
  const quant=compareStockIdentity(parse(start),parse({...other,A:{...other.A,quantizationHash:digest("q8")}}));
  assert.equal(quant.conflicts,1);
  const swapped=compareStockIdentity(parse(start),parse({...other,A:other.B,B:other.A}));
  assert.equal(swapped.swapped,true);
  assert.equal(swapped.status,"conflict");
  for(const s of [start.source,other.source,start.A.modelHash,revision,other.B.variantHash,"ollama","lm-studio"]){
    assert.ok(!JSON.stringify([quant,changed,swapped]).includes(s));
  }
});
test("a catalog cannot stand in for a response and two missing values never agree",()=>{
  const doc=make(),gap={...doc,A:{...doc.A,reply:null,loadedContext:null}};
  const same=compareStockIdentity(parse(gap),parse(gap));
  assert.equal(same.status,"partial");
  assert.equal(same.unknown,2);
  assert.ok(same.rows.some(r=>r.field==="catalog"&&r.side==="A"&&r.state==="same"));
  assert.ok(same.rows.some(r=>r.field==="reply"&&r.side==="A"&&r.state==="unknown"));
  const cross=compareStockIdentity(parse(gap),parse({...doc,A:{...doc.A,catalog:null,reply:digest("replacement")}}));
  assert.equal(cross.status,"conflict");
  assert.ok(cross.rows.some(v=>v.field==="artifact"&&v.side==="A"));
  const window=compareStockIdentity(parse(doc),parse({...doc,A:{...doc.A,loadedContext:8192}}));
  assert.deepEqual(window.rows.filter(d=>d.state==="conflict").map(d=>d.field),["loadedContext"]);
});
test("reject ambiguous, unrelated or identifying attachments before comparison",async()=>{
  const d=make(),raw=JSON.stringify(d);
  const file=(text:string)=>new Blob([text]);
  assert.deepEqual(await readStockIdentity(file(raw)),d);
  for(const bad of [{...d,source:d.source.slice(1)},{...d,tasks:"inventory.zh.2"},
    {...d,host:"http://localhost"},{...d,A:{...d.A,id:"private"}},
    {...d,B:{...d.B,catalog:"invalid"}},{...d,A:{...d.A,reply:digest("different")}},
    {...d,A:{...d.A,resident:d.A.catalog}},{...d,A:{...d.A,maxContext:-1}},
    {...d,B:{...d.B,loadedContext:0}},{...d,A:{...d.A,modelHash:"x".repeat(64)}}]){
    assert.throws(()=>parse(bad));
  }
  assert.throws(()=>parseStockIdentity(raw.replace('{"schema"', '{"schema":"invalid","schema"')));
  assert.throws(()=>parseStockIdentity(raw.replace("4096","4096.00000000000000000001")));
  await assert.rejects(readStockIdentity(file(raw+" ".repeat(4097))));
  await assert.rejects(readStockIdentity(new Blob([new Uint8Array([255])])));
});
