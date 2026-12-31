import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {APP_LOCALES} from "@/lib/i18n";
import {ContinuationConfig} from "@/features/agent/ContinuationConfig";
import {chatInput, configExample, emptySide,localSide,pairHashes,readConfig, reviewConfig,type Preset} from "@/features/agent/continuation-config";
import type {InputPair} from "@/features/agent/continuation-types";

const context={sessionId:"s1",turnId:"t7",step:0};
const expected={criteria:["quantity" as const],locale:"en"};
const pair:InputPair={original:[{role:"user",content:"Three"}],
  variant:[{role:"user",content:"Three"},{role:"user",content:"Two. Wait for approval."}],
  pick:{turn:7,position:1,mode:"restore"},verified:true,controlled:true,blocked:false,artificial:false,
  expected:[expected,expected]};
const profiles=(preset:Preset="matched")=>configExample(pair,"B",preset,context);
const record=(sides:unknown)=>JSON.stringify({format:"studio.continuation.config.v1",origin:"record",...context,sides});

test("09 · reserve + delivered input, dropped positions and capacity on either side",async()=>{
 const sides=await profiles();
 sides[1].window=200;
 sides[1].observed![0].tokens=72;
 sides[1].observed![1].tokens=73;
 const result=await reviewConfig(pair,sides,context);
 assert.equal(result.review.level,"blocked");
 assert.deepEqual(result.findings.filter(f=>f.level==="blocked").map(f=>[f.side,f.column]),[[1,1]]);
 assert.deepEqual((await reviewConfig(pair,await profiles("trim"),context)).findings[0].positions,[1]);
 assert.equal((await reviewConfig(undefined,sides,context)).review.runnable,false);
});

test("16 · settings import requires the source, stable schema and exact instructions",async()=>{
 const sides=await profiles();
 const raw=record(sides);
 assert.deepEqual(readConfig(raw,context),sides);
 assert.throws(()=>readConfig(raw,{...context,turnId:"t6"}));
 assert.throws(()=>readConfig(raw.replace('"step":0','"step":1,"step":0'),context));
 assert.throws(()=>readConfig(raw.replace('"step":0','"step":0,"endpoint":"x"'),context));
 const foreign=await reviewConfig(pair,await profiles("foreign"),context);
 assert.equal(foreign.review.level,"blocked");
 assert.equal(foreign.findings[0].key,"source");
 sides[1].received="injected";
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"blocked");
});

test("17 · actual budget is distinct from default and request, missing values never prove equality",async()=>{
 const sides=await profiles();
 sides[1].thinking.default="high";
 sides[1].output.selected=300;
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"model");
 sides[1].thinking.actual="medium";
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"bundle");
 delete sides[1].output.actual;
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"unknown");
});

test("18 · state restoration requires the full pair of ordered input hashes",async()=>{
 const sides=await profiles();sides[0].history="state";
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"unknown");
 sides[0].restored=[...await pairHashes(pair)];
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"bundle");
 sides[0].restored.reverse();
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"blocked");
});

test("19 · different delimiters are allowed but roles, tool definitions and actual inputs are binding",async()=>{
 const sides=await profiles();
 assert.notEqual(sides[0].controlTokens,sides[1].controlTokens);
 assert.equal((await reviewConfig(pair,sides,context)).review.level,"model");
 assert.equal((await reviewConfig(pair,await profiles("roles"),context)).review.level,"blocked");
 sides[0].observed![1].tools="e".repeat(64);
 assert.equal((await reviewConfig(pair,sides,context)).findings[0].key,"tools");
 assert.ok((await reviewConfig({...pair,variant:[...pair.variant].reverse()},sides,context)).findings.some(f=>f.key==="input"));
});

test("20 · known engine, parser, hardware, quantization changes constrain attribution to the bundle",async()=>{
 const sides=await profiles();
 const before=await reviewConfig(pair,sides,context);
 for(const field of ["engine","parser","hardware","quantization"] as const){
   const copy=structuredClone(sides);
   copy[1][field]="different";
   const result=await reviewConfig(pair,copy,context);
   assert.equal(result.review.level,"bundle");
   assert.deepEqual(result.findings.map(f=>f.key),[field]);
   assert.equal(before.review.sides[0].fingerprint,result.review.sides[0].fingerprint);
   assert.notEqual(before.review.sides[1].fingerprint,result.review.sides[1].fingerprint);
 }
 assert.equal((await reviewConfig({...pair,verified:false},sides,context)).review.level,"unknown");
});

test("24 · previews, manual estimates, identical artifacts, unsafe roles and overflows cannot arm inference",async()=>{
 const a={model:"alpha:1b",version:"0.1.0",fingerprint:"a".repeat(64),quantization:"Q4"};
 const b={...a,model:"beta:2b",fingerprint:"b".repeat(64)};
 const left=localSide(a),right=localSide(b);
 assert.equal((await reviewConfig(pair,[left,right],context,[a,b])).review.runnable,true);
 assert.equal((await reviewConfig(pair,[emptySide("alpha"),emptySide("beta")],context)).review.runnable,false);
 assert.equal((await reviewConfig(pair,[left,right],context,[a,{...b,fingerprint:a.fingerprint}])).review.runnable,false);
 assert.equal((await reviewConfig({...pair,blocked:true},[left,right],context,[a,b])).review.runnable,false);
 for(const role of ["tool","document","system"] as const) assert.equal(chatInput([...pair.original,{role,content:"data"}]),false);
 assert.equal(chatInput([{role:"user",content:"字".repeat(2000)}]),false);
});

test("47 · setup can render in five languages before any inputs are chosen",()=>{
 const render=(locale:string)=>renderToStaticMarkup(createElement(ContinuationConfig,{locale,demo:false,onChange:()=>{}}));
 assert.equal(new Set(APP_LOCALES.map(render)).size,5);
});
