import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {bindingIssue,compareStockIdentity,parseStockIdentity,readStockIdentity} from "../features/benchmark/stock-identity";
import {compareStockReports} from "../features/benchmark/stock-comparison";
import {parseStock} from "../features/benchmark/inventory";
const hash=(text:string)=>createHash("sha256").update(text).digest("hex");
const raw=readFileSync("examples/stock-replay/inventory-complete.json","utf8");
const run={report:parseStock(raw),source:hash(raw)};
const changed={...run.report,budgetMs:run.report.budgetMs+1000};
const next={report:changed,source:hash(JSON.stringify(changed))};
const make=(source:string)=>{
  const lane=(side:"A"|"B")=>({
    modelHash:hash(side+"-id"),service:run.report[side].service,catalog:null,resident:null,reply:null,
    maxContext:32768,loadedContext:4096,variantHash:null,quantizationHash:hash("q8"),
    instanceHash:run.report[side].service==="lm-studio"?hash("instance"):null,
    replyModelHash:hash("same-alias"),revisionHash:hash("release-42"),serviceVersionHash:hash("1.2.3"),
    serviceVersion:"1.2.3",templateHash:hash("standard"),temperature:0.25,maxTokens:224,topP:null,stopHash:null,
  });
  return {schema:"studio.stock-identity.v2" as const,tasks:"inventory.zh.1" as const,source,A:lane("A"),B:lane("B")};
};
const parse=(v:unknown)=>parseStockIdentity(JSON.stringify(v));
test("compare separate runs by side and explicit operator source, never merge or retain fingerprints",()=>{
  const l=make(run.source),r=make(next.source);
  const compare=compareStockReports(run,next,parse(l),parse(r),"independent");
  assert.ok(!compare.issue);
  assert.equal(compare.origin,"independent");
  assert.equal(compare.rerun,false);
  assert.equal(compare.budget,true);
  assert.equal(compare.settings.status,"partial");
  assert.equal(compare.settings.conflicts,0);
  assert.doesNotMatch(JSON.stringify(compare),/[0-9a-f]{64}|sku|1\.2\.3|serviceVersion":/);
  assert.equal(compareStockReports(run,run,l,l,"same").issue,"duplicate");
  assert.equal(compareStockReports(run,next,r,l,"same").issue,"binding");
  const mismatch={...next,report:{...next.report,mode:"prompt" as const}};
  if(run.report.mode==="schema")assert.equal(compareStockReports(run,mismatch,l,r,"other").rerun,true);
});
test("explicit sampling changes, stop sequences and prompt do not imply a weight update",()=>{
  const a=make(run.source),b=make(next.source);
  const result=compareStockIdentity(parse(a),parse({...b,B:{...b.B,templateHash:hash("compact"),
    temperature:0.5,topP:0.9,stopHash:hash("line"),maxTokens:100}}));
  const altered=result.rows.filter(r=>r.state==="conflict");
  assert.deepEqual(altered.map(r=>r.field),["templateHash","temperature","topP","maxTokens","stopHash"]);
  assert.ok(altered.every(r=>r.side==="B"));
  const missing=compareStockIdentity(a,parse({...b,A:{...b.A,serviceVersion:null,serviceVersionHash:null}}));
  assert.equal(missing.rows.find(v=>v.field==="serviceVersionHash"&&v.side==="A")?.state,"unknown");
  assert.equal(missing.conflicts,0);
});
test("equal aliases never merge lanes and same-key instance reversals are detected",()=>{
  const a=make(run.source);
  const A={...a.A,service:"lm-studio" as const,instanceHash:hash("one")};
  const B={...A,instanceHash:hash("two")};
  const result=compareStockIdentity(parse({...a,A,B}),parse({...a,A:B,B:A}));
  assert.equal(result.swapped,true);
  assert.equal(result.conflicts,2);
  assert.deepEqual(result.rows.filter(r=>r.field==="instanceHash").map(r=>r.side),["A","B"]);
});
test("extended inputs fail closed on inconsistent context, empty responses, invalid decimals or version labels",async()=>{
  const doc=make(run.source);
  assert.deepEqual(await readStockIdentity(new Blob([JSON.stringify(doc)])),doc);
  assert.equal(bindingIssue(doc,{...run.report,A:{...run.report.A,rows:[]}},run.source),"settings");
  for(const change of [{loadedContext:81920},{serviceVersion:"/path/private"},{serviceVersion:"1.2.4"},{topP:2},{maxTokens:0}]){
    const data=JSON.stringify({...doc,A:{...doc.A,...change}});
    await assert.rejects(readStockIdentity(new Blob([data])));
  }
  assert.throws(()=>parseStockIdentity(JSON.stringify(doc).replace("0.25","0.250000000000000000000001")));
  assert.throws(()=>parseStockIdentity(JSON.stringify(doc).replace("4096","4096.0")));
});
test("old identity files remain comparable but cannot certify new fields",()=>{
  const b=make(next.source);
  const lane=({service,modelHash,catalog,resident,reply,quantizationHash,variantHash,maxContext,loadedContext}:typeof b.A)=>
    ({service,modelHash,catalog,resident,reply,quantizationHash,variantHash,maxContext,loadedContext});
  const old=parse({...b,schema:"studio.stock-identity.v1",source:run.source,A:lane(b.A),B:lane(b.B)});
  const comparison=compareStockIdentity(old,b);
  assert.equal(comparison.status,"partial");
  assert.ok(comparison.rows.filter(r=>r.field==="templateHash").every(r=>r.state==="unknown"));
});
