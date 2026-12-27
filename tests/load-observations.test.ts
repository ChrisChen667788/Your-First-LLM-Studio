import test from "node:test";
import assert from "node:assert/strict";
import { classifyAnswer,planLoad } from "../scripts/local-load-plan";
import { describeAnswer } from "../scripts/load-observations";
import { evaluationStream } from "../features/runtime/evaluation-stream";
import { parseLoadFile, parseLocalLoad, maxLoadBytes } from "../features/benchmark/local-load-import";
import { loadReportPayload } from "../features/benchmark/local-load";
import { inspectObservation, observationRows,summarizeObservations } from "../features/benchmark/load-observations";
import { diagnosticFixture } from "./fixtures/load-observations";
import { loadFixture,oldLoad } from "./fixtures/local-load";

function read(data=diagnosticFixture()) {
  const {report,diagnostics}=parseLoadFile(JSON.stringify(data));
  assert.ok(diagnostics);
  return observationRows(report,diagnostics);
}
test("7.0.0-dev.1 · dry runs and execution use v3 by default",()=>{
  for(const flags of [[],["--dry-run"]]) assert.equal(planLoad(["ollama","demo",...flags]).format,"v3");
  assert.throws(()=>planLoad(["ollama","demo","--format","v4"]));
});
test("7.0.0-dev.2 · both previous formats opt out and keep missing observations unknown",()=>{
  for(const [format,file] of [["v1",oldLoad()],["v2",loadFixture()]] as const) {
    assert.equal(planLoad(["vllm","a","--format",format]).format,format);
    assert.equal(parseLoadFile(JSON.stringify(file)).diagnostics,null);
  }
});
test("7.0.0-dev.3 · bind every observation by width and request position including warm-up",()=>{
  const fixture=diagnosticFixture();
  const list=fixture.diagnostics.observations;
  assert.equal(read(fixture)[0].row.index,-1);
  list.reverse();assert.throws(()=>read(fixture));
  list.reverse();list.pop();assert.throws(()=>read(fixture));
});
test("7.0.0-dev.4 · closed schema rejects duplicate, sensitive and impossible fields before projection",()=>{
  const raw=JSON.stringify(diagnosticFixture());
  for(const injection of ['"prompt":40','"answer":"private"','"path":"file"','"source":"buffered"']) {
    assert.throws(()=>parseLocalLoad(raw.replace('"prompt":28',injection+',"prompt":28')));
  }
  for(const edit of [{catalogMs:-1},{mode:"made up"},{prompt:4,cached:8},{width:1},{index:0},{finish:"length"},{finish:"filtered"},{source:"buffered"},{unfenced:"correct"}]) {
    const data=diagnosticFixture();Object.assign(data.diagnostics.observations[0],edit);
    assert.throws(()=>read(data));
  }
});
test("7.0.0-dev.5 · saving v2 keeps every validated score, request and budget and drops diagnostic fields",()=>{
  const a=parseLoadFile(JSON.stringify(diagnosticFixture()));
  const b=parseLoadFile(JSON.stringify(loadReportPayload(a.report)));
  assert.equal(b.diagnostics,null);assert.deepEqual(a.report,b.report);
});
test("7.1.0-dev.1 · recognize a split thought without retaining it",()=>{
  let seen=false;
  const stream=evaluationStream(Date.now(),()=>{seen=true});
  for(const content of ["<thi","nk>unpublished</th","ink>11"]) stream.push({choices:[{delta:{content}}]});
  stream.push({choices:[{finish_reason:"stop"}]});
  assert.equal(stream.finish(new Response()).content,"11");
  assert.ok(seen);
});
test("7.1.0-dev.2 · explicit reasoning channels never become visible text",()=>{
  for(const field of ["thinking","reasoning","reasoning_content"]) {
    let seen=false;
    const stream=evaluationStream(Date.now(),()=>{seen=true});
    stream.push({choices:[{delta:{[field]:"hidden"},finish_reason:"length"}]});
    const result=stream.finish(new Response());
    assert.ok(seen);assert.equal(result.firstVisibleTokenLatencyMs,null);
    assert.equal(result.content,"");
  }
});
test("7.1.0-dev.3 · do not infer thought mode from a signal or a fast answer",()=>{
  const r=read();assert.equal(summarizeObservations(r).missingMode,9);
  assert.equal(summarizeObservations(r).reasoning,1);
});
test("7.1.0-dev.4 · distinguish incomplete visible output from limit before any visible text",()=>{
  const f=diagnosticFixture();const i=f.diagnostics.observations.findIndex(o=>o.finish==="length");
  assert.equal(summarizeObservations(read(f)).cutBefore,1);
  f.diagnostics.observations[i].shape="integer";
  const v=summarizeObservations(read(f));assert.equal(v.limits,1);assert.equal(v.cutBefore,0);
});
test("7.1.0-dev.5 · a failed request must have no interpretation",()=>{
  const f=diagnosticFixture();
  f.status="failed";const b=f.batches[1];
  Object.assign(b.rows.at(-1)!,{firstMs:null,visibleMs:null,tokens:null,outcome:"timeout"});
  const p={...f,...loadReportPayload({...f,schema:"studio.local-load.v2"}),schema:f.schema};
  assert.throws(()=>read(p));
  Object.assign(p.diagnostics.observations,{[p.diagnostics.observations.length-1]:null});
  assert.equal(summarizeObservations(read(p)).failed,1);
});
const shape=(s:string)=>describeAnswer(s,"json",11,"stop").shape;
test("7.2.0-dev.1 · distinguish non-integers from extra prose",()=>{
  assert.equal(describeAnswer("11.0","arithmetic",11,"stop").shape,"decimal");
  assert.equal(describeAnswer("total: 11","arithmetic",11,"stop").shape,"other");
});
test("7.2.0-dev.2 · reject JSON numbers disguised as strings or imprecise decimals",()=>{
  assert.equal(shape('{"total":"11"}'),"type");
  assert.equal(shape('{"total":11.0000000000000001}'),"decimal");
  assert.equal(shape('{"total":11e0}'),"decimal");
});
test("7.2.0-dev.3 · differentiate duplicate keys, wrong key, extra key and invalid syntax",()=>{
  assert.equal(shape('{"total":11,"\\u0074otal":11}'),"duplicate");
  assert.equal(shape('{"sum":11}'),"key");assert.equal(shape('{"total":11,"meta":{}}'),"extra");
  assert.equal(shape('{"total":'),"syntax");
});
test("7.2.0-dev.4 · one fence can explain a failure without changing strict correctness",()=>{
  const fence=String.fromCharCode(96).repeat(3);
  for(const [text,expected] of [['{"total":11}',"correct"],['{"total":12}',"value"],["wrong","format"]]){
    const s=fence+"json\r\n"+text+"\r\n"+fence;
    assert.equal(describeAnswer(s,"json",11,"stop").unfenced,expected);
    assert.equal(classifyAnswer(s,"stop",11,"json"),"format");
  }
});
test("7.2.0-dev.5 · no inferred repair from truncated or filtered text or a mixed explanation",()=>{
  const f=String.fromCharCode(96).repeat(3);
  const s=f+"\n11\n"+f;
  for(const why of ["length","content_filter","max_tokens"]) assert.equal(describeAnswer(s,"arithmetic",11,why).unfenced,null);
  for(const value of [s+s,s+" explanation","before "+s]) assert.equal(describeAnswer(value,"arithmetic",11,"stop").unfenced,null);
});

test("7.3.0-dev.1 · report missing model echoes without inventing a mismatch",()=>{
  const r=read();
  assert.equal(r.filter(x=>x.unconfirmed).length,1);
  assert.equal(summarizeObservations(r).echoed,8);
});
test("7.3.0-dev.2 · separate catalog validation from the remaining wait",()=>{
  assert.equal(read()[1].afterCheck,122);
  const f=diagnosticFixture();
  f.diagnostics.observations[1].catalogMs=null;
  assert.equal(read(f)[1].afterCheck,null);
  f.diagnostics.observations[1].catalogMs=131;
  assert.throws(()=>read(f));
});
test("7.3.0-dev.3 · direct observations retain a real zero and unavailable timing remains missing",()=>{
  const f=diagnosticFixture();
  f.batches[0].rows[0].visibleMs=10;
  const payload=loadReportPayload({...f,schema:"studio.local-load.v2"});
  f.batches=payload.batches;
  assert.equal(read(f)[1].beforeVisible,0);
  assert.equal(read(f).find(r=>r.limit)?.beforeVisible,null);
});
test("7.3.0-dev.4 · input range uses only provided readings",()=>{
  const f=diagnosticFixture();
  f.diagnostics.observations[0].prompt=null;
  f.diagnostics.observations[1].prompt=32;
  assert.deepEqual(summarizeObservations(read(f)).range,[28,32]);
  assert.equal(summarizeObservations(read(f)).promptCount,8);
});
test("7.3.0-dev.5 · cache hits count actual readings, not unreported requests",()=>{
  const f=diagnosticFixture();
  f.diagnostics.observations[0].cached=0;
  const s=summarizeObservations(read(f));assert.equal(s.cacheCount,5);assert.equal(s.cached,4);
});
test("7.4.0-dev.1 · keep warm-up and scheduled requests in separate scopes",()=>{
  const r=read();
  assert.deepEqual(r.map(x=>x.width),[0,1,1,1,1,2,2,2,2]);
  assert.equal(summarizeObservations(r.slice(1)).answered,8);
});
test("7.4.0-dev.2 · reason filters preserve task and level identity",()=>{
  const r=read();
  assert.deepEqual(r.filter(x=>inspectObservation(x,"hidden")).map(x=>[x.width,x.row.index]),[[2,0]]);
  assert.equal(r.filter(x=>inspectObservation(x,"issue")).length,3);
  assert.equal(r.filter(x=>inspectObservation(x,"limit")).length,1);
  assert.equal(r.filter(x=>inspectObservation(x,"cache")).length,4);
});
test("7.4.0-dev.3 · rechecking a fence is a subset of syntax failures only",()=>{
  const f=diagnosticFixture();
  f.diagnostics.observations[4].unfenced="value";
  const r=read(f);assert.equal(r.filter(x=>inspectObservation(x,"structure")).length,2);
  assert.equal(r.filter(x=>inspectObservation(x,"repair")).length,1);
  assert.equal(r.filter(x=>inspectObservation(x,"all")).length,9);
});
test("7.4.0-dev.4 · all supported calls fit in one import with strict metrics",()=>{
  const f=diagnosticFixture();
  const plan={...f.plan,warmups:4,widths:[1,2,4],rounds:32};
  const warmup=Array.from({length:4},(_,i)=>({...f.warmup[0],index:-i-1,startMs:i*7000}));
  const batches=plan.widths.map(width=>({width,wallMs:128000,rows:Array.from({length:128},(_,index)=>({
    ...f.batches[0].rows[0],index,startMs:Math.floor(index/width)*1000,
  }))}));
  const report=loadReportPayload({...f,schema:"studio.local-load.v2",plan,warmup,batches});
  const observations=[{width:0,rows:warmup},...batches].flatMap(b=>b.rows.map(r=>({...f.diagnostics.observations[0],index:r.index,width:b.width})));
  const raw=JSON.stringify({...report,schema:f.schema,diagnostics:{outputLimit:96,observations}},null,2);
  assert.ok(Buffer.byteLength(raw)<maxLoadBytes);
  assert.equal(parseLoadFile(raw).diagnostics?.observations.length,388);
});
test("7.4.0-dev.5 · missing observations never create saved or inferred text",()=>{
  const f=diagnosticFixture();
  const r=read(f);assert.equal(r.filter(x=>inspectObservation(x,"missing")).length,9);
  const old=parseLoadFile(JSON.stringify(loadFixture()));
  assert.equal(old.diagnostics,null);
  assert.equal(JSON.stringify(r).includes("private"),false);
});

test("7.3 · detect a changed revision or quantization after omitted readings",async()=>{
  const {stableGeneration}=await import("../scripts/load-observations");
  const stable=stableGeneration("alpha");
  const evidence=(actualArtifactRevision?:string,actualQuantization?:string)=>({
    actualModel:"alpha",runtimeEvidence:{actualArtifactRevision,actualQuantization},
  });
  assert.equal(stable(evidence("sha256:abcdef79","q4_K")),true);
  assert.equal(stable(evidence()),true);
  assert.equal(stable(evidence("ABCDEF79","Q4_k")),true);
  assert.equal(stable(evidence(undefined,"Q8_K")),false);
  assert.equal(stable(evidence("ABCDEF78")),false);
});

test("synthetic probes never join numeric fragments around malformed or embedded thought markers",()=>{
  const visible=(chunks:string[])=>{
    const stream=evaluationStream(Date.now(),undefined,true);
    chunks.forEach((content,i)=>stream.push({choices:[{delta:{content},finish_reason:i===chunks.length-1?"stop":null}]}));
    return stream.finish(new Response()).content.trim();
  };
  for(const marker of ["</think>","<think>private</think>","<thinking></think></thinking>","<|channel>thoughtx<channel|>"]) {
    const answer='{"total":1'+marker+'2}';
    for(let i=0;i<answer.length;i++)
      assert.throws(()=>visible([answer.slice(0,i),answer.slice(i)]),/reasoning/i);
  }
  assert.equal(visible(["  <th","ink>h<thinking>x</thinking></thi",'nk>{"total":12}']),'{"total":12}');
});
