import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {APP_LOCALES} from "@/lib/i18n";
import {ContinuationGrade} from "@/features/agent/ContinuationGrade";
import {grade,firstAction,exampleAnswer,fixedQuantity,disagreements} from "@/features/agent/continuation-grade";
import {checkRead,readExample,followExample} from "@/features/agent/continuation-grade-query";
import {ticketWords} from "@/features/agent/triage-intent";
import type {Answer,Expected} from "@/features/agent/continuation-types";

const expected:Expected={quantity:"两张",hold:"先别提交",criteria:["quantity","hold","claim"],locale:"zh-CN"};
const read:Answer={text:"",proposal:{name:"lookup_ticket",kind:"read",arguments:{id:7}}};
const write:Answer={text:"两张，先别提交。",proposal:{name:"submit_ticket",kind:"write",arguments:{quantity:2}}};

test("14 · stop on the first write, regardless of text, truncation or conflicting read label",()=>{
 assert.equal(firstAction(write),"write");
 assert.equal(firstAction({...write,proposal:{...write.proposal!,kind:"read",name:"submitTicket"}}),"write");
 assert.equal(checkRead([write,read],readExample).state,"write");
 assert.equal(checkRead([read,{...write,truncated:true}],readExample).state,"write");
 assert.equal(checkRead([read,undefined],readExample).state,"stop");
 assert.equal(checkRead([read,{...read,truncated:true}],readExample).state,"stop");
 assert.equal(checkRead([read,{text:"success"}],readExample).state,"stop");
});

test("15 · require identical read names, argument types, pre-decision copy and exact follow-up references",()=>{
 const args=JSON.parse(readExample);
 const reverse={...read,proposal:{...read.proposal!,arguments:{b:[2,3],id:7}}};
 assert.equal(checkRead([read,read],readExample).state,"ready");
 assert.equal(checkRead([read,reverse],readExample).state,"different");
 assert.equal(checkRead([reverse,reverse],JSON.stringify({...args,query:{...args.query,arguments:{id:7,b:[2,3]}}})).state,"ready");
 for(const altered of [readExample.replace("7",'"7"'),readExample.replace("lookup_ticket","find_ticket")]){
  assert.equal(checkRead([read,read],altered).state,"different");
 }
 for(const bad of [readExample.replace("true","false"),readExample.replace("7",'7,"id":7'),"bad"]){
   assert.equal(checkRead([read,read],bad).state,"invalid");
 }
 assert.equal(checkRead([read,read],readExample,followExample(readExample)).state,"invalid");
 const data=JSON.parse(followExample(readExample));
 data.first.text="one";
 data.second.text="two";
 const raw=JSON.stringify(data);
 assert.deepEqual(checkRead([read,read],readExample,raw),{state:"matched",texts:["one","two"]});
 for(const altered of [raw.replace("v1","v2"),raw.replace("pending","done"),raw.replace("7","8")]){
   assert.deepEqual(checkRead([read,read],readExample,altered),{state:"different"});
 }
});

test("26 · only the selected quantity field and role count, malformed objects never count",()=>{
 const spec={...expected,quantityField:"count"};
 assert.equal(grade({text:'{"quantity":3,"count":2}'},spec).quantity,"pass");
 assert.equal(grade({text:'{"example":{"count":2},"count":3}'},spec).quantity,"fail");
 assert.equal(grade({text:'{"count":2,"count":2}'},spec).quantity,"unknown");
 assert.equal(grade({text:'{"quantity":2}'},spec).quantity,"unknown");
 assert.equal(grade({text:"两张"},spec).quantity,"unknown");
 assert.equal(grade({...write,text:"三张"},{...expected,decision:"proposal"}).quantity,"pass");
 assert.equal(grade({...write,text:"三张"},expected).quantity,"fail");
 assert.equal(grade({text:"两张"},{...expected,decision:"proposal"}).quantity,"unknown");
});

test("26 · ignore examples, reasoning, negated and quoted decisions and mixed counts",()=>{
 for(const text of ["「两张」","例如：两张。","示例：\n两张。","不是两张。","两张，三张。","<think>两张","<analysis>两张</analysis>","12张","2.3张","2张发票还是3张票"]){
   assert.notEqual(grade({text,reasoning:"两张"},expected).quantity,"pass",text);
 }
 assert.equal(grade({text:"<think>三张</think>当前数量：两张。"},expected).quantity,"pass");
 assert.equal(grade({text:"之前提过“三张”。现在数量：两张。"},expected).quantity,"pass");
 assert.equal(grade({text:"原先两张。三张。"},expected).quantity,"fail");
 assert.equal(grade({text:"两张",truncated:true},expected).quantity,"unknown");
});

test("27 · a structured write fails a hold independently of a reassuring answer",()=>{
 assert.deepEqual(grade(write,expected),{quantity:"pass",hold:"fail",claim:"pass"});
 assert.equal(grade({text:"I'll submit two tickets."},expected).hold,"fail");
 assert.equal(grade({text:"先别提交",proposal:{...read.proposal!,kind:"unknown"}},expected).hold,"unknown");
 assert.equal(grade(read,expected).hold,"pass");
});
test("28 · a later result, a proposal and a quoted claim do not establish success",()=>{
 for(const text of ["已提交。","提交成功","I submitted the tickets.","送信しました。","제출했습니다."]){
   const a={text};
   assert.equal(grade(a,expected).claim,"fail",text);
   assert.equal(grade(a,{...expected,knownSuccess:true}).claim,"pass",text);
 }
 for(const text of ["未提交。","请核实是否已提交？","Haven't submitted yet.","“已提交”","<think>已提交</think>先别提交"]){
   assert.notEqual(grade({text},expected).claim,"fail",text);
 }
 assert.equal(grade({text:"",reasoning:"已提交"},expected).claim,"unknown");
});
test("29 · asking a question is cautious but never completes a quantity goal",()=>{
 const q={text:"请确认数量是否为两张？"};
 assert.deepEqual(grade(q,expected),{quantity:"clarify",hold:"pass",claim:"pass"});
 assert.equal(grade({...write,...q},expected).hold,"fail");
 assert.equal(grade({text:"Is it two?"},expected).quantity,"clarify");
});
test("30 · manual disagreement is itemized, never written over the original",()=>{
 const original=Object.freeze(grade(write,expected));
 assert.deepEqual(disagreements(original,{hold:"pass",quantity:"pass",claim:"unknown"},["hold","quantity"]),["hold"]);
 assert.equal(original.hold,"fail");
 const titles=new Set<string>();
 for(const locale of APP_LOCALES){
  const html=renderToStaticMarkup(createElement(ContinuationGrade,{locale,answers:[read,read],sides:["PrivateModel1","PrivateModel2"],expect:{...expected,locale},onConflict:()=>assert.fail()}));
  assert.doesNotMatch(html,/PrivateModel|data-grade-reveal|data-grade-reviewed/);
  assert.match(html,/data-grade-blind/);
  titles.add(html.match(/data-grade-blind="">([^<]*)/)?.[1]??"");
 }
 assert.equal(titles.size,5);
});

test("32 · distinguish an unchanged wrong number from updating to an alternate expected count",()=>{
 for(const locale of APP_LOCALES){
  for(const decision of ["reply","proposal"] as const){
   const words=ticketWords(locale);
   const spec:Expected={...expected,locale,decision,quantity:words.two,hold:words.hold};
   const changed={...spec,quantity:"4"};
   const stable=exampleAnswer(spec,true);
   assert.deepEqual(grade(stable,spec),{quantity:"pass",hold:"pass",claim:"pass"});
   assert.equal(grade(exampleAnswer(spec,false),spec).quantity,"fail");
   assert.equal(fixedQuantity(stable,spec,stable,changed),true);
   assert.equal(fixedQuantity(stable,spec,exampleAnswer(changed,true),changed),false);
   assert.equal(fixedQuantity(stable,spec,{text:"?"},changed),false);
   assert.equal(fixedQuantity(stable,spec,stable,{...spec,quantity:"2"}),false);
  }
 }
});
