import test from "node:test";
import assert from "node:assert/strict";
import { inspectReply } from "../features/benchmark/reply-inspector";
import { personalJsonLimit } from "../features/benchmark/personal-json-document";

const a={name:"private-stock",arguments:{qty:3}};
const b={name:"private-check",arguments:{qty:8}};
function proposal(name:string,args:string) {return {name,arguments:args};}
function plan(items:unknown[]){return JSON.stringify(items);}
type Fn=ReturnType<typeof proposal>;
function actual(item:typeof a){return proposal(item.name,JSON.stringify(item.arguments));}
function inspect(toolPlan:string,items:Fn[],finish_reason:string|null=items.length?"tool_calls":"stop",required=false){
  const tool_calls=items.map((fn,index)=>({type:"function",id:"private-call-"+index,function:fn}));
  const message={role:"assistant",tool_calls,content:items.length?null:"No call"};
  const raw=JSON.stringify({choices:[{index:0,finish_reason,message}]});
  const report=inspectReply(raw,{toolPlan,required}).selected!.toolPlan!;
  assert.doesNotMatch(JSON.stringify(report),/private-|No call|qty|9007199/);
  return report;
}
function results(...params:Parameters<typeof inspect>){
  const report=inspect(...params);
  assert.ok(!report.issue);
  return report;
}
test("9.14 · valid object arguments only, unknown members and ambiguous spelling rejected",()=>{
  for(const [body,issue] of [
    ["{}","array"],["[false]","entry"],[plan([{...a,other:1}]),"entry"],
    [plan([{...a,optional:"true"}]),"optional"],[plan([{...a,arguments:"{}"}]),"arguments"],
    [plan([{...a,arguments:[]}]),"arguments"],[plan([{...a,name:""}]),"name"],
    [plan([{...a,name:"a".repeat(129)}]),"name"],[plan([{...a,name:"aa aa"}]),"name"],
    [String.raw`[{"name":"test","arguments":{"v":1,"\u0076":1}}]`,"duplicate"],
  ])assert.equal(inspect(body,[]).issue,issue);
});
test("9.14 · 32 entries and 12k size limits reject excess before scoring",()=>{
  assert.equal(results(plan(Array(32).fill(a)),Array(32).fill(actual(a))).matched,32);
  assert.equal(inspect(plan(Array(33).fill(a)),[]).issue,"count");
  assert.equal(inspect("[]".padEnd(personalJsonLimit+1),[]).issue,"limit");
  assert.equal(inspect('["x",',[]).issue,"incomplete");
});
test("9.14 · optional calls may be absent, but actual arguments remain mandatory",()=>{
  const rule=plan([{...a,optional:true},b]);
  const absent=results(rule,[actual(b)]);
  assert.ok(absent.pass);
  assert.equal(absent.skipped,1);
  assert.deepEqual(absent.rows.map(r=>r.status),["skipped","matched"]);
  const mismatch=results(rule,[proposal(a.name,'{"qty":2}'),actual(b)]);
  assert.equal(mismatch.pass,false);
  assert.equal(mismatch.rows[0].status,"mismatch");
});
test("9.14 · an empty list means no calls and cannot override a required tool flag",()=>{
  assert.ok(results("[]",[]).pass);
  assert.equal(results("[]",[actual(a)]).pass,false);
  const required=results("[]",[],"stop",true);
  assert.equal(required.pass,false);
  assert.equal(required.finishBlocked,true);
});
test("9.15 · repeat by name and occurrence, never by the arguments that happen to match",()=>{
  const same={name:a.name,arguments:b.arguments};
  const rule=plan([a,same,b]);
  const good=results(rule,[actual(a),actual(same),actual(b)]);
  assert.deepEqual(good.rows.map(r=>r.actual),[1,2,3]);
  assert.ok(good.pass);
  const wrong=results(rule,[actual(same),actual(a),actual(b)]);
  assert.deepEqual(wrong.rows.map(r=>r.status),["mismatch","mismatch","matched"]);
  assert.equal(wrong.pass,false);
  const skipped=results(plan([{...a,optional:true},same]),[actual(same)]);
  assert.deepEqual(skipped.rows.map(r=>r.status),["mismatch","missing"]);
});
test("9.15 · extra and missing calls can coexist even with equal counts",()=>{
  const swapped=results(plan([a,b]),[actual(a),actual(a)]);
  assert.deepEqual(swapped.rows.map(row=>row.status),["matched","missing","extra"]);
  assert.equal(swapped.actual,swapped.expected);
  assert.equal(swapped.pass,false);
  assert.equal(results(plan([a]),[actual({...a,name:a.name.toUpperCase()})]).pass,false);
});
test("9.15 · conflicting relative order flags both matched slots and leaves the rest alone",()=>{
  const r=results(plan([a,b,a]),[actual(b),actual(a),actual(a)]);
  assert.deepEqual(r.rows.map(row=>row.reordered),[true,true,false]);
  assert.equal(r.matched,1);
  assert.equal(r.pass,false);
  const miss=results(plan([b,a]),[actual(a)]);
  assert.deepEqual(miss.rows.map(row=>row.reordered),[false,false]);
  assert.equal(miss.pass,false);
});
test("9.15 · exact decimals and large integers with different token spellings stay distinct",()=>{
  const raw='[{"name":"private-stock","arguments":{"qty":9007199254740993,"cost":2.50}}]';
  const large=results(raw,[proposal(a.name,'{"cost":2.5,"qty":9007199254740992}')]);
  assert.equal(large.pass,false);
  assert.deepEqual(large.rows[0].differences.map(d=>d.issue),["keys","value","notation"]);
  const corrected=results(raw,[proposal(a.name,'{"cost":2.5,"qty":9007199254740993}')]);
  assert.equal(corrected.pass,true);
  assert.deepEqual(corrected.rows[0].differences.map(d=>d.blocking),[false,false]);
});
test("9.15 · missing and malformed fields, nulls, types, array changes, present-only fields are not waived",()=>{
  const spec=plan([{name:a.name,arguments:{list:[1,2],x:1,y:null,z:""}}]);
  const r=results(spec,[proposal(a.name,'{"list":[2,1],"x":"1","y":0,"k":1}')]);
  assert.deepEqual(r.rows[0].differences.map(d=>d.issue),["permutation","type","null","missing","extra"]);
  assert.ok(!r.pass);
  const invalid=results(plan([a,b]),[proposal(a.name,"{"),actual(b)]);
  assert.equal(invalid.finishBlocked,true);
  assert.deepEqual(invalid.rows.map(r=>r.status),["invalid","matched"]);
});
test("9.15 · the matching plan cannot override withheld, interrupted or contradictory completion signals",()=>{
  for(const reason of ["content_filter","length","stop",null,"custom"]){
    const r=results(plan([a]),[actual(a)],reason);
    assert.equal(r.matched,1);
    assert.ok(r.finishBlocked && !r.pass);
  }
  assert.equal(results("[]",[],"tool_calls").pass,false);
});
test("9.16 · selected expectations use original UTF-16 source spans and never leak values",()=>{
  const text='[{"name":"private-stock","arguments":{"item":"📦","qty":2.50}}]';
  const r=results(text,[proposal(a.name,'{"item":"📦","qty":2.51}')]);
  const diff=r.rows[0].differences[0];
  assert.equal(text.slice(diff.source.start,diff.source.end),"2.50");
  const row=r.rows[0].source!;
  assert.equal(text.slice(row.start,row.end),text.slice(1,-1));
  assert.doesNotMatch(JSON.stringify(r),/📦|item|2\.5/);
});
test("9.16 · choose an actual candidate, no assignment to unrelated responses",()=>{
  const message={role:"assistant",content:"OK"};
  const raw=JSON.stringify({choices:[2,5].map(index=>({index,message,finish_reason:"stop"}))});
  assert.equal(inspectReply(raw,{toolPlan:"[]"}).selected,undefined);
  assert.equal(inspectReply(raw,{index:2}).selected?.toolPlan,undefined);
  assert.equal(inspectReply(raw,{index:2,toolPlan:"[]"}).selected?.toolPlan?.issue,undefined);
});
