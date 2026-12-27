import test from "node:test";
import assert from "node:assert/strict";
import { parseProbe, summarizeProbe, probeByteLimit } from "../features/benchmark/json-probe";
import { parseLoadFile } from "../features/benchmark/local-load-import";
import { probeFixture } from "./fixtures/json-probe";
import { diagnosticFixture } from "./fixtures/load-observations";

function changed(edit:(d:ReturnType<typeof probeFixture>)=>void) {
  const d=probeFixture(); edit(d); return JSON.stringify(d);
}
test("7.18 · independent contract accepts only correctly encoded bounded files",()=>{
  const good=JSON.stringify(probeFixture(4));
  assert.deepEqual(parseProbe("\uFEFF"+good),probeFixture(4));
  assert.throws(()=>parseLoadFile(good));
  assert.throws(()=>parseProbe(JSON.stringify(diagnosticFixture())));
  for(const invalid of [good.replace('{"schema"',String.raw`{"sch\u0065ma":"x","schema"`),
    good.replace('"index":0','"index":0,"index":0'),good+" ".repeat(probeByteLimit),
    changed(d=>Object.assign(d.rows[1].detail!,{reason:"text"})),changed(d=>Object.assign(d,{model:"text"}))])
    assert.throws(()=>parseProbe(invalid));
});
test("7.18 · assignment, nested indices, round, budget, token limit and row count are checked",()=>{
  for(const invalid of [
    changed(d=>d.rows.reverse()),changed(d=>d.rows[6].arm="prompt"),changed(d=>d.rows[1].detail!.index=0),
    changed(d=>d.rows[0].round=2),changed(d=>d.rows[2].task=3),changed(d=>d.rows.pop()),
    changed(d=>d.rounds=1),changed(d=>d.budgetMs=0),changed(d=>Object.assign(d,{outputLimit:1024})),
  ]) assert.throws(()=>parseProbe(invalid));
});
test("7.18 · pairs retain strict misses, first attempt and opposite directions",()=>{
  const d=parseProbe(JSON.stringify(probeFixture()));
  const s=summarizeProbe(d);
  assert.deepEqual([s.both,s.neither,s.fixed,s.lost,s.missing,s.planned],[2,2,2,2,0,8]);
  assert.deepEqual([s.schema.correct,s.schema.fenced,s.prompt.complete,s.comparable],[4,4,8,true]);
  assert.equal(s.schema.first,d.rows[1]);
  assert.equal(s.pairs[5].schema,d.rows[11]);
  assert.equal(s.pairs[5].change,"fixed");
});
test("7.18 · rejected, interrupted and missing requests stay in denominator",()=>{
  const partial=parseProbe(changed(d=>{
    d.stopped="rejected";d.rows.length=2;
    Object.assign(d.rows[1],{detail:null,outcome:"rejected"});
  }));
  const s=summarizeProbe(partial);
  assert.deepEqual([s.planned,s.missing,s.paired,s.prompt.correct,s.schema.complete,s.comparable],[8,8,0,1,0,false]);
  assert.equal(s.schema.first?.outcome,"rejected");
  assert.equal(s.pairs[4].schema,undefined);
  for(const invalid of [
    changed(d=>d.stopped="rejected"),changed(d=>d.rows[0].detail=null),
    changed(d=>d.rows[1].outcome="timeout"),changed(d=>d.rows[3].detail!.finish="length"),
    changed(d=>d.rows[3].outcome="correct"),changed(d=>d.rows[0].detail!.shape="integer"),
  ]) assert.throws(()=>parseProbe(invalid));
  for(const n of [0,1,2]) {
    const stopped=parseProbe(changed(d=>{d.rows.length=n;d.stopped="cancelled";}));
    assert.equal(summarizeProbe(stopped).paired,Math.floor(n/2));
  }
});
test("7.18 · unbalanced rounds or missing model echo suppress comparison",()=>{
  assert.equal(summarizeProbe(parseProbe(changed(d=>d.rows[1].detail!.echoed=false))).comparable,false);
  for(const rounds of [1,2,3,4])
    assert.equal(summarizeProbe(parseProbe(JSON.stringify(probeFixture(rounds)))).comparable,rounds%2===0);
});

test("7.18 · mixed known modes make the schema effect unidentifiable",()=>{
  const value=changed(d=>d.rows.forEach(r=>{r.detail!.mode=r.arm==="prompt"?"standard":"thinking";}));
  const view=summarizeProbe(parseProbe(value));
  assert.equal(view.comparable,false);
  assert.equal(view.modeConflict,true);
  assert.equal(view.paired,8);
});
