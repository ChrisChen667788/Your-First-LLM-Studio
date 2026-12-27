import assert from "node:assert/strict";
import test from "node:test";
import {pairPlan,pairCost} from "../features/benchmark/pair-plan";
import {progressMeter,reportProgress} from "../scripts/structured-progress";

const plan={rounds:1,budgetMs:20000,timeoutMs:6000};
test("8.18 · request check and reply share one timeout, the budget spans requests",()=>{
  let now=1000;
  const lines:string[]=[];
  const log=progressMeter(plan,"B",line=>lines.push(line),()=>now);
  log.tick();
  now+=500;
  log.checking(0);
  now+=800;
  log.answering();
  now+=5000;
  log.tick();
  now+=20;
  log.checking(1);
  now+=6500;
  log.finish("timeout");
  log.tick();
  log.finish(null);
  assert.deepEqual(lines.map(line=>{
    const {run,stage,planned,index,callRemainingMs,remainingMs,reason}=JSON.parse(line);
    return [run,stage,planned,index,callRemainingMs,remainingMs,reason??null];
  }),[
    ["B","catalog",8,0,null,20000,null],
    ["B","check",8,1,6000,19500,null],
    ["B","answer",8,1,5200,18700,null],
    ["B","answer",8,1,200,13700,null],
    ["B","check",8,2,6000,13680,null],
    ["B","stopped",8,2,0,7180,"timeout"],
  ]);
  assert.equal(reportProgress(plan,"A",false),undefined);
});
test("8.18 · no negative budget on a slow initial catalog",()=>{
  let now=100;
  const lines:string[]=[];
  const log=progressMeter(plan,"A",line=>lines.push(line),()=>now);
  now+=25000;
  log.finish("budget");
  assert.equal(JSON.parse(lines[0]).remainingMs,0);
  assert.equal(JSON.parse(lines[0]).callMs,null);
});
test("8.19 · budget, request count and explicit progress always match the paired command",()=>{
  const file="total-pairs-"+"d".repeat(24)+".json";
  for(const kind of ["total","receipt"] as const){
    const limit=kind==="total"?4:2;
    for(let rounds=1;rounds<=limit;rounds++){
      const opts={kind,service:"ollama" as const,rounds};
      const regular=pairPlan(opts,file);
      assert.equal(regular.requests,16*rounds);
      assert.equal(regular.attempt,kind==="total"?45:60);
      assert.equal(regular.minutes,kind==="total"?6:10);
      assert.doesNotMatch(regular.command,/--progress/);
      const slow=pairPlan(opts,file,true,true);
      assert.equal(slow.minutes,12);
      assert.equal(slow.perRequest,Math.floor(720000/(16*rounds)));
      assert.match(slow.command,/--timeout-ms 120000 --budget-ms 360000 .* --progress$/);
      assert.notEqual(slow.first,slow.second);
    }
    assert.throws(()=>pairCost({kind,service:"ollama",rounds:limit+1}));
  }
});
