import assert from "node:assert/strict";
import test from "node:test";
import { loadReportPayload, type LocalLoad, type LoadRow } from "../features/benchmark/local-load";
import { parseLocalLoad } from "../features/benchmark/local-load-import";
import { checkLoadPairs, loadLevel, makeReviewCard, readReviewCard, taskRevision } from "../features/benchmark/load-pairs";
import { taskAt, classifyAnswer } from "../scripts/local-load-plan";
import { loadFixture, oldLoad, repeatedFixture } from "./fixtures/local-load";

function reports() {
  const left=repeatedFixture();
  left.batches[0].rows[7].outcome="format";
  const right=structuredClone(left);
  const rows=right.batches[0].rows;
  rows[0].outcome="value";
  rows[4].outcome="correct";
  rows[1].ms=401;
  rows[2].ms=340;
  rows[7].outcome="truncated";
  rows[5].visibleMs=null;
  return {left,right};
}
const parsed = (d:LocalLoad)=>parseLocalLoad(JSON.stringify(loadReportPayload(d)));
function fail(row:LoadRow) {
  row.outcome="timeout";
  row.firstMs=row.visibleMs=row.tokens=null;
}

test("6.29.1 · selected complete levels remain comparable when a later one stops",()=>{
  const {left,right}=reports();
  right.status="failed";
  const partial=right.batches[1];
  partial.rows.length=2;
  fail(partial.rows[1]);
  const a=parsed(left), b=parsed(right);
  const early=checkLoadPairs(a,b,1,null);
  assert.equal(early.paired,true);
  const stopped=checkLoadPairs(a,b,2,null);
  assert.deepEqual(stopped.reasons,["partial"]);
  assert.deepEqual([stopped.right!.scored.length,stopped.right!.failures,stopped.right!.unsent],[1,1,6]);
  assert.deepEqual(stopped.rows,[]);
  assert.equal(makeReviewCard(stopped,"arithmetic"),null);
  right.batches.pop(); right.status="cancelled";
  assert.equal(checkLoadPairs(a,parsed(right),2,null).right?.unsent,8);
});

test("6.29.1 · reject legacy, identical selected rows, changed model, plan or context and insufficient concurrency",()=>{
  const {left,right}=reports();
  const old=parseLocalLoad(JSON.stringify(oldLoad()));
  assert.equal(checkLoadPairs(old,undefined,1,null).ready,false);
  assert.equal(checkLoadPairs(parsed(left),parsed(right),2,null).reasons.includes("duplicate"),true);
  for(const other of [
    {...right,loadedContext:null}, {...right,artifact:null}, {...right,quantization:"Q5"},
    {...right,modelKey:"f".repeat(64)}, {...right,plan:{...right.plan,workload:"json" as const}},
    {...right,platform:"linux"},
  ]) {
    const denied=checkLoadPairs(parsed(left),parsed(other),1,null);
    assert(!denied.ready && !denied.paired && !denied.rows.length);
  }
  const r=right.batches[1].rows;
  for(let i=1;i<r.length;i+=2) {
    r[i-1].ms=100;
    r[i].ms=100;
    r[i].startMs=r[i-1].startMs!+150;
  }
  assert(checkLoadPairs(parsed(left),parsed(right),2,null).reasons.includes("overlap"));
});

test("6.29.1 · a level outside the plan has no denominator, unlike a cancelled scheduled level",()=>{
  const a=parsed(repeatedFixture());
  const b=repeatedFixture();
  b.plan.widths=[1];
  b.batches.length=1;
  const short=parsed(b);
  for (const [first,second] of [[a,short],[short,a]]) {
    const check=checkLoadPairs(first,second,2,null);
    assert.equal(check.unplanned,true);
    assert.deepEqual(check.reasons,["plan"]);
    const absent=first===short ? check.left : check.right!;
    assert.deepEqual([absent.scheduled,absent.planned,absent.unsent,absent.failures],[false,0,0,0]);
    assert.equal(check.paired,false);
    assert.equal(makeReviewCard(check,"arithmetic"),null);
  }
  b.plan.widths=[1,2];
  b.status="cancelled";
  const interrupted=checkLoadPairs(a,parsed(b),2,null);
  assert.equal(interrupted.unplanned,false);
  assert.deepEqual(interrupted.reasons,["partial"]);
  assert.equal(interrupted.right?.unsent,8);
});

test("6.29.1 · a change to elapsed wall time alone cannot manufacture a recurring error",()=>{
  const left=loadFixture();
  const right=loadFixture(10);
  right.batches[0]=structuredClone(left.batches[0]);
  right.batches[0].wallMs++;
  const a=parsed(left), b=parsed(right);
  for (const check of [checkLoadPairs(a,b,1,null),checkLoadPairs(b,a,1,null)]) {
    assert.deepEqual(check.reasons,["duplicate"]);
    assert.equal(check.paired,false);
    assert.equal(makeReviewCard(check,"arithmetic"),null);
    assert.deepEqual(check.persistent,[]);
  }
  assert.equal(checkLoadPairs(a,b,2,null).paired,true);
});

test("6.29.2–3 · no single-report deltas, match round and public task regardless of array order",()=>{
  const {left,right}=reports();
  const check=checkLoadPairs(parsed(left),undefined,1,null);
  assert.equal(check.ready,true);
  assert.equal(check.paired,false);
  assert.deepEqual(check.rows,[]);
  assert.deepEqual(check.persistent,[4]);
  const a=parsed(left), b=parsed(right);
  b.batches[0].rows.reverse();
  const both=checkLoadPairs(a,b,1,null);
  assert.equal(both.rows.length,8);
  assert.deepEqual(both.rows.map(p=>[p.round,p.task]),[[1,1],[1,2],[1,3],[1,4],[2,1],[2,2],[2,3],[2,4]]);
  assert(both.rows.every(p=>p.a.index===p.b.index));
  b.batches[0].rows[0].index=0;
  assert.equal(checkLoadPairs(a,b,1,null).paired,false);
});

test("6.29.4 · consecutive flips per task and opposed paired changes stay distinct",()=>{
  const {left,right}=reports();
  assert.deepEqual(checkLoadPairs(left,right,1,null).reversals,[1]);
  const b=left.batches[0];
  left.plan.rounds=3;
  b.rows.push(...b.rows.slice(0,4).map(row=>({...row,index:row.index+8,startMs:b.wallMs+row.startMs!})));
  b.wallMs+=2000;
  assert.deepEqual(loadLevel(left,1).byTask.map(t=>t.flips),[2,0,0,0]);
  fail(b.rows[4]);
  assert.equal(loadLevel(left,1).byTask[0].flips,0);
});

test("6.29.5 · same and changed error types, corrections and regressions partition all scored pairs",()=>{
  const {left,right}=reports();
  const p=checkLoadPairs(parsed(left),parsed(right),1,null);
  assert.deepEqual(p.rows.map(r=>r.kind),["lost","both","both","same","fixed","both","both","changed"]);
  assert.deepEqual([p.counts("both"),p.counts("fixed"),p.counts("lost"),p.counts("same"),p.counts("changed")],[4,1,1,1,1]);
});

test("6.30.1–2 · use independent first-output, first-visible and remaining time clocks for both-correct rows",()=>{
  const {left,right}=reports();
  const r=right.batches[0].rows;
  r[1].visibleMs=110;
  r[1].firstMs=20;
  const p=checkLoadPairs(parsed(left),parsed(right),1,null);
  assert.equal(p.rows[1].delta("first"),10);
  assert.equal(p.rows[1].delta("visible"),90);
  assert.equal(p.rows[1].delta("tail"),110);
  assert.equal(p.rows[1].delta("end"),200);
  assert.equal(p.rows[0].delta("end"),null);
  assert.equal(p.rows[5].delta("tail"),null);
  assert.deepEqual(p.clockStats("end"),{n:4,median:0});
  assert.deepEqual(p.clockStats("tail"),{n:3,median:0});
  assert.deepEqual(p.clockStats("visible"),{n:3,median:0});
  assert.deepEqual(p.clockStats("first"),{n:4,median:0});
});

test("6.30.3 · known empty, absent visible timestamps and failed calls are separate",()=>{
  const {right}=reports();
  const rows=right.batches[0].rows;
  rows[0].outcome="empty";
  rows[0].visibleMs=null;
  rows[1].firstMs=rows[1].visibleMs=null;
  rows[2].visibleMs=rows[2].firstMs=0;
  const side=loadLevel(parsed(right),1);
  assert.deepEqual([side.empty,side.visibleMissing,side.firstMissing],[1,2,1]);
  fail(rows[3]);
  assert.equal(loadLevel(right,1).firstMissing,1);
});

test("6.30.4–5 · end deadline includes equality, skips faster wrong answers and traces slower requests",()=>{
  const {left,right}=reports();
  const a=parsed(left), b=parsed(right);
  const p=checkLoadPairs(a,b,1,null);
  assert.deepEqual([p.limit,p.timelyA,p.timelyB,p.newLate,p.newTimely],[350,2,2,1,1]);
  assert.deepEqual(p.rows.filter(r=>r.newLate).map(r=>[r.a.index,r.b.index]),[[1,1]]);
  const replay=checkLoadPairs(a,b,1,401);
  assert.deepEqual([replay.timelyA,replay.timelyB,replay.newLate,replay.newTimely],[4,4,0,0]);
  assert.equal(a.plan.deadlineMs,350);
  assert.equal(b.plan.deadlineMs,350);
});

test("6.31.1–3 · task revision locks the CLI prompts, order, arithmetic and JSON keys and strict scoring examples",()=>{
  for(const workload of ["arithmetic","json"] as const) {
    assert.equal(taskRevision(workload),"studio.local-load.v2/"+workload+"/r1");
    for(const [slot,[a,b]] of [[7,4],[6,8],[9,8],[8,4]].entries()) {
      const prompt=workload==="json" ?
        'Return only a JSON object with one key "total" containing the integer sum of '+a+' and '+b+'. /no_think' :
        'Calculate '+a+'+'+b+'. Return just the number. /no_think';
      assert.deepEqual(taskAt(slot,workload),{prompt,expected:a+b});
      const answer=(n:number) => workload==="json" ? JSON.stringify({total:n}) : String(n);
      assert.equal(classifyAnswer(answer(a+b),"stop",a+b,workload),"correct");
      assert.equal(classifyAnswer(answer(a+b+1),"stop",a+b,workload),"value");
      assert.equal(classifyAnswer(answer(a+b)+"!","stop",a+b,workload),"format");
      assert.equal(classifyAnswer(answer(a+b),"length",a+b,workload),"truncated");
    }
  }
  const {right}=reports();
  const r=loadLevel(parsed(right),1);
  assert.deepEqual([r.classified("value"),r.classified("format"),r.classified("truncated")],[1,1,1]);
});

test("6.31.4 · export public task IDs only after at least two complete all-wrong attempts",()=>{
  const {left,right}=reports();
  const single=checkLoadPairs(parsed(loadFixture()),undefined,1,null);
  assert.equal(makeReviewCard(single,"arithmetic"),null);
  const strict=checkLoadPairs(parsed(left),parsed(right),1,null);
  const card=makeReviewCard(strict,"arithmetic");
  assert.deepEqual(card,{schema:"studio.load-review.v1",revision:"studio.local-load.v2/arithmetic/r1",tasks:[4]});
  assert.deepEqual(readReviewCard(JSON.stringify(card),"arithmetic"),[4]);
  right.batches[0].rows[7].outcome="correct";
  assert.deepEqual(checkLoadPairs(parsed(left),parsed(right),1,null).persistent,[]);
});

test("6.31.5 · reject revision drift, duplicate keys, fractional aliases, unknown properties and oversized cards",()=>{
  const data={schema:"studio.load-review.v1",revision:taskRevision("json"),tasks:[1,4]};
  const raw=JSON.stringify(data);
  assert.throws(()=>readReviewCard(raw,"arithmetic"),/revision/);
  assert.throws(()=>readReviewCard(raw.replace("/r1","/r2"),"json"),/revision/);
  for(const text of [
    raw.replace("[1,4]","[]"),raw.replace("[1,4]","[0]"),raw.replace("[1,4]","[1,1]"),
    raw.replace("[1,4]","[5]"),raw.replace("[1,4]","[1.00000000000000000001]"),
    raw.replace("[1,4]","[1e0]"),raw.replace('"tasks"', '"tasks":[1],"tasks"'),
    raw.replace('"tasks"', '"prompt":"raw","tasks"')," ".repeat(1024)+raw,
  ]) assert.throws(()=>readReviewCard(text,"json"));
});
