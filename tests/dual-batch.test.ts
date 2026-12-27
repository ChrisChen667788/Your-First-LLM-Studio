import assert from "node:assert/strict";
import test from "node:test";
import {
  compareDual,changes,differences,dualSummary,dualView,initialTrial,pairDual,restoreTrial,reviseTrial,
} from "../features/benchmark/dual-batch";
import { pairBatch, batchLines, batchBytes, BatchError } from "../features/benchmark/personal-json-batch";
import { defaultPolicy, switches } from "../features/benchmark/personal-json-check";

const expected=(id:string,count=1)=>JSON.stringify({custom_id:id,expected:{stock:count}});
const answer=(id:string,count=1)=>JSON.stringify({custom_id:id,status:"complete",output:{stock:count}});
const incomplete=(id:string,status:string)=>JSON.stringify({custom_id:id,status});
const ref=["p1","p2","p3"].map(id=>expected(id)).join("\n");
const A=[answer("p1"),answer("p2"),answer("p3",0)].join("\n");
const B=[answer("p3"),answer("p1"),answer("p2",0)].join("\n");

test("8.20 · dual mode reuses the reference while preserving original single comparisons",()=>{
  const dual=pairDual(ref,A,B);
  assert.deepEqual(dual.A,pairBatch(ref,A));
  assert.deepEqual(dual.B,pairBatch(ref,B));
  assert.deepEqual(compareDual(dual).rows.map(r=>r.B.observed?.line),[2,3,1]);
});
test("8.20 · all three streams have their own independent row and UTF-8 limits",()=>{
  for(const [content,code] of [[Array(129).fill("{}").join("\n"),"many"],["中".repeat(batchBytes/2),"oversize"],["  ","empty"]]){
    const args:[string,string,string]=[ref,A,B];
    for(let i=0;i<args.length;i++){
      const old=args[i];args[i]=content;
      assert.throws(()=>pairDual(...args),e=>e instanceof BatchError&&e.code===code);
      args[i]=old;
    }
  }
});
test("8.21 · only the affected ID and side lose evidence on repeated answers",()=>{
  const duplicate=compareDual(pairDual(ref,A,B+"\n"+answer("p2")));
  assert.deepEqual(duplicate.rows.map(r=>r.trial),["passed","gap","recovery"]);
  assert.deepEqual(duplicate.unpaired.B.map(r=>r.observed?.line),[3,4]);
  assert.equal(duplicate.rows[1].A.status,"pass");
  assert.equal(duplicate.rows[1].B.status,"duplicate");
  assert.equal(duplicate.A.trialPassed,2);
  assert.equal(duplicate.B.trialPassed,2);
});
test("8.21 · duplicated expected rows remain separate unscored tasks",()=>{
  const r=compareDual(pairDual(ref+"\n"+expected("p1"),A,B));
  assert.deepEqual(r.rows.map(row=>row.base),["gap","regression","recovery","gap"]);
  assert.equal(r.unpaired.A.length,1);
  assert.equal(r.unpaired.B.length,1);
});
test("8.21 · extra and invalid orphan replies cannot increase the shared denominator",()=>{
  const r=compareDual(pairDual(ref,A+"\n[]",B+"\n"+answer("extra")+"\n"+answer("p1")));
  assert.equal(r.rows.length,3);
  assert.deepEqual(r.unpaired.A.map(item=>item.status),["invalid"]);
  assert.deepEqual(r.unpaired.B.map(item=>item.status),["duplicate","extra","duplicate"]);
  assert.equal(r.trial.gap,1);
  assert.equal(r.trial.recovery,1);
  assert.equal(r.trial.regression,1);
});
test("8.21 · missing, invalid, failed and partial remain distinct causes",()=>{
  const raw=ref+"\n"+expected("p4");
  const bad=[incomplete("p1","error"),incomplete("p2","partial"),incomplete("p3","unknown")].join("\n");
  const review=compareDual(pairDual(raw,A,bad));
  assert.equal(review.trial.gap,4);
  assert.deepEqual(review.rows.map(r=>r.B.status),["error","partial","invalid","missing"]);
  assert.equal(review.rows[2].B.fault,"status");
});
test("8.22 · equal scores hide a regression and recovery, never infer a pass on missing B",()=>{
  const review=compareDual(pairDual(ref,A,B));
  assert.equal(review.A.baselinePassed,2);
  assert.equal(review.B.baselinePassed,2);
  assert.deepEqual(review.rows.map(r=>r.base),["passed","regression","recovery"]);
  assert.deepEqual(dualView(review,"regression").map(r=>r.expected.line),[2]);
  assert.equal(dualView(review,"persistent").length,0);
  const missing=compareDual(pairDual(ref,A,B.split("\n").slice(0,-1).join("\n")));
  assert.deepEqual(missing.rows.map(r=>r.base),["passed","gap","recovery"]);
  assert.equal(missing.trial.regression,0);
});
test("8.22 · expose a shift between two failing fields without ever grouping by error ordinal",()=>{
  const e='{"custom_id":"A","expected":{"left":0,"right":0}}';
  const a='{"custom_id":"A","status":"complete","output":{"left":1,"right":0}}';
  const b='{"custom_id":"A","status":"complete","output":{"right":1}}';
  const review=compareDual(pairDual(e,a,b));
  assert.equal(review.trial.persistent,1);
  assert.deepEqual(differences(review.rows[0]).map(f=>[f.path,f.A?.issue,f.B?.issue]),[
    ["/left","value","missing"],["/right","match","value"],
  ]);
});
test("8.22 · mixed duplicate keys, repeated IDs, extra replies and reversals partition every expected row once",()=>{
  const raw='{"custom_id":"p1","custom_id":"p3","status":"complete","output":{"stock":1}}';
  const review=compareDual(pairDual(ref+"\n[]",A+"\n"+raw,B+"\n"+answer("orphan")));
  assert.equal(review.rows.length,4);
  assert.equal(review.trial.gap,3);
  assert.equal(review.trial.regression,1);
  assert.equal(review.unpaired.B.length,1);
});
test("8.23 · independent optional IDs cannot exempt missing fields across replies",()=>{
  const e=expected("x"),s='{"custom_id":"x","status":"complete","output":{}}';
  const review=compareDual(pairDual(e,s,s),{...defaultPolicy,optional:[1]});
  assert.equal(review.trial.persistent,1);
});
test("8.23 · one policy for two answers, all rule combinations, four pass counts, disjoint classifications",()=>{
  const e='{"custom_id":"x","expected":{"a":[1,2],"b":"v","c":1.0}}';
  const a='{"custom_id":"x","status":"complete","output":{"c":1,"a":[1,2],"b":"v"}}';
  const b='{"custom_id":"x","status":"complete","output":{"a":[2,1],"b":" v","c":1.0,"d":[]}}';
  const input=pairDual(e,a,b);
  for(let i=0;i<32;i++){
    const rule={...defaultPolicy};
    switches.forEach((k,n)=>{rule[k]=!!(i&(1<<n));});
    const view=compareDual(input,rule);
    const summary=dualSummary(view);
    assert.deepEqual([summary.base.A,summary.base.B],[1,0]);
    assert.deepEqual([summary.trial.A,summary.trial.B],[Number(!rule.keys&&!rule.notation),Number(rule.trim&&rule.arrays&&rule.extras)]);
    assert.equal(dualView(view,"changed").length,Number(!summary.trial.A||!!summary.trial.B));
    for(const tally of [summary.base,summary.trial])
      assert.equal(changes.reduce((v,k)=>v+tally[k],0),summary.expected);
  }
});
test("8.23 · trial-only changes remain visible when the other side lacks evidence",()=>{
  const e=expected("p1");
  const review=compareDual(pairDual(e,answer("p1").replace("1}","1.0}"),answer("orphan")),{...defaultPolicy,notation:true});
  assert.equal(review.trial.gap,1);
  assert.equal(dualView(review,"changed").length,1);
  const field=differences(review.rows[0])[0];
  assert.equal(field.A?.base,true);
  assert.equal(field.A?.trial,false);
  assert.equal(field.B,undefined);
});
test("8.23 · undo all edits restores the pre-trial row, filter and rules",()=>{
  const original={...initialTrial,filter:"gap" as const,index:2};
  const first=reviseTrial(original,{...defaultPolicy,arrays:true});
  const second=reviseTrial({...first,filter:"changed",index:8},{...first.rule,keys:true});
  assert.equal(second.index,0);
  assert.deepEqual(restoreTrial(second),original);
});
test("8.28 · line offsets reference each original side across BOM, CRLF and shuffled rows",()=>{
  const [e,a,b]=[ref,A,B].map(text=>"\uFEFF"+text.replaceAll("\n","\r\n"));
  const row=compareDual(pairDual(e,a,b)).rows[1];
  assert.equal(e.slice(row.expected.start,row.expected.end),expected("p2"));
  assert.equal(a.slice(row.A.observed!.start,row.A.observed!.end),answer("p2"));
  assert.equal(b.slice(row.B.observed!.start,row.B.observed!.end),answer("p2",0));
});
test("8.28 · select a subset without changing totals or including task IDs, field names or private values",()=>{
  const e='{"custom_id":"private-id","expected":{"private-key":"private-target"}}';
  const a='{"custom_id":"private-id","status":"complete","output":{"private-key":"private-answer"}}';
  const review=compareDual(pairDual(ref+"\n"+e,A+"\n"+a,B+"\n"+a));
  assert.equal(dualView(review,"persistent").length,1);
  const summary=dualSummary(review);
  const tally={passed:1,persistent:1,regression:1,recovery:1,gap:0,A:2,B:2};
  assert.deepEqual(summary,{schema:"studio.dual-json-counts.v1",expected:4,comparable:4,changed:0,base:tally,trial:tally});
  assert.doesNotMatch(JSON.stringify(summary),/private|stock|path|custom_id|extras/);
});
test("8.29 · 128 shuffled rows with adjacent 64-bit numbers compare exactly",()=>{
  const n=batchLines;
  const lines=Array.from({length:n},(_,i)=>'{"custom_id":"x'+i+'","expected":{"id":9223372036854775807}}');
  const right=lines.map(s=>s.replace('"expected"', '"status":"complete","output"')).reverse().join("\n");
  const review=compareDual(pairDual(lines.join("\n"),right,right.replace("807","806")));
  assert.equal(review.A.trialPassed,128);
  assert.equal(review.B.trialPassed,127);
  assert.equal(dualView(review,"regression")[0].expected.line,128);
});
