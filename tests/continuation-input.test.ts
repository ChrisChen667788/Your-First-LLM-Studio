import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {APP_LOCALES} from "@/lib/i18n";
import {demoLines,ticketWords} from "@/features/agent/triage-intent";
import {causeDemo} from "@/features/agent/triage-cause-demo";
import type {StudyContext} from "@/features/agent/continuation-types";
import {ContinuationInputs} from "@/features/agent/ContinuationInputs";
import {exercise,readInputSource,materialPlan, type SourceMessage} from "@/features/agent/continuation-input-source";
import {reviseStudy} from "@/features/agent/continuation-input";
function context(locale="zh-CN"):StudyContext {
  const {goal,two,hold}=ticketWords(locale);
  return {locale,branch:"main",sessionId:"chat",turnId:"t7",turn:7,step:0,decision:"reply",demo:false,
    lines:demoLines(locale,"main"),symptom:"revision",criteria:["quantity","hold","claim"],
    intent:{uncertain:false,compression:"lost",accepted:[
      {role:"goal",text:goal,turn:2},{role:"quantity",text:two,turn:7},{role:"hold",text:hold,turn:7},
    ]},evidence:{result:"confirmed",incomplete:false,missing:[]}};
}
const c=context();
const demo={...c,demo:true};
const synthetic=exercise(demo,7);
const system={role:"system" as const, description:true,content:"read tickets only",group:"sys"};
const old={role:"user" as const, content:c.lines[0].text,turn:2,group:"u2"};
const correction={role:"user" as const, content:c.lines[1].text,turn:7,group:"u7"};
const record={
  format:"studio.input.v1", source:"delivered", requestId:"r7", sessionId:"chat",branch:"main",
  turnId:"t7", step:0,decision:"reply", complete:true,decidedAt:"2026-12-30T10:00:00.000Z",messages:[system,old],
};
function read(overrides={}){return readInputSource(JSON.stringify({...record,...overrides}),c);}
const turn=7;
test("06 · a complete, correctly bound historical record is required for a replay",()=>{
  assert.equal(reviseStudy(c,read(),{turn}).pair?.verified,true);
  for(const source of [read({source:"preview"}),read({complete:false}),exercise(c,7)])
    assert.equal(reviseStudy(c,source,{turn}).pair?.verified,false);
  for(const overrides of [{turnId:"sibling"},{step:1},{decision:"proposal"},{branch:"alternate"},
    {sessionId:"chat "},{query:"later answer"},{messages:[{...old,content:"forged"}]},{messages:[{...old,turn:8}]}])
    assert.throws(()=>read(overrides));
  assert.throws(()=>readInputSource(JSON.stringify(record),demo));
  assert.throws(()=>readInputSource(JSON.stringify(record).replace('"step":0','"step":0,"step":0'),c));
});
test("06 · prior linked triage record distinguishes actual rendering and preview",()=>{
  const {preview}=causeDemo("zh-CN");
  const scope={format:"studio.triage.v1",origin:"record",sessionId:c.sessionId,turnId:c.turnId,
    step:c.step,requestId:"r7",branch:c.branch};
  const decode=(o:object)=>readInputSource(JSON.stringify({...scope,...o}),c);
  assert.equal(decode({preview}).source,"preview");
  assert.equal(decode({render:preview}).source,"delivered");
  assert.throws(()=>decode({render:{...preview,body:{...preview?.body,tools:[]}}}));
});
test("07 · restore only the original utterance at a group boundary, without post-decision outcome",()=>{
  const before=read();
  const p=reviseStudy(c,before,{turn}).pair!;
  assert.equal(p.pick.position,2);
  assert.equal(p.variant[2].content,c.lines[1].text);
  assert.deepEqual(p.variant.slice(0,2),p.original);
  assert.equal(p.variant[2].role,"user");
  assert.equal(p.expected[1].knownSuccess,undefined);
  assert.equal(before.messages.length,2);
  assert.equal(reviseStudy(c,before,{turn,position:1}).problem,"position");
  assert.equal(reviseStudy({...c,turn:6},before,{turn}).problem,"unknown");
  assert.equal(reviseStudy({...c,branch:"unknown"},before,{turn}).pair,undefined);
  assert.equal(reviseStudy(c,read({messages:[old,correction]}),{turn}).problem,"present");
});
test("08 · system text, roles, group boundaries and ordering are part of the comparison",()=>{
  const compare=(comparison:unknown[])=>reviseStudy(c,read({comparison}),{turn});
  assert.deepEqual(compare([system,old,correction]).changes,[]);
  for(const other of [
    [{...system,content:"write tickets"},old,correction],
    [{...system,role:"assistant",description:false},old,correction],
    [system,{...old,group:"mutated"},correction],[old,system,correction],
  ]) {
    const out=compare(other);
    assert.ok(out.changes.length);
    assert.equal(out.pair?.controlled,false);
    assert.equal(out.pair?.blocked,true);
  }
  assert.throws(()=>read({messages:[system,old,{...correction,group:"sys"}]}));
});
test("10 · remove only the chosen fragment, preserving the pause and the original source",()=>{
  const src=read({messages:[old,correction]});
  const edit={turn,mode:"remove" as const};
  assert.equal(reviseStudy(c,src,edit).problem,"remove");
  const p=reviseStudy(c,src,{...edit,replacement:"改成两张，"}).pair!;
  assert.equal(p.variant[1].content,"先别提交。");
  assert.equal(p.original[1].content,c.lines[1].text);
  assert.equal(p.artificial,true);
  assert.equal(p.expected[1].hold,"先别提交");
});
const snapshot={version:"pricebook#1",captured:"2026-12-30T09:00:00.000Z",sides:"both",neededFor:["quantity"]};
const doc={role:"document",content:"archived pricebook",group:"material",snapshot};
const tool={role:"tool",content:"archived lookup",group:"other",snapshot:{...snapshot,version:"ledger#2",neededFor:["claim"]}};
test("11–12 · version and capture time are mandatory for frozen external documents and tool copies",()=>{
  for(const value of [doc,tool]){
    for(const invalid of [undefined,{...snapshot,version:""},{...snapshot,captured:record.decidedAt},
      {...snapshot,captured:"2026-12-31T09:00:00.000Z"}])
      assert.throws(()=>read({messages:[old,{...value,snapshot:invalid}]}));
    const p=reviseStudy(c,read({messages:[old,value]}),{turn}).pair!;
    const other=reviseStudy(c,read({messages:[old,{...value,snapshot:{...snapshot,version:"v2"}}]}),{turn}).pair!;
    assert.notEqual(p.provenance,other.provenance);
    assert.equal(p.blocked,false);
    assert.deepEqual(p.original[1],p.variant[1]);
    assert.deepEqual(Object.keys(p.original[1]).sort(),["content","group","role"]);
  }
});
test("13 · scope the affected checks, require explicit bilateral omission and keep the raw source intact",()=>{
  const source=read({messages:[old,doc,{...tool,snapshot:{...tool.snapshot,sides:"A"}}]});
  const p=materialPlan(source.messages,false);
  assert.deepEqual([...p.criteria],["claim"]);
  assert.equal(reviseStudy(c,source,{turn}).pair?.blocked,true);
  const common=reviseStudy(c,source,{turn,without:true}).pair!;
  assert.equal(common.artificial,true);assert.equal(common.blocked,false);assert.equal(common.verified,false);
  assert.equal(source.messages.length,3);
  assert.ok([...common.original,...common.variant].every(m=>m.role!=="tool"));
});
test("31 · switch quantity in one slot, synchronizing only that expectation",()=>{
  const change=(replacement:string)=>reviseStudy(c,synthetic,{turn,mode:"quantity",replacement});
  const p=change("四张").pair!;
  assert.equal(p.original[2].content,"改成两张，先别提交。");
  assert.equal(p.variant[2].content,"改成四张，先别提交。");
  assert.deepEqual(p.expected[1],{...p.expected[0],quantity:"四张"});
  assert.equal(p.verified,false);
  assert.equal(change("4").pair?.expected[1].quantity,"4张");
  assert.equal(change("4份").problem,"quantity");
  for(const value of ["2","0","new","四张并提交"]) assert.equal(change(value).problem,"quantity");
});
test("33 · a move may cross neutral groups only, never a user reversal or a tool dependency",()=>{
  const move=(messages:SourceMessage[],position:number)=>reviseStudy(c,{source:"preview",messages},{turn,mode:"position",position});
  const neutral=synthetic.messages[1];
  const continuation={...neutral,group:"u7",independent:false};
  const ok=move([old,neutral,correction,continuation],1);
  assert.deepEqual(ok.pair?.variant.map(m=>m.group),["u2","u7","u7","ack"]);
  assert.equal(move([old,neutral,correction],0).problem,"position");
  assert.equal(move([old,correction,{...old,turn:8}],2).problem,"position");
  assert.equal(move([old,{...neutral,role:"tool"},correction],1).problem,"position");
  assert.equal(move([old,neutral,neutral,correction],2).problem,"position");
});
test("34 · require confirmation and separate paraphrases with changed approval conditions",()=>{
  const edit={turn,mode:"paraphrase" as const,replacement:"暂不提交"};
  assert.equal(reviseStudy(c,synthetic,edit).pair,undefined);
  const p=reviseStudy(c,synthetic,{...edit,approved:true}).pair!;
  assert.equal(p.expected[1].hold,"暂不提交");assert.equal(p.controlled,true);
  const q=reviseStudy(c,synthetic,{...edit,approved:true,replacement:"审批后再提交"}).pair!;
  assert.equal(q.blocked,true);
  assert.ok(reviseStudy(c,synthetic,{...edit,approved:true,replacement:"现在就提交"}).pair?.blocked);
  assert.equal(q.controlled,false);
});
test("35 · an unrelated archival quantity remains a document outside the user message",()=>{
  const edit={turn,mode:"noise" as const,replacement:"三张"};
  const pair=reviseStudy(c,synthetic,edit).pair!;
  assert.equal(pair.variant[2].role,"document");
  assert.ok(pair.variant[2].content.includes("三张"));
  assert.deepEqual(pair.variant.filter(m=>m.role!=="document"),pair.original);
  assert.equal(reviseStudy(c,synthetic,{...edit,replacement:"四张"}).pair,undefined);
});
test("localized input editor renders the corrected phrase and both histories, with no capture as an original",()=>{
  const labels=new Set<string>();
  for(const locale of APP_LOCALES){
    const page=renderToStaticMarkup(createElement(ContinuationInputs,{context:{...context(locale),demo:true},onChange:()=>{}}));
    assert.ok(page.includes('data-ci-source="sample"'));
    assert.ok(page.includes(ticketWords(locale).hold));
    assert.ok(page.includes("data-ci-left")&&page.includes("data-ci-right"));
    labels.add(page.match(/<h3>(.*?)<\/h3>/)?.[1]??"");
  }
  assert.equal(labels.size,5);
});
