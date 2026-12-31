import assert from "node:assert/strict";
import test from "node:test";
import {stockTasks,stockSheets,type StockReport,type StockRow} from "../features/benchmark/inventory";
import {dualDecision,preset,readTargets} from "../features/benchmark/dual-decision";
import {stockCorrection,stockRowFields,stockRowFinding,correctionCounts,type CorrectionRetry} from "../features/benchmark/stock-correction";
import {stockRuns} from "./fixtures/stock-repeat";

function answer(slot:number,output?:string):StockRow {
  const {sku,units}=stockTasks[slot-1];
  return {slot,status:"complete",ms:2,output:output??JSON.stringify({sku,units})};
}
function fixture(){
  const {first}=stockRuns();
  for(const side of [first.A,first.B])side.rows=stockTasks.map((_,i)=>answer(i+1));
  return first;
}
function selected(run:StockReport,...slots:number[]):CorrectionRetry {
  return {slots,A:{service:run.A.service,rows:slots.map(slot=>answer(slot))},
    B:{service:run.B.service,rows:slots.map(slot=>answer(slot))}};
}

test("9.26 · show SKU and quantity independently without exposing other keys or answers",()=>{
  const run=fixture();
  run.B.rows[0]=answer(1,'{"sku":"private-sku","units":-1,"private-field":1}');
  const result=stockCorrection(run,[])!;
  assert.deepEqual(result.rows[0].B.before,{state:"fail",fields:{sku:"value",units:"value",extra:true}});
  assert.doesNotMatch(JSON.stringify(result),/private-/);
  assert.equal(result.after,undefined);
});
test("single-row errors match paired checks in reference order without retaining output or unknown keys",()=>{
  const run=fixture();
  const outputs=[
    '{"units":21.000000000000000001,"sku":"136","private-key":"private-answer"}',
    '{"units":21,"sku":null}',
    '{"sku":" 0136","units":"21"}',
    '{"units":2.1e1,"sku":"0136"}',
    '{"private-answer":1}',
    '[]',
  ];
  for(const output of outputs){
    const row=answer(3,output);
    run.B.rows[2]=row;
    const fields=stockRowFields(row);
    const paired=stockCorrection(run,[])!.rows[2].B.before;
    assert.deepEqual(stockRowFinding(row),paired);
    assert.deepEqual(fields,paired.fields);
    assert.doesNotMatch(JSON.stringify(fields),/private-/);
  }
  assert.deepEqual(stockRowFields(answer(3,outputs[0])),{sku:"leading",units:"value",extra:true});
  assert.deepEqual(stockRowFields(answer(3,outputs[3])),{});
  assert.equal(stockRowFinding(answer(3,outputs[3])).state,"pass");
});
test("format-only, invalid and missing responses never invent field locations",()=>{
  for(const status of ["empty","format","filtered","tool","truncated","incomplete"] as const)
    assert.deepEqual(stockRowFinding({slot:3,ms:2,status}),{state:"gap",fields:{}});
  for(const output of ['{"sku":', '{"units":20,"units":21}', 'null','x'.repeat(3000)])
    assert.deepEqual(stockRowFinding(answer(3,output)),{state:"gap",fields:{}});
});
test("9.26 · a lost leading zero must preserve the rest of the digits",()=>{
  const run=fixture();
  for(const [value,issue] of [['"032"',"leading"],['"32"',"leading"],['"12"',"value"],['"00032"',"value"],
    ['" 0032"',"whitespace"],["32","type"],["null","null"]]){
    run.A.rows[0]=answer(1,'{"sku":'+value+',"units":9}');
    assert.equal(stockCorrection(run,[])!.rows[0].A.before.fields.sku,issue);
  }
});
test("9.26 · a missing key, wrong type and invalid top level stay distinct",()=>{
  const run=fixture();
  run.A.rows[0]=answer(1,'{"sku":32}');
  run.A.rows[1]=answer(2,'[]');
  run.A.rows[2]=answer(3,'{"units":"21"}');
  const {rows}=stockCorrection(run,[])!;
  assert.deepEqual(rows[0].A.before.fields,{sku:"type",units:"missing"});
  assert.deepEqual(rows[1].A.before.fields,{shape:true});
  assert.deepEqual(rows[2].A.before.fields,{sku:"missing",units:"type"});
});
test("9.26 · zero, missing quantity and large decimal strings never collapse to one result",()=>{
  const run=fixture();
  run.A.rows[0]=answer(1,'{"sku":"0032","units":9.000000000000000001}');
  run.A.rows[1]=answer(2,'{"sku":"0048","units":2.40e1}');
  run.A.rows[2]=answer(3,'{"sku":"0136","units":9007199254740993}');
  run.B.rows[3]=answer(4,'{"sku":"0007"}');
  const {rows}=stockCorrection(run,[])!;
  assert.equal(rows[0].A.before.fields.units,"value");
  assert.equal(rows[1].A.before.state,"pass");
  assert.equal(rows[2].A.before.fields.units,"value");
  assert.equal(rows[3].A.before.state,"pass");
  assert.equal(rows[3].B.before.fields.units,"missing");
});
test("9.26 · only failures on the same field, side and retested slot count twice",()=>{
  const run=fixture(),retry=selected(run,1,3,5);
  run.B.rows[0]=answer(1,"{}");
  run.B.rows[2]=answer(3,"{}");
  run.A.rows[4]=answer(5,"{}");
  run.B.rows[5]=answer(6,"{}");
  retry.B.rows[0]=answer(1,'{"units":9,"sku":"32"}');
  retry.B.rows[1]={slot:3,status:"format",ms:2};
  retry.B.rows[2]=answer(5,"{}");
  const {rows}=stockCorrection(run,[],retry)!;
  assert.deepEqual(rows[0].B.repeated,["sku"]);
  assert.deepEqual(rows[2].B.repeated,[]);
  assert.deepEqual(rows[4].B.repeated,[]);
  assert.deepEqual(rows[4].A.repeated,[]);
  assert.equal(rows[5].B.after,undefined);
  assert.deepEqual(rows[5].B.repeated,[]);
});

test("9.27 · use the existing baseline decision and retain its veto reasons",()=>{
  const run=fixture();
  run.A.rows[0]=answer(1,"{}");run.A.rows[1]=answer(2,"{}");run.B.rows[5]=answer(6,"{}");
  const result=stockCorrection(run,[6])!;
  assert.deepEqual(result.before,dualDecision(stockSheets(run).review!,[6],readTargets(preset).targets!));
  assert.deepEqual(result.before.base.reasons,["veto"]);
  assert.deepEqual(result.before.base.vetoes,[6]);
  assert.equal(stockCorrection(run,[])!.before.base.verdict,"try");
});
test("9.27 · non-contiguous selected positions use original slot IDs and never choose the best answer",()=>{
  const run=fixture();
  run.A.rows[1]=answer(2,"{}");run.A.rows[2]=answer(3,"{}");run.B.rows[5]=answer(6,"{}");
  const saved=structuredClone(run),retry=selected(run,4,6);
  const good=stockCorrection(run,[6],retry)!;
  assert.equal(good.before.base.verdict,"retain");
  assert.equal(good.after!.base.verdict,"try");
  retry.B.rows[0]=answer(4,"{}");
  const bad=stockCorrection(run,[4,6],retry)!;
  assert.equal(bad.after!.base.B,5);
  assert.deepEqual(bad.after!.base.vetoes,[4]);
  assert.deepEqual(run,saved);
});
test("9.27 · missing selected answer clears old pass and interrupted original can be completed",()=>{
  const run=fixture(),retry=selected(run,2,6);
  retry.B.rows.pop();
  const gap=stockCorrection(run,[6],retry)!;
  assert.equal(gap.before.comparable,6);
  assert.equal(gap.after!.comparable,5);
  assert.equal(gap.after!.base.verdict,"insufficient");
  assert.deepEqual(gap.after!.base.keyGaps,[6]);
  assert.equal(gap.rows[5].B.after?.state,"gap");
  run.B.rows=[];run.stop="service";
  const fresh=stockCorrection(run,[],selected(run,1,2,3,4,5,6))!;
  assert.equal(fresh.before.comparable,0);
  assert.equal(fresh.after!.comparable,6);
});
test("9.27 · unselected required tasks stay distinct from missing retry evidence",()=>{
  const run=fixture(),retry=selected(run,3);
  retry.A.rows=[];
  const result=stockCorrection(run,[1,3,6],retry)!;
  assert.deepEqual(result.unchecked,[1,6]);
  assert.deepEqual(result.after!.base.keyGaps,[3]);
  assert.equal(stockCorrection(run,[1],{...retry,stop:"identity"}),null);
  assert.equal(stockCorrection({...run,stop:"identity"},[1]),null);
});
test("9.27 · preview and export contain only both verdicts and aggregate counts",()=>{
  const {first}=stockRuns(),retry=selected(first,5,6);
  const summary=correctionCounts(stockCorrection(first,[1,5],retry)!);
  assert.deepEqual(summary,{schema:"studio.stock-correction-counts.v1",count:6,required:2,unchecked:1,
    before:{verdict:"insufficient",comparable:4,A:2,B:2,vetoes:1,keyGaps:1},
    after:{verdict:"retain",comparable:6,A:4,B:4,vetoes:1,keyGaps:0}});
  assert.equal(correctionCounts(stockCorrection(first,[])!).after,null);
});
