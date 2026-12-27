import assert from "node:assert/strict";
import test from "node:test";
import {compareDual,dualSummary,pairDual} from "../features/benchmark/dual-batch";
import {inspectReply} from "../features/benchmark/reply-inspector";
import {batchLines} from "../features/benchmark/personal-json-batch";

const complete=(id:number,text:string)=>JSON.stringify({custom_id:String(id),status:"complete",output:text});
const raw=(amount:string)=>'{"serial":'+amount+'}';
const choice=(content:string,reason="stop")=>JSON.stringify({choices:[{index:0,finish_reason:reason,
  message:{role:"assistant",content,reasoning_content:"private-trace"}}]});
test("8.29 · a full, shuffled batch keeps adjacent long numbers distinct at both review entrances",()=>{
  const ids=Array.from({length:batchLines},(_,i)=>i+1);
  const value=(id:number)=>raw("9".repeat(320)+id);
  const expected=ids.map(id=>JSON.stringify({custom_id:String(id),expected:value(id)})).join("\n");
  const a=ids.map(id=>complete(id,value(id===127?126:id))).reverse().join("\n");
  const b=ids.map(id=>complete(id,value(id===128?127:id))).join("\r\n");
  const review=compareDual(pairDual(expected,a,b));
  assert.deepEqual(review.trial,{passed:126,persistent:0,regression:1,recovery:1,gap:0});
  assert.equal(review.rows[126].A.observed?.line,2);
  assert.equal(review.rows[127].trial,"regression");
  const seen=inspectReply(choice(value(127)),{expected:value(128)});
  assert.equal(seen.selected?.strict,"pass");
  assert.equal(seen.selected?.fields?.failed,1);
  assert.doesNotMatch(JSON.stringify([seen,dualSummary(review)]),/private-trace|999999|serial/);
  assert.throws(()=>pairDual(expected+'\n{}',a,b));
});
test("8.29 · valid JSON with a different business value stays distinct from missing evidence",()=>{
  const expected='{"custom_id":"2","expected":{"units":24}}';
  const original=complete(2,'{"units":24}');
  const alt='{"units":-1}';
  const check=inspectReply(choice(alt),{expected:'{"units":24}'}).selected!;
  assert.equal(check.fields?.failed,1);
  assert.equal(compareDual(pairDual(expected,original,complete(2,alt))).base.regression,1);
  assert.notEqual(inspectReply(choice(alt,"length")).selected?.strict,"pass");
  assert.equal(compareDual(pairDual(expected,original,'{"custom_id":"2","status":"partial"}')).base.gap,1);
});
