import test from "node:test";
import assert from "node:assert/strict";
import {
  assessBatch,batchBytes,batchLines,batchSummary,batchView,checkBatchText,pairBatch,readBatchFile,
} from "../features/benchmark/personal-json-batch";
import { defaultPolicy } from "../features/benchmark/personal-json-check";

const expected=(custom_id:unknown,expected:unknown={v:1})=>JSON.stringify({custom_id,expected});
const output=(custom_id:unknown,output:unknown={v:1},status="complete")=>JSON.stringify({custom_id,output,status});
const lines=(...entries:string[])=>entries.join("\n");
const count=(a:string,b:string)=>assessBatch(pairBatch(a,b)).counts;

test("8.10.1 · bounded local UTF-8, BOM and line endings",async()=>{
  const text=lines(expected("a"),expected("b"));
  assert.equal(await readBatchFile(new Blob(["\uFEFF"+text.replace("\n","\r\n")])),text);
  await assert.rejects(readBatchFile(new Blob([new Uint8Array([0xff])])),/encoding/);
  await assert.rejects(readBatchFile(new Blob(["a".repeat(batchBytes+1)])),/oversize/);
});
test("8.10.2 · pasted lines retain interior blanks but ignore one final newline",()=>{
  assert.equal(checkBatchText("x\n\ny\n").lines.length,3);
  assert.equal(count(lines(expected("a"),"",expected("b")),lines(output("b"),output("a"))).invalid,1);
  assert.throws(()=>checkBatchText("  \n"),/empty/);
  assert.throws(()=>checkBatchText("x\n".repeat(batchLines+1)),/many/);
  assert.throws(()=>checkBatchText("测".repeat(batchBytes/2)),/oversize/);
});
test("8.10.3 · reject native API batch envelopes, unknown keys, conflicting IDs and missing completion markers",()=>{
  for (const source of [
    '{"custom_id":"A","url":"/v1/responses","body":{"input":"text"}}',
    '{"custom_id":"A","response":{"body":{}}}',
    '{"custom_id":"A","output":{},"status":"complete","other":1}',
    '{"custom_id":"A","output":{}}',
    '{"custom_id":"A","custom_id":"A","status":"complete","output":{}}',
  ]) assert.equal(count(expected("A",{}),source).trialPassed,0);
});
test("8.10.4 · preserve original raw numbers for nested payloads and encoded JSON strings",()=>{
  const a='{"custom_id":"id","expected":{"n":9007199254740993,"fee":2.50}}';
  const b=output("id",'{"n":9007199254740992,"fee":2.5}');
  assert.deepEqual(pairBatch(a,b)[0].checks?.map(c=>c.issue),["value","notation"]);
  assert.equal(count(a,output("id",'{"n":9007199254740993,"fee":2.50}')).trialPassed,1);
});
test("8.10.5 · reject excess row or check size without grading truncated input",()=>{
  assert.equal(count(expected("x"),output("x","x".repeat(12001))).trialPassed,0);
  const records=Array(180).fill(1);
  const a=Array.from({length:100},(_,i)=>expected(String(i),records));
  const b=Array.from({length:100},(_,i)=>output(String(i),records));
  assert.throws(()=>pairBatch(lines(...a),lines(...b)),/dense/);
});
test("8.11.1 · exact identifiers pair out of order without case, whitespace or Unicode normalization",()=>{
  const names=["A","a"," A","é","e\u0301","__proto__"];
  const a=names.map(id=>expected(id,[id]));
  const b=names.map(id=>output(id,[id])).reverse();
  const x=assessBatch(pairBatch(lines(...a),lines(...b)));
  assert.deepEqual(x.rows.map(r=>r.observed?.line),[6,5,4,3,2,1]);
  assert.equal(x.counts.trialPassed,6);
});
test("8.11.2 · never choose a winner for duplicate, empty, numeric or ambiguous IDs",()=>{
  for (const id of ["","  ",1,"a".repeat(129),"a\u0000"]) assert.equal(count(expected(id),output(id)).reviewed,0);
  assert.equal(count(expected("a"),lines(output("a"),output("a"))).duplicate,3);
  assert.equal(count(lines(expected("a"),expected("a")),output("a")).reviewed,0);
  const malformed='{"custom_id":"a","output":{"x":1,"x":1},"status":"complete"}';
  assert.equal(count(expected("a"),lines(malformed,output("a"))).reviewed,0);
});
test("8.11.2 · quarantine every top-level ID in duplicate-key and oversized records on either side",()=>{
  const repeated='{"custom_id":"a","cu\\u0073tom_id":"b","output":{"custom_id":"c","v":999}}';
  const large=JSON.stringify({output:[{custom_id:"c",note:"x".repeat(12001)}],custom_id:"a"});
  for (const invalid of [repeated,large]) {
    const a=lines(expected("a"),expected("b"),expected("c"));
    const b=lines(output("c"),output("b"),output("a"));
    for(const problem of [count(lines(invalid,a),b),count(a,lines(invalid,b))]) {
      assert.equal(problem.trialPassed,invalid===large?2:1);
      assert.equal(problem.reviewed,problem.trialPassed);
      assert.ok(problem.duplicate>=2);
    }
  }
});
test("8.11.3 · retain missing and extra IDs as separate rows without counting extras as passes",()=>{
  const c=count(lines(expected("a"),expected("b")),lines(output("c"),output("b")));
  assert.deepEqual([c.expected,c.reviewed,c.missing,c.extra,c.trialPassed],[2,1,1,1,1]);
});
test("8.11.4 · partial, provider error and broken nested replies stay separate, other rows still grade",()=>{
  const a=["a","b","c","d"].map(k=>expected(k));
  const c=count(lines(...a),lines(output("b",undefined,"error"),output("c",'{"x":'),output("a"),output("d",{v:1},"partial")));
  assert.deepEqual([c.expected,c.reviewed,c.error,c.partial,c.invalid,c.trialPassed],[4,1,1,1,1,1]);
});
test("8.11.5 · use all expected rows including invalid rows as the denominator",()=>{
  const c=count(lines(expected("a"),"bad",expected("b")),lines(output("b"),output("a")));
  assert.deepEqual([c.expected,c.reviewed,c.trialPassed,c.invalid],[3,2,2,1]);
});
test("8.12.1 · shared switches never carry over one-off optional exemptions from a different pair",()=>{
  const a=lines(expected("a"),expected("b",[1,2]));
  const b=lines(output("a",{}),output("b",[2,1]));
  const x=assessBatch(pairBatch(a,b),{...defaultPolicy,arrays:true,optional:[1]});
  assert.equal(x.counts.trialPassed,1);
  assert.equal(x.counts.baselinePassed,0);
  assert.equal(batchView(x,"changed")[0].expected?.line,2);
});
test("8.12.2 · filter complete, changed and unresolved rows without changing counts",()=>{
  const pairs=pairBatch(lines(expected("a"),expected("b"),expected("c")),lines(output("b"),output("a",{v:2})));
  const x=assessBatch(pairs);
  assert.deepEqual(batchView(x,"attention").map(row=>row.status),["fail","missing"]);
  assert.equal(batchView(x,"all").length,3);
  assert.equal(batchView(x,"pass").length,1);
  assert.equal(batchView(x,"changed").length,0);
});
test("8.12.3 · original line selection preserves multibyte source, even after reordering",()=>{
  const a="\uFEFF"+lines(expected("🛒"),expected("b"));
  const b="\uFEFF"+lines(output("b"),output("🛒")).replace("\n","\r\n");
  const row=pairBatch(a,b)[0];
  assert.equal(b.slice(row.observed!.start,row.observed!.end),output("🛒"));
  assert.equal(a.slice(row.expected!.start,row.expected!.end),expected("🛒"));
});
test("8.12.4 · anonymous export omits IDs, response data, keys, paths and line numbers",()=>{
  const x=assessBatch(pairBatch(expected("PRIVATE",{CANARY:1}),output("PRIVATE",{CANARY:2})));
  const summary=batchSummary(x);
  assert.doesNotMatch(JSON.stringify(summary),/PRIVATE|CANARY|path|start|end|output/);
  assert.equal(summary.expected,1);
  assert.equal(summary.trialPassed,0);
  assert.ok(Object.entries(summary).every(([k,v])=>k==="schema" || Number.isInteger(v)));
});
test("8.12.5 · replacement batch uses fresh state and keeps raw IDs and values out of review data",()=>{
  const a=expected("LOCAL-CANARY"),b=output("LOCAL-CANARY",{v:1,extra:"PRIVATE-VALUE"});
  const x=pairBatch(a,b);
  assert.doesNotMatch(JSON.stringify(x),/LOCAL-CANARY|PRIVATE-VALUE/);
  assert.equal(assessBatch(x,{...defaultPolicy,extras:true}).counts.trialPassed,1);
  assert.equal(assessBatch(pairBatch(a,b)).counts.trialPassed,0);
});
