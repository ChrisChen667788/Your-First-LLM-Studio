import test from "node:test";
import assert from "node:assert/strict";
import { compareDual,pairDual } from "../features/benchmark/dual-batch";
import { defaultPolicy } from "../features/benchmark/personal-json-check";
import {
  decisionCounts,dualDecision,markRows,preset,readTargets,type Marks,
} from "../features/benchmark/dual-decision";

const targets=readTargets(preset).targets!;
const ref=(n:number)=>JSON.stringify({custom_id:"private-id-"+n,expected:{"private-quantity":n}});
const out=(n:number,pass:boolean)=>JSON.stringify({custom_id:"private-id-"+n,status:"complete",output:{"private-quantity":pass?n:-1}});
function make(a:string,b:string,orphan=false) {
  const lines=Array.from(a,(_,i)=>ref(i+1));
  const outputs=(s:string)=>Array.from(s,(k,i)=>k==="-"?"":out(i+1,k==="1")).filter(Boolean).reverse().join("\n");
  return compareDual(pairDual(lines.join("\n"),outputs(a),outputs(b)+(orphan?"\n"+out(a.length+1,true):"")));
}

test("9.10 · filtered selection unions with required rows, clear and single undo without hidden loss",()=>{
  const empty:Marks={selected:[]};
  const marked=markRows(empty,[3],"toggle");
  const added=markRows(marked,[1,3,4],"add");
  assert.deepEqual(added.selected,[1,3,4]);
  assert.equal(markRows(added,[1],"add"),added);
  const cleared=markRows(added,[],"clear");
  assert.deepEqual(cleared.selected,[]);
  const undo=markRows(cleared,[],"undo");
  assert.deepEqual(undo,{selected:[1,3,4]});
  assert.equal(markRows(undo,[],"undo"),undo);
  assert.deepEqual(markRows(undo,[1],"toggle").selected,[3,4]);
  assert.deepEqual(empty.selected,[]);
});

test("9.10 · invalid references are not silently lost or mapped onto an adjacent row",()=>{
  const review=make("110","111");
  for(const value of [-1,0,1.5,4,NaN]) assert.throws(()=>dualDecision(review,[value],targets));
  assert.equal(dualDecision(review,[3,3],targets).required,1);
});

test("9.11 · integer targets reject out-of-range values, decimal rounding and unfinished edits",()=>{
  assert.deepEqual(targets,{floor:80,improvement:5,minimum:3});
  for(const field of ["floor","improvement","minimum"] as const){
    for(const input of ["","01","1.5","1e2","0x50","8 "," 8","129","-1","NaN"]){
      const result=readTargets({...preset,[field]:input});
      assert.equal(result.targets,null);assert.deepEqual(result.errors,[field]);
    }
    assert.throws(()=>dualDecision(make("011","111"),[],{...targets,[field]:NaN}));
  }
  assert.deepEqual(readTargets({floor:"101",improvement:"101",minimum:"2"}).errors,["floor","improvement","minimum"]);
  assert.deepEqual(readTargets({floor:"0",improvement:"100",minimum:"128"}).targets,{floor:0,improvement:100,minimum:128});
});

test("9.11 · two thirds meets a 66% floor, not a rounded 67%; one third is below 34 points",()=>{
  const review=make("100","110");
  const decide=(floor:number,improvement:number)=>dualDecision(review,[],{...targets,floor,improvement}).base;
  assert.equal(decide(66,33).verdict,"try");
  assert.deepEqual(decide(67,33).reasons,["floor"]);
  assert.deepEqual(decide(66,34).reasons,["gain"]);
  const exact=dualDecision(make("01011","10111"),[],{...targets,improvement:20}).base;
  assert.equal(exact.verdict,"try");
  assert.equal(exact.requiredPasses,4);
  assert.equal(exact.requiredGain,1);
});
test("9.11 · even with zero targets a tie or loss never recommends the candidate",()=>{
  const zero={...targets,improvement:0,floor:0};
  const tie=dualDecision(make("101","011"),[],zero);
  assert.equal(tie.base.requiredGain,1);
  assert.equal(tie.base.verdict,"retain");
  assert.deepEqual(tie.base.reasons,["equal"]);
  assert.deepEqual(tie.base.gains,[2]);assert.deepEqual(tie.base.losses,[1]);
  assert.deepEqual(dualDecision(make("111","011"),[],zero).base.reasons,["lower"]);
});
test("9.11 · required failures veto a gain, even if the old answer also failed",()=>{
  const review=make("01011","10111");
  assert.equal(dualDecision(review,[],targets).base.verdict,"try");
  const decision=dualDecision(review,[2],targets);
  assert.equal(decision.base.verdict,"retain");
  assert.deepEqual(decision.base.vetoes,[2]);
  assert.deepEqual(decision.base.reasons,["veto"]);
  assert.equal(dualDecision(make("00011","10111"),[2],targets).base.verdict,"retain");
});
test("9.11 · required evidence missing in A or B blocks the decision and is never a veto",()=>{
  for(const review of [make("0-011","10111"),make("01011","1-111")]){
    const decision=dualDecision(review,[2],targets);
    assert.equal(decision.comparable,4);
    assert.equal(decision.base.verdict,"insufficient");
    assert.deepEqual(decision.base.reasons,["missing","keyGap"]);
    assert.deepEqual(decision.base.keyGaps,[2]);
    assert.deepEqual(decision.base.vetoes,[]);
    assert.equal(decision.base.sensitivity,false);
  }
});
test("9.11 · require a full join and minimum comparable size independently",()=>{
  const small=dualDecision(make("00","11"),[],targets);
  assert.equal(small.base.verdict,"insufficient");
  assert.deepEqual(small.base.reasons,["small"]);
  const orphan=dualDecision(make("000","111",true),[],targets);
  assert.equal(orphan.base.verdict,"insufficient");
  assert.deepEqual(orphan.base.reasons,["unpaired"]);
  const gap=dualDecision(make("0100","111-"),[1],{...targets,minimum:4});
  assert.deepEqual(gap.base.reasons,["missing","small"]);
  assert.deepEqual(gap.base.gains,[1,3]);
  assert.equal(gap.base.A,1);assert.equal(gap.base.B,3);
});
test("9.12 · baseline and trial always share required rows and thresholds",()=>{
  const e=[ref(1),ref(2),ref(3)].join("\n");
  const a=[out(1,false),out(2,false),out(3,true)].join("\n");
  const b=[out(1,true),out(2,true),out(3,true).replace(":3}",":3.0}")].join("\n");
  const review=compareDual(pairDual(e,a,b),{...defaultPolicy,notation:true});
  const decision=dualDecision(review,[3],{...targets,floor:60});
  assert.equal(decision.changed,true);
  assert.equal(decision.base.verdict,"try");
  assert.equal(decision.trial.verdict,"retain");
  assert.deepEqual(decision.trial.reasons,["veto"]);
  assert.deepEqual(decision.trial.losses,[3]);
  assert.equal(decision.base.requiredPasses,decision.trial.requiredPasses);
});
test("9.12 · removing one task rechecks thresholds and required rows without changing the original result",()=>{
  const review=make("01011","10111");
  const initial=dualDecision(review,[2],targets);
  assert.deepEqual(initial.base.pivots,[{line:2,without:"try"}]);
  assert.equal(initial.base.verdict,"retain");
  assert.equal(initial.count,5);
  const minimum=dualDecision(review,[2],{...targets,minimum:5});
  assert.deepEqual(minimum.base.pivots,[]);
  assert.equal(minimum.base.sensitivity,false);
  assert.equal(decisionCounts(minimum).base.pivots,null);
});
test("9.12 · check each pivot against independent comparisons with a row physically omitted",()=>{
  const A="001011001",B="110111011";
  for(const floor of [0,50,77,80,100]){
    for(const improvement of [0,20,33,100]){
      for(const required of [[],[2,3],[5,7,8]]){
        const policy={...targets,floor,improvement};
        const original=dualDecision(make(A,B),required,policy).base;
        const expected=[];
        for(let line=1;line<=A.length;line++){
          const remove=(s:string)=>s.slice(0,line-1)+s.slice(line);
          const next=required.filter(n=>n!==line).map(n=>n>line?n-1:n);
          const without=dualDecision(make(remove(A),remove(B)),next,policy).base.verdict;
          if(without!==original.verdict) expected.push({line,without});
        }
        assert.deepEqual(original.pivots,expected);
      }
    }
  }
});
test("9.13 · anonymous export contains counts and direction only, not marks or trial settings",()=>{
  const decision=dualDecision(make("01011","10111"),[2],targets);
  const result=decisionCounts(decision);
  const counts={verdict:"retain",A:3,B:4,gains:2,losses:1,keyGaps:0,vetoes:1,pivots:1};
  assert.deepEqual(result,{schema:"studio.dual-decision-counts.v1",count:5,comparable:5,unpaired:0,required:1,base:counts,trial:counts});
  assert.doesNotMatch(JSON.stringify(result),/private|path|custom_id|improvement|minimum|floor|line|80/);
  assert.ok(Object.values(result).every(v=>!Array.isArray(v)));
});
