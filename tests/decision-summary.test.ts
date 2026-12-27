import assert from "node:assert/strict";
import test from "node:test";
import { checkDecisionReturn } from "@/features/benchmark/decision-return";
import {
  compareDecisionSummaries,makeDecisionSummary,readDecisionSummary,summaryBytes,summaryKeys,
  summaryPattern,writeDecisionSummary,
} from "@/features/benchmark/decision-summary";
import { returnFixture,sealDecision,visibleScene } from "./fixtures/decision-return";

async function replay(mode?:"locked"|"gap"|"gate") {
  const a=returnFixture(),b=returnFixture(a);
  if(mode==="locked") {
    a.session.policy.decisionScope="confirmation";
    a.session.policy.latencyWeight=0;
    sealDecision(a);
  }
  if(mode==="gap") b.session.policy.minSources=9;
  if(mode==="gate") b.session.policy.maxLatencyMs=300;
  sealDecision(b);
  const result=await checkDecisionReturn(visibleScene(b),a);
  if("issue" in result) assert.fail(result.issue);
  return result.result;
}
test("8.16 · no source, verdict text, raw score, task order or identifying information leaves the report",async()=>{
  const result=await replay();
  const file=writeDecisionSummary(result);
  Object.assign(result,{notes:"PRIVATE",url:"http://example.org"});
  result.before.score=.417231;
  result.tasks.rows.reverse();
  for(const row of result.tasks.rows) row.pairId="PRIVATE";
  assert.equal(writeDecisionSummary(result),file);
  assert.doesNotMatch(file,/PRIVATE|reviewId|source-|case-|\bWork\b|score|.417231/);
  assert.deepEqual(Object.keys(JSON.parse(file)),["version",...summaryKeys]);
  assert.ok(Object.values(JSON.parse(file)).every(x=>x===null || typeof x==="number" || typeof x==="boolean"));
});
test("8.16 · summaries preserve the four categories in a reversible, small, independent representation",async()=>{
  const result=await replay();
  const file=writeDecisionSummary(result);
  const summary=makeDecisionSummary(result);
  assert.equal(summaryPattern(summary),"policy");
  assert.deepEqual([summary.previous,summary.current,summary.previousWithCurrent,summary.currentWithPrevious],[2,1,1,2]);
  assert.ok(Buffer.byteLength(file)<=summaryBytes);
  assert.deepEqual(readDecisionSummary(file),{data:summary});
});
test("8.16 · confirmation cannot acquire synthetic replay results on round-trip",async()=>{
  const summary=makeDecisionSummary(await replay("locked"));
  assert.equal(summaryPattern(summary),"locked");
  assert.equal(summary.previousWithCurrent,null);
  assert.equal(summary.currentWithPrevious,null);
  assert.deepEqual(readDecisionSummary(JSON.stringify(summary)),{data:summary});
  assert.deepEqual(readDecisionSummary(JSON.stringify({...summary,currentWithPrevious:0})),{issue:"inconsistent"});
});
test("8.16 · source gaps retain decision direction and do not turn into a positive verdict",async()=>{
  const result=await replay("gap");
  assert.equal(result.needed,3);
  assert.equal(summaryPattern(makeDecisionSummary(result)),"unproven");
  assert.ok("data" in readDecisionSummary(writeDecisionSummary(result)));
  const other=makeDecisionSummary(await replay("gate"));
  assert.equal(other.current,3);
  assert.ok(compareDecisionSummaries(makeDecisionSummary(result),other).evidence);
});
test("8.16 · review and coverage count private tasks once per material, not per generation",async()=>{
  const result=await replay("gate");
  const summary=makeDecisionSummary(result);
  assert.equal(summary.tasks,6);
  assert.equal(summary.common,6);
  assert.equal(summary.needsReview,6);
  assert.equal(result.now.hard,12);
  result.tasks.unmatched=20;
  assert.throws(()=>writeDecisionSummary(result));
});

test("8.17 · guard bytes, allow BOM and reordered keys, reject ambiguous or rounded numbers and duplicate keys",async()=>{
  const sample=makeDecisionSummary(await replay());
  const raw=JSON.stringify(sample);
  assert.deepEqual(readDecisionSummary("\uFEFF"+JSON.stringify(Object.fromEntries(Object.entries(sample).reverse()),null,2)),{data:sample});
  for(const bad of [raw.replace('"version":1','"version":2,"version":1'),raw.replace('"common":6','"common":6e0'),
    raw.replace('"common":6','"common":6.0000000000000001'),raw.replace('"common":6','"common":-0'),"{}",'{"x":1}',"[]","false"])
    assert.deepEqual(readDecisionSummary(bad),{issue:"format"});
  for(const oversized of ["",raw+" ".repeat(summaryBytes),"汉".repeat(450)])
    assert.deepEqual(readDecisionSummary(oversized),{issue:"size"});
});
test("8.17 · unknown fields, protocol versions and untrusted types are not mapped to current results",async()=>{
  const sample=makeDecisionSummary(await replay());
  for(const patch of [{raw:"x"},{constructor:"hidden"},{sourceGap:1.1},{tasks:-1},{tasks:257},{common:"6"},
    {previous:4},{previousWithCurrent:false},{conditionsChanged:0},{criteriaChanges:13},{sourceGap:10001},{current:null}])
    assert.deepEqual(readDecisionSummary(JSON.stringify({...sample,...patch})),{issue:"format"});
  assert.deepEqual(readDecisionSummary(JSON.stringify({...sample,version:2})),{issue:"version"});
});
test("8.17 · reject inconsistent denominators, coverage, review and decision directions",async()=>{
  const sample=makeDecisionSummary(await replay());
  for(const patch of [{priorUnmatched:1},{common:5},{needsReview:7},{added:1},{criteriaChanges:0},
    {uncertain:1,common:5,priorUnmatched:1,needsReview:0},{current:2,sourceGap:1}])
    assert.deepEqual(readDecisionSummary(JSON.stringify({...sample,...patch})),{issue:"inconsistent"});
});
test("8.17 · comparison never pools counts or reissues the reference file",async()=>{
  const result=await replay(),source=writeDecisionSummary(result),current=makeDecisionSummary(result);
  const other={...current,priorUnmatched:2,common:4,added:2,conditionsChanged:true};
  const diff=compareDecisionSummaries(current,other);
  assert.equal(diff.coverage,true);
  assert.equal(diff.conditions,true);
  assert.equal(diff.changed.length,4);
  assert.equal(writeDecisionSummary(result),source);
});
test("8.17 · equal summaries remain aggregate matches only, confirmation requires a visible limitation",async()=>{
  const current=makeDecisionSummary(await replay("locked"));
  const diff=compareDecisionSummaries(current,structuredClone(current));
  assert.equal(diff.locked,true);
  assert.deepEqual(diff.changed,[]);
  assert.equal(diff.coverage,false);
});
