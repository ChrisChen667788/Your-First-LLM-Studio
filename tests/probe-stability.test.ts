import { strict as assert } from "node:assert";
import test from "node:test";
import { parseProbe, type ProbeReport } from "../features/benchmark/json-probe";
import { compareProbes, visibleSlots, differentConditions } from "../features/benchmark/probe-stability";
import { probeFixture } from "./fixtures/json-probe";

function runs(rounds=2) {
  const a=probeFixture(rounds), b=probeFixture(rounds);
  b.rows[0].ms++;
  return [a,b] as const;
}
function grade(report:ProbeReport,i:number,correct:boolean) {
  report.rows[i].outcome=correct?"correct":"value";
  Object.assign(report.rows[i].detail!,{shape:"object",unfenced:null});
}
function read(report:ProbeReport){return parseProbe(JSON.stringify(report));}
function compare(a:ProbeReport,b:ProbeReport) {
  const {analysis,reasons}=compareProbes(read(a),read(b));
  assert.ok(analysis,reasons.join(", "));
  return analysis;
}
test("7.20.0-dev.1 · A and B keep their own times and order",()=>{
  const [a,b]=runs();
  assert.deepEqual(compare(a,b).slots.slice(0,1).map(s=>[s.before?.ms,s.after?.ms]),[[450,451]]);
  assert.equal(compare(b,a).slots[0].after?.ms,450);
});
test("7.20.0-dev.2 · a new name, formatting or edited budget cannot create a second observation",()=>{
  const a=probeFixture(), b=parseProbe(JSON.stringify(a,null,4));
  b.budgetMs++;
  assert.deepEqual(compareProbes(a,b),{analysis:null,reasons:["duplicate","budget"]});
});
test("7.20.0-dev.3 · schema revision, order and observation index cannot be mixed",()=>{
  const [a,b]=runs();
  assert.throws(()=>read({...b,schema:"unknown"} as unknown as ProbeReport));
  b.rows[1].detail!.index++;
  assert.throws(()=>read(b));
  assert.deepEqual(differentConditions(a,b),["sequence"]);
  b.rows.reverse();
  assert.throws(()=>read(b));
});
test("7.20.0-dev.4 · list all plan differences together, never compute a partial match across plans",()=>{
  const a=probeFixture(2), b=probeFixture(3);
  b.timeoutMs++; b.budgetMs++; b.service="lm-studio";
  a.rows[0].detail!.mode="standard"; b.rows[2].detail!.mode="thinking";
  assert.deepEqual(compareProbes(read(a),read(b)),{analysis:null,reasons:["service","timeout","budget","rounds","mode"]});
});
test("7.20.0-dev.5 · even full echoes lack an artifact ID, identity stops block comparisons",()=>{
  const [a,b]=runs();
  assert.ok(compare(a,b).descriptiveOnly);
  assert.deepEqual(compareProbes(a,read({...b,stopped:"identity",rows:[]})),{analysis:null,reasons:["identity"]});
});
test("7.21.0-dev.1 · alternating method order preserves method, round and task across all 32 slots",()=>{
  const data=compare(...runs(4));
  assert.equal(new Set(data.slots.map(s=>[s.round,s.task,s.arm].join("-"))).size,32);
  assert.deepEqual(data.slots.filter(s=>s.task===1&&s.arm==="prompt").map(s=>s.id),[1,10,17,26]);
});
test("7.21.0-dev.2 · recurring format errors are separate from pass counts",()=>{
  const data=compare(...runs());
  assert.equal(visibleSlots(data,"persistent","prompt").length,4);
  assert.equal(visibleSlots(data,"passed","all").length,8);
});
test("7.21.0-dev.3 · a repaired response is counted only for the recovered method",()=>{
  const [a,b]=runs();grade(b,3,true);
  assert.deepEqual(compare(a,b).arms.map(r=>r.recovered),[1,0]);
});
test("7.21.0-dev.4 · exchanging earlier and later inverts a new failure",()=>{
  const [a,b]=runs();grade(b,1,false);
  assert.equal(compare(a,b).slots[1].change,"new");
  assert.equal(compare(b,a).slots[1].change,"recovered");
});
test("7.21.0-dev.5 · failure category changed even if neither response passed",()=>{
  const [a,b]=runs();grade(b,3,false);
  const data=compare(a,b);
  assert.equal(data.slots[3].change,"changed");
  assert.equal(data.arms[0].changed,1);
  assert.equal(data.arms[0].failed,4);
});
test("7.22.0-dev.1 · per-method exclusive totals equal planned slots including budget stops",()=>{
  const [a,b]=runs();b.rows.length=3;b.stopped="budget";
  const data=compare(a,b);
  for(const arm of data.arms) assert.equal(arm.passed+arm.failed+arm.new+arm.recovered+arm.missing+arm.unfinished,arm.planned);
  assert.equal(data.complete,1);
});
test("7.22.0-dev.2 · schema-only wins must coincide in both files",()=>{
  const [a,b]=runs();grade(b,3,true);
  assert.equal(compare(a,b).sameGain,1);
});
test("7.22.0-dev.3 · prompt-only wins must coincide in both files",()=>{
  const [a,b]=runs();grade(a,5,true);
  assert.equal(compare(a,b).sameLoss,1);
});
test("7.22.0-dev.4 · opposite changes do not cancel task reversals",()=>{
  const [a,b]=runs();for(const i of [2,4]){grade(b,i,false);grade(b,i+1,true);}
  const data=compare(a,b);
  assert.deepEqual([data.reversals,data.deltaA,data.deltaB,data.directionChanged,data.withinRunConflict],[2,0,0,false,true]);
  assert.equal(visibleSlots(data,"reversed","schema").length,2);
});
test("7.22.0-dev.5 · reversal of the net count uses a common denominator",()=>{
  const [a,b]=runs(1);grade(a,0,false);grade(b,1,false);
  assert.ok(compare(a,b).directionChanged);
  b.rows.length=1;b.stopped="budget";
  const data=compare(a,b);
  assert.deepEqual([data.complete,data.deltaA,data.deltaB,data.directionChanged],[0,0,0,false]);
});
test("7.23.0-dev.1 · both error filters find a format error followed by a bad value",()=>{
  const [a,b]=runs();grade(b,3,false);
  const data=compare(a,b);
  for(const f of ["format","value"] as const) assert.ok(visibleSlots(data,f,"prompt").some(s=>s.id===4));
});
test("7.23.0-dev.2 · incomplete replies and absent slots are neither new errors nor recoveries",()=>{
  const [a,b]=runs();b.rows.length=2;b.stopped="budget";
  b.rows[0].outcome="truncated";b.rows[0].detail!.finish="length";
  b.rows[1].outcome="empty";b.rows[1].detail!.shape="none";
  const d=compare(a,b);
  assert.deepEqual([d.complete,...d.arms.map(r=>[r.unfinished,r.missing,r.new])],[0,[1,7,0],[1,7,0]]);
});
test("7.23.0-dev.3 · fence contents are diagnostic only",()=>{
  const [a,b]=runs();
  a.rows[3].detail!.unfenced="value"; b.rows[3].detail!.unfenced="format";
  const d=compare(a,b);
  assert.equal(d.slots[3].change,"changed");
  for(const f of ["fenceValue","fenceFormat"] as const) assert.equal(visibleSlots(d,f,"prompt")[0].id,4);
  assert.equal(d.arms[0].recovered,0);
});
test("7.23.0-dev.4 · fluctuations are within one method, task and run",()=>{
  const [a,b]=runs();grade(b,0,false);
  const d=compare(a,b);
  assert.deepEqual(visibleSlots(d,"unstable","all").map(s=>s.id),[1,10]);
});
test("7.23.0-dev.5 · first review match follows report order, not category order",()=>{
  const d=compare(...runs());
  assert.equal(visibleSlots(d,"review","all")[0].id,4);
  assert.equal(visibleSlots(d,"review","schema")[0].id,6);
  assert.equal(visibleSlots(d,"new","all").length,0);
});
