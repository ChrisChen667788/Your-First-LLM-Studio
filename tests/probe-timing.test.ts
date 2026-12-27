import assert from "node:assert/strict";
import test from "node:test";
import { parseProbe, type ProbeReport } from "../features/benchmark/json-probe";
import {
  acrossTimings, estimateRun, freshProbeFile, initialBudget, orderEffects, prepareProbe, withinTimings,
} from "../features/benchmark/probe-timing";
import { probeFixture } from "./fixtures/json-probe";

const checked=(r:ProbeReport)=>parseProbe(JSON.stringify(r));
function answered(rounds=2) {
  const report=probeFixture(rounds);
  for(const [i,row] of report.rows.entries()) {
    row.outcome="correct";
    row.ms=100+i;
    if(row.detail) Object.assign(row.detail,{shape:"object",unfenced:null});
  }
  return checked(report);
}

test("7.24.1 separate lead and follow correctness on each arm using planned slots",()=>{
  const r=probeFixture();
  const groups=orderEffects(checked(r));
  for(const side of groups.sides) {
    assert.deepEqual(side.lead,{planned:4,completed:4,correct:2,rate:50});
    assert.deepEqual(side.follow,side.lead);
  }
  r.rows=r.rows.slice(0,1);
  r.stopped="budget";
  const partial=orderEffects(checked(r));
  assert.deepEqual(partial.sides[0].lead,{planned:4,completed:1,correct:1,rate:25});
  assert.deepEqual(partial.sides[1].follow,{planned:4,completed:0,correct:0,rate:0});
  assert.equal(partial.seen,false);
  assert.equal(partial.sides[0].preview,null);
});

test("7.24.2 distinguish successful, failed and unattempted first schema positions",()=>{
  const r=answered();
  r.rows[1].ms=7000;
  const summary=orderEffects(checked(r));
  assert.deepEqual([summary.first.index,summary.first.ms,summary.sides[1].laterCount,summary.sides[1].laterMs],[1,7000,7,108]);
  r.rows.splice(2); r.stopped="rejected";
  Object.assign(r.rows[1],{outcome:"rejected",detail:null});
  const failed=orderEffects(checked(r));
  assert.deepEqual([failed.first.ms,failed.first.failureMs,failed.sides[1].total.completed],[null,7000,0]);
  r.rows=[];
  const empty=orderEffects(checked(r));
  assert.deepEqual([empty.first.ms,empty.first.failureMs,empty.seen],[null,null,false]);
});

test("7.24.3 exclusion preview removes the same pair, preserving both original scores",()=>{
  const r=answered();
  r.rows[1].outcome="format"; r.rows[1].detail!.shape="syntax";
  const source=JSON.stringify(r);
  const [prompt,schema]=orderEffects(r).sides;
  assert.deepEqual([prompt.total.correct,prompt.preview?.correct,prompt.preview?.planned],[8,7,7]);
  assert.deepEqual([schema.total.correct,schema.preview?.correct,schema.preview?.planned],[7,7,7]);
  assert.equal(JSON.stringify(r),source);
  assert.equal(orderEffects(checked(r)).sides[1].total.correct,7);
});

test("7.24.4 pair matching task and position across adjacent rounds, preserving sign",()=>{
  const r=answered(4);
  const pair=withinTimings(r);
  assert.equal(pair.eligible,true);
  assert.deepEqual(pair.stats.map(s=>[s.planned,s.count,s.median]),[[8,8,0],[8,8,0]]);
  assert.deepEqual(pair.rows.slice(0,2).map(p=>[p.left.index,p.right.index,p.delta]),[[0,8,8],[9,1,-8]]);
  const indices=new Set<number>();
  for(const {left,right} of pair.rows) {
    assert.equal(left.arm,"prompt");
    assert.equal(right.arm,"schema");
    assert.equal(left.task,right.task);
    assert.equal(left.position,right.position);
    assert.equal(Math.abs(left.round-right.round),1);
    indices.add(left.index); indices.add(right.index);
  }
  assert.equal(indices.size,r.rows.length);
});

test("7.24.4 compare B minus A without mixing methods or counting wrong matches",()=>{
  const a=answered(),b=answered();
  for(const row of b.rows) row.ms+=row.arm==="prompt" ? -7 : 25;
  assert.deepEqual(acrossTimings(a,b,"prompt").stats.map(s=>s.median),[-7,-7]);
  b.rows[1].outcome="value";
  const matched=acrossTimings(a,checked(b),"schema");
  assert.deepEqual(matched.stats.map(s=>[s.count,s.median]),[[4,25],[3,25]]);
  assert.equal(matched.rows[0].delta,null);
  assert.ok(matched.rows.every(({left,right})=>left.index===right.index && left.arm==="schema" && right.arm==="schema"));
});

test("7.24.5 suppress unreliable or unmatched comparisons and never invent tail ranks",()=>{
  const a=answered();
  assert.equal(withinTimings(answered(3)).eligible,false);
  assert.equal(acrossTimings(a,structuredClone(a),"prompt").eligible,false);
  for(const patch of [{service:"lm-studio" as const},{timeoutMs:3500},{budgetMs:55000}]) {
    const b=answered();Object.assign(b,patch);b.rows[1].ms++;
    assert.equal(acrossTimings(a,b,"schema").eligible,false);
  }
  const b=answered();
  a.rows[0].detail!.mode="thinking";
  b.rows[0].detail!.mode="standard";
  assert.equal(acrossTimings(a,b,"prompt").eligible,false);
  a.rows[1].detail!.echoed=false;
  assert.equal(withinTimings(a).eligible,false);
  assert.ok(withinTimings(a).rows.every(r=>r.delta===null));
  b.rows[1].detail!.mode="thinking";
  assert.equal(withinTimings(b).eligible,false);
  for(const group of withinTimings(answered(4)).stats) {
    assert.equal(group.count,8);
    assert.ok(!("p95" in group || "p99" in group || "rank" in group));
  }
});

test("7.25.1 restore exact imported protocol, rounds, timeout and budget without reusing model or port",()=>{
  const r=answered(3);
  Object.assign(r,{service:"lm-studio",timeoutMs:3000,budgetMs:7000});
  const draft=initialBudget(r);
  assert.deepEqual(draft,{rounds:"3",timeoutMs:"3000",budgetMs:"7000",port:""});
  const result=prepareProbe(r,draft);
  assert.equal(result.changed,false);
  assert.equal(result.command,'node --import tsx scripts/compare-json-output.ts lm-studio "MODEL_ID" --rounds 3 --timeout-ms 3000 --budget-ms 7000');
  assert.equal(prepareProbe(r,{...draft,budgetMs:"7001"}).changed,true);
});

test("7.25.2 compare two and four rounds at equal budgets with no price estimate",()=>{
  const r=answered();
  const {compare}=prepareProbe(r,initialBudget(r));
  assert.deepEqual(compare.map(x=>[x.requests,x.tokenCap,x.serialMs,x.averageBudgetMs,x.tighter]),[
    [16,1536,720000,11250,true],[32,3072,1440000,5625,true],
  ]);
  assert.equal(estimateRun(2,100,1600).tighter,false);
  assert.equal(estimateRun(2,100,1599).tighter,true);
});

test("7.25.3 only permit a numeric local port and the same bounded CLI limits",()=>{
  const r=answered();const draft=initialBudget(r);
  assert.match(prepareProbe(r,{...draft,port:"11999"}).command!,/"MODEL_ID" 11999 --rounds/);
  for(const [key,raw] of [["port","1023"],["port","65536"],["port","9999 --run"],["rounds","5"],
    ["budgetMs","999"],["budgetMs","1800001"],["timeoutMs","99"],["timeoutMs","300001"],["timeoutMs","1e3"]]) {
    const output=prepareProbe(r,{...draft,[key]:raw},freshProbeFile());
    assert.deepEqual(output.invalid,[key]);
    assert.equal(output.command,null);
    assert.equal(output.selected,null);
  }
});

test("7.25.4 use fresh anonymous destinations, rejecting paths, shell syntax and excessive length",()=>{
  const r=answered();
  const files=new Set(Array.from({length:40},freshProbeFile));
  assert.equal(files.size,40);
  for(const name of files) assert.match(name,/^total-pairs-[a-f0-9]{24}\.json$/);
  for(const bad of ["","total-pairs-.json","out.json","total-pairs-A.json","../total-pairs-x.json",
    "total-pairs-pre; echo.json","total-pairs-"+"x".repeat(71)+".json"]) {
    assert.equal(prepareProbe(r,initialBudget(r),bad).command,null);
  }
});

test("7.25.5 no run flag or destination without explicit opt-in and no shell redirection",()=>{
  const r=answered();const fields=initialBudget(r);
  const dry=prepareProbe(r,fields).command!;
  assert.doesNotMatch(dry,/--out|--run|>|https?:/);
  const chosen=freshProbeFile();
  assert.equal(prepareProbe(r,fields,chosen).command,dry+" --run --out "+chosen);
  assert.equal(prepareProbe(r,fields).command,dry);
});
