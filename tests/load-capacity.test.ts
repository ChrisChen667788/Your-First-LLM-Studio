import test from "node:test";
import assert from "node:assert/strict";
import {
  capacityLevel, capacityReview, readTargets, targetDefaults, validateWaves, type CapacityTargets,
} from "../features/benchmark/load-capacity";
import { loadReportPayload, type LocalLoad } from "../features/benchmark/local-load";
import { parseLocalLoad } from "../features/benchmark/local-load-import";
import {
  changeGoals, goalDifferences, initialGoals, maxGoalBytes, readGoalFile, writeGoalFile, type GoalChoice,
} from "../features/benchmark/load-capacity-file";
import { loadFixture, oldLoad } from "./fixtures/local-load";

function run(widths=[1,2],rounds=1,ms=100):LocalLoad {
  const r:LocalLoad=loadFixture();
  r.plan={...r.plan,widths,rounds,deadlineMs:300};
  r.warmup[0].ms=1000;
  r.batches=widths.map(width=>({
    width,wallMs:Math.ceil(4*rounds/width)*200,
    rows:Array.from({length:4*rounds},(_,index)=>({
      index,startMs:Math.floor(index/width)*200,ms,firstMs:10,visibleMs:20,tokens:3,outcome:"correct",
    })),
  }));
  return r;
}
const parsed=(r:LocalLoad)=>parseLocalLoad(JSON.stringify(loadReportPayload(r)));
const target:CapacityTargets={visible:20,answer:100,accuracy:100,joint:95,perMinute:null};
const sample=(r:LocalLoad,overrides:Partial<CapacityTargets>={})=>capacityLevel(parsed(r),r.plan.widths[0],{...target,...overrides});

test("7.5.0-dev.1 goal replay never mutates the recorded plan",()=>{
  const r=run(); const original=structuredClone(r);
  assert.deepEqual(targetDefaults(r),{visible:"300",answer:"300",accuracy:"100",joint:"95",perMinute:""});
  capacityReview([r],{...target,answer:50},"near");
  assert.deepEqual(r,original);
  r.plan.deadlineMs=6000;
  assert.equal(targetDefaults(r).visible,"1000");
});
test("7.5.0-dev.2 prevent inverted clocks and reject ambiguous or out-of-range fields",()=>{
  const init=targetDefaults(run());
  assert.ok(readTargets({...init,visible:"301"}).reversed);
  for(const text of ["0","01","2e2"," 1","1.1","60001","-1","9999999999"])
    assert.deepEqual(readTargets({...init,perMinute:text}).invalid,["perMinute"]);
  assert.deepEqual(readTargets({...init,visible:"",accuracy:"101",joint:"",answer:"300001"}).invalid,["answer","accuracy","joint"]);
  assert.equal(readTargets({...init,visible:""}).targets?.visible,null);
});
test("7.5.0-dev.3 every objective is inclusive but must be met on the same call",()=>{
  const r=run(); const rows=r.batches[0].rows;
  rows[0].ms++; rows[1].visibleMs=21; rows[2].outcome="value";
  const s=sample(r);
  assert.deepEqual([s.firstMet,s.endMet,s.correct,s.attained],[3,3,3,1]);
});
test("7.5.0-dev.4 convert percentages to integer requests without rounding down",()=>{
  const r=run(); r.batches[0].rows[2].outcome="format";
  assert.ok(sample(r,{accuracy:75,joint:75}).pass);
  const s=sample(r,{accuracy:76,joint:76});
  assert.deepEqual([s.needCorrect,s.needGood,s.issues],[4,4,["accuracy","joint"]]);
});
test("7.5.0-dev.5 enforce the rate floor before display rounding",()=>{
  const r=run([1]); r.batches[0].wallMs=30001;
  assert.deepEqual(sample(r,{perMinute:8}).issues,["volume"]);
  r.batches[0].wallMs=30000;
  assert.ok(sample(r,{perMinute:8}).pass);
});
test("7.6.0-dev.1 one real peak cannot validate an adjacent serial wave",()=>{
  const r=run([2]); r.batches[0].rows[3].startMs=300;
  const s=sample(r);
  assert.deepEqual([s.wave.expected,s.wave.verified,s.perMinute,s.issues],[2,1,null,["concurrency"]]);
  assert.equal(s.wave.waves[1].common,0);
  assert.ok(s.rows[3].flags.includes("wave"));
});
test("7.6.0-dev.2 zero durations and missing dispatch times cannot certify overlap",()=>{
  const r=run([2]); const rows=r.batches[0].rows;
  Object.assign(rows[0],{ms:0,firstMs:0,visibleMs:0});
  assert.equal(sample(r).wave.fullMs,null);
  rows[0].ms=100; rows[1].startMs=null;
  assert.equal(validateWaves(rows,2,4).strict,false);
});
test("7.6.0-dev.3 the short last wave counts for attainment but does not certify another full wave",()=>{
  const r=run([3]); const s=sample(r);
  assert.deepEqual([s.wave.tail,s.wave.expected,s.planned,s.attained,s.pass],[1,1,4,4,true]);
  const extra=run([3],2); extra.batches[0].rows[7].startMs=500;
  assert.equal(sample(extra).pass,false);
});
test("7.6.0-dev.4 measure shared time only and retain idle time in the denominator",()=>{
  const r=run([2]); r.batches[0].rows[1].startMs=50;
  const s=sample(r);
  assert.deepEqual([s.wave.fullMs,s.fullFraction,s.perMinute],[150,150/400,600]);
});
test("7.6.0-dev.5 a timeout and unsent tasks stay in the plan even at a low target",()=>{
  const r=run([2]); r.status="failed";
  const rows=r.batches[0].rows; rows.splice(2);
  Object.assign(rows[1],{outcome:"timeout",firstMs:null,visibleMs:null,tokens:null});
  const s=sample(r,{accuracy:25,joint:25});
  assert.deepEqual([s.failures,s.unsent,s.planned,s.completed,s.attained,s.perMinute,s.pass],[1,2,4,1,1,null,false]);
  assert.deepEqual(s.rows.slice(1).map(x=>x.flags),[["failed"],["unsent"],["unsent"]]);
});
test("7.7.0-dev.1 a wrong slow warmup never inflates the count or the tail",()=>{
  const r=run(); r.warmup[0].outcome="format"; const s=sample(r);
  assert.deepEqual([s.warm.wrong,s.end.worst,s.attained,s.pass],[1,100,4,true]);
});
test("7.7.0-dev.2 estimate one startup per level only when its duration was observed",()=>{
  const r=run(); const s=sample(r);
  assert.deepEqual([s.perMinute,s.withWarmup],[300,240000/1800]);
  r.plan.warmups=0; r.warmup=[];
  assert.equal(sample(r).withWarmup,null);
});
test("7.7.0-dev.3 each tail uses its own measured count, not planned count",()=>{
  const r=run([1],25); r.batches[0].rows[0].visibleMs=null;
  const s=sample(r);
  assert.deepEqual([s.visible.n,s.visible.p99,s.end.p99],[99,null,100]);
  const short=run([1],5); short.batches[0].rows[1].outcome="empty";
  assert.equal(sample(short).visible.p95,null);
  assert.equal(sample(short).end.p95,100);
});
test("7.7.0-dev.4 find the worst four-task repeat and break ties by first occurrence",()=>{
  const r=run([1],3); r.batches[0].rows[5].ms++; r.batches[0].rows[9].ms++;
  assert.deepEqual(sample(r).worstRound,{round:2,good:3});
  assert.equal(sample(run()).worstRound,null);
});
test("7.7.0-dev.5 count only reported tokens on qualified calls, never infer missing counts",()=>{
  const r=run(); const rows=r.batches[0].rows; rows[0].ms++; rows[0].tokens=null;
  assert.equal(sample(r).tokensPerSecond,9*1000/800);
  for (const tokens of [0,null]) {
    rows[1].tokens=tokens;
    const s=sample(r);
    assert.deepEqual([s.tokensKnown,s.tokensPerSecond,s.perMinute],[2,null,225]);
  }
});
test("7.8.0-dev.1 choose smaller or faster, with deterministic smaller tie break",()=>{
  const r=run();
  assert.equal(capacityReview([r],target,"least")?.pick?.width,1);
  assert.equal(capacityReview([r],target,"fastest")?.pick?.width,2);
  r.batches[1].wallMs=800;
  assert.equal(capacityReview([r],target,"fastest")?.pick?.width,1);
});
test("7.8.0-dev.2 choose the first measured level retaining at least 90 percent",()=>{
  const r=run(); r.batches[0].wallMs=1000; r.batches[1].wallMs=900;
  const d=capacityReview([r],target,"near");
  assert.deepEqual([d?.pick?.width,d?.retained],[1,90]);
  r.batches[1].wallMs=899;
  assert.equal(capacityReview([r],target,"near")?.pick?.width,2);
  r.batches[0].wallMs=1070; r.batches[1].wallMs=963;
  assert.equal(capacityReview([r],target,"near")?.pick?.width,1);
});
test("7.8.0-dev.3 reject copied per-level observations, identity drift and legacy input",()=>{
  const a=run(), b=run([1,2],1,90);
  b.batches[1]=structuredClone(a.batches[1]); b.batches[1].wallMs++;
  const d=capacityReview([a,b],target,"near");
  assert.deepEqual([d?.levels[1].duplicate,d?.passing,d?.pick?.width],[true,1,1]);
  b.loadedContext=null;
  assert.ok(capacityReview([a,b],target,"near")?.blocked.includes("context"));
  assert.equal(capacityReview([parseLocalLoad(JSON.stringify(oldLoad()))],target,"near"),null);
  assert.equal(capacityReview([],target,"near"),null);
});
test("7.8.0-dev.4 both reports must pass, ranked by the lower rate without pooling",()=>{
  const a=run(), b=run([1,2],1,90);
  b.batches[1].wallMs=1200;
  const d=capacityReview([a,b],target,"fastest");
  assert.deepEqual([d?.levels[1].floor,d?.pick?.width,d?.passing],[200,1,2]);
  b.batches[0].rows[2].outcome="format";
  assert.equal(capacityReview([a,b],{...target,accuracy:80,joint:80},"fastest")?.passing,1);
});
test("7.8.0-dev.5 hold recommendations after interruption, even with a complete first level",()=>{
  const r=run(); r.batches.pop(); r.status="cancelled";
  const d=capacityReview([parsed(r)],target,"near");
  assert.deepEqual([d?.stopped,d?.passing,d?.pick,d?.peak],[true,1,null,null]);
});
test("7.9.0-dev.1 show confirmed and unresolved attainment separately",()=>{
  const r=run(); r.batches[0].rows[1].visibleMs=null;
  const s=sample(r);
  assert.deepEqual([s.attained,s.unknown,s.perMinute,s.issues],[3,1,null,["timing"]]);
});
test("7.9.0-dev.2 retain coincident misses while separating single blockers",()=>{
  const r=run(); const rows=r.batches[0].rows;
  rows[0].visibleMs=21; rows[1].ms++; rows[2].ms++; rows[2].visibleMs=21;
  const s=sample(r);
  assert.deepEqual([s.onlyFirst,s.onlyEnd,s.rows[2].flags],[1,1,["first","end"]]);
});
test("7.9.0-dev.3 removing the first-text constraint explicitly recovers the end-only decision",()=>{
  const r=run(); r.batches[0].rows[0].visibleMs=null;
  const s=sample(r,{visible:null});
  assert.deepEqual([s.firstMet,s.pass,s.unknown,s.perMinute],[null,true,0,300]);
});
test("7.9.0-dev.4 preserve task and repeat identities across non-divisible waves",()=>{
  const s=sample(run([3],2));
  assert.deepEqual([s.rows[4].task,s.rows[4].round,s.rows[4].index],[1,2,4]);
});
test("7.9.0-dev.5 an already wrong response is never a possible pass, even with a missing clock",()=>{
  const r=run(); Object.assign(r.batches[0].rows[0],{visibleMs:null,outcome:"format"});
  const s=sample(r);
  assert.deepEqual([s.unknown,s.perMinute,s.rows[0].flags],[0,225,["wrong","missing"]]);
});

const saved:GoalChoice={
  fields:{visible:"",answer:"400",accuracy:"75",joint:"75",perMinute:"15"},preference:"least",
};
const defaults:GoalChoice={fields:targetDefaults(loadFixture()),preference:"near"};
const begin=()=>changeGoals(initialGoals(defaults),{type:"read",ticket:1});
const preview=()=>changeGoals(begin(),{type:"received",ticket:1,choice:saved});
test("7.14.0-dev.1 export each preference, preserving disabled limits as null",async()=>{
  for(const preference of ["least","near","fastest"] as const) {
    const choice={...saved,preference};
    const transfer=await writeGoalFile(choice);
    assert.equal(transfer.visibleMs,null);
    assert.ok(JSON.stringify(transfer,null,2).length<maxGoalBytes);
    assert.deepEqual(await readGoalFile("\uFEFF"+JSON.stringify(transfer,null,2)),choice);
  }
  assert.equal((await writeGoalFile(defaults)).qualifiedPerMinute,null);
});
test("7.14.0-dev.2 bind format, denominator and units, rejecting any drift",async()=>{
  const file=await writeGoalFile(saved);
  assert.deepEqual([file.schema,file.units,file.denominator],["studio.capacity-goals.v1","ms,percent,qualified-tasks-per-minute","planned"]);
  for(const overrides of [{schema:"studio.capacity-goals.v2"},{denominator:"sent"},{units:"seconds"},{preference:"near"}])
    await assert.rejects(readGoalFile(JSON.stringify({...file,...overrides})));
});
test("7.14.0-dev.3 a loaded report or private UI state cannot hitchhike on an export",async()=>{
  const extended={...saved,...loadFixture(),fields:{...saved.fields,notes:"private"},location:"/secret"};
  const file=await writeGoalFile(extended);
  assert.deepEqual(file,await writeGoalFile(saved));
  assert.deepEqual(Object.keys(file),["schema","units","denominator","visibleMs","answerMs","accuracyPercent",
    "jointPercent","qualifiedPerMinute","preference","sha256"]);
  await assert.rejects(writeGoalFile({...saved,fields:{...saved.fields,visible:"401"}}));
});
test("7.14.0-dev.4 detect truncated, modified, duplicate, injected and oversize files",async()=>{
  const file=await writeGoalFile(saved);
  const raw=JSON.stringify(file);
  for(const bad of [raw.slice(0,-1),raw.replace("400","401")," ".repeat(maxGoalBytes)+raw,
    '{"answerMs":400,'+raw.slice(1),'{"\\u0061nswerMs":400,'+raw.slice(1),
    "null","[]",raw.replace('400','"400"'),JSON.stringify({...file,sha256:null}),
    JSON.stringify({...file,node:"v22"}),JSON.stringify({...file,jointPercent:0}),
    JSON.stringify({...file,qualifiedPerMinute:2.1})]) await assert.rejects(readGoalFile(bad));
  const dirty=changeGoals(begin(),{type:"received",ticket:1,choice:null});
  assert.equal(dirty.status,"invalid");
  assert.deepEqual(dirty.selected,defaults);
});
test("7.14.0-dev.5 preview only actual changes, identical files never enable apply",()=>{
  const state=preview();
  assert.deepEqual(state.selected,defaults);
  assert.deepEqual(goalDifferences(state.selected,state.preview!),["visible","answer","accuracy","joint","perMinute","preference"]);
  assert.deepEqual(goalDifferences(saved,{...saved,preference:"near"}),["preference"]);
  const same=changeGoals(begin(),{type:"received",ticket:1,choice:defaults});
  assert.deepEqual([same.preview,same.status],[null,"same"]);
  assert.equal(changeGoals(same,{type:"confirm"}),same);
});
test("7.15.0-dev.1 explicit confirmation recomputes the recommendation",()=>{
  const r=parsed(loadFixture());
  const result=({fields,preference}:GoalChoice)=>capacityReview([r],readTargets(fields).targets!,preference)?.pick?.width;
  const state=preview();
  assert.equal(result(state.selected),undefined);
  const applied=changeGoals(state,{type:"confirm"});
  assert.equal(result(applied.selected),1);
  assert.equal(applied.preview,null);
});
test("7.15.0-dev.2 undo restores a draft exactly once and survives a rejected import",()=>{
  const applied=changeGoals(preview(),{type:"confirm"});
  const pending=changeGoals(applied,{type:"read",ticket:3});
  const failed=changeGoals(pending,{type:"received",ticket:3,choice:null});
  assert.deepEqual(failed.selected,saved);
  const back=changeGoals(failed,{type:"undo"});
  assert.deepEqual(back.selected,defaults);
  assert.equal(changeGoals(back,{type:"undo"}),back);
  const edited=changeGoals(applied,{type:"edit",choice:{...saved,preference:"near"}});
  assert.equal(changeGoals(edited,{type:"undo"}),edited);
});
test("7.15.0-dev.3 applying goals to another set of reports never overwrites measurements",async()=>{
  const reports=[parsed(loadFixture()),parsed(loadFixture(5))];
  const original=structuredClone(reports);
  const choice=await readGoalFile(JSON.stringify(await writeGoalFile(saved)));
  const {selected}=changeGoals(changeGoals(begin(),{type:"received",ticket:1,choice}),{type:"confirm"});
  assert.equal(capacityReview(reports,readTargets(selected.fields).targets!,selected.preference)?.passing,2);
  assert.deepEqual(reports,original);
});
test("7.15.0-dev.4 newer reads, manual edits and cancellation invalidate old tickets",()=>{
  const late={type:"received",ticket:1,choice:saved} as const;
  const second=changeGoals(begin(),{type:"read",ticket:2});
  for(const state of [second,changeGoals(begin(),{type:"edit",choice:defaults}),
    changeGoals(begin(),{type:"cancel"}),changeGoals(preview(),{type:"cancel"})]){
    assert.equal(changeGoals(state,late),state);
    assert.equal(changeGoals(state,{type:"confirm"}),state);
  }
  const complete=changeGoals(second,{...late,ticket:2});
  assert.equal(changeGoals(complete,{...late,choice:null}),complete);
});
test("7.15.0-dev.5 recovery keeps invalid local input private and reversible",()=>{
  const unfinished={...defaults,fields:{...defaults.fields,answer:""}};
  const pending=changeGoals(initialGoals(unfinished),{type:"read",ticket:1});
  const active=changeGoals(changeGoals(pending,{type:"received",ticket:1,choice:saved}),{type:"confirm"});
  assert.ok(readTargets(active.selected.fields).targets);
  const restored=changeGoals(active,{type:"undo"});
  assert.equal(restored.selected.fields.answer,"");
  assert.equal(readTargets(restored.selected.fields).targets,null);
});
