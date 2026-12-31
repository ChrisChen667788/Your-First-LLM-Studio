import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {stockTasks,type StockReport,type StockRow,type StockSide} from "../features/benchmark/inventory";
import {parseRetry,retrySchema,type StockRetry} from "../features/benchmark/inventory-retry";
import {groupStockErrors,type ErrorRun} from "../features/benchmark/stock-error-history";
import {explainedSchema,observationsSchema,parseStockObservations} from "../features/benchmark/stock-observations";
import type {ReplyEvidence} from "../features/benchmark/stock-reply-evidence";
import {stockRuns} from "./fixtures/stock-repeat";

const hash=(report:StockReport|StockRetry)=>createHash("sha256").update(JSON.stringify(report)).digest("hex");
function answer(slot:number,output?:string):StockRow {
  const {sku,units}=stockTasks[slot-1];
  return {slot,status:"complete",output:output??JSON.stringify({sku,units}),ms:10};
}
function retry(first:StockReport,slots:number[],A:StockRow[],B:StockRow[],stop:StockRetry["stop"]=null){
  return parseRetry(JSON.stringify({...first,schema:retrySchema,slots,source:hash(first),stop,
    A:{...first.A,rows:A},B:{...first.B,rows:B}}));
}

test("full reports separate sides, slots, and distinct reasons on the same field, even when order changes",()=>{
  const {first,second}=stockRuns();
  second.A.rows[2]=answer(3,'{"sku":"136","units":21}');
  const groups=groupStockErrors([{report:first},{report:second}]);
  assert.deepEqual(groups[0],{side:"B",slot:3,category:"sku",fieldIssue:"value",rounds:[0,1],passes:[]});
  assert.deepEqual(groups.filter(g=>g.slot===3&&g.side==="A").map(g=>[g.fieldIssue,g.rounds,g.passes]),
    [["value",[0],[]],["leading",[1],[]]]);
  const other=groups.find(g=>g.slot===2&&g.side==="A")!;
  assert.deepEqual(other.rounds,[0]);
  assert.deepEqual(other.passes,[1]);
  assert.deepEqual(groupStockErrors([]),[]);
});

test("a sparse retest keeps every original issue, including after a pass and a later regression",()=>{
  const {first}=stockRuns();
  first.B.rows[2]=answer(3,'{"sku":"private-sku","units":"21","private-key":true,"extra-secret":"sensitive-answer"}');
  const fixed=retry(first,[3,6],[answer(3),answer(6)],[answer(3),answer(6)]);
  const again=retry(first,[3],[answer(3)],[answer(3,'{"units":"21","sku":"0136"}')]);
  const runs=[{report:first},{report:fixed,attempt:2},{report:again,attempt:4}];
  const saved=structuredClone(runs);
  const groups=groupStockErrors(runs);
  const affected=groups.filter(g=>g.slot===3&&g.side==="B");
  assert.equal(affected.length,3);
  assert.deepEqual(affected.find(g=>g.category==="units")?.rounds,[0,2]);
  assert.deepEqual(affected.find(g=>g.category==="sku")?.rounds,[0]);
  assert.deepEqual(affected.find(g=>g.category==="extra")?.rounds,[0]);
  for(const group of affected)assert.deepEqual(group.passes,[1]);
  assert.deepEqual(groups.find(g=>g.slot===6&&g.side==="B")?.passes,[1]);
  assert.deepEqual(groups.find(g=>g.slot===2&&g.side==="A")?.rounds,[0]);
  assert.doesNotMatch(JSON.stringify(groups),/private-|secret|sensitive-answer|0136|output|source|ollama|lm-studio/);
  assert.deepEqual(runs,saved);
});

test("only completed rows count, an identity interruption invalidates both errors and passes from that run",()=>{
  const {first}=stockRuns();
  const partial=retry(first,[3,6],[answer(3)],[],"service");
  const drift=retry(first,[3,6],[answer(3),answer(6)],[answer(3,"{}")],"identity");
  assert.deepEqual(groupStockErrors([{report:drift}]),[]);
  const groups=groupStockErrors([{report:first},{report:drift},{report:partial}]);
  assert.deepEqual(groups.find(g=>g.slot===3&&g.side==="A")?.passes,[2]);
  assert.deepEqual(groups.find(g=>g.slot===3&&g.side==="B")?.passes,[]);
  assert.deepEqual(groups.find(g=>g.slot===6&&g.side==="A")?.passes,[]);
  assert.ok(groups.every(g=>g.rounds.length===1&&g.rounds[0]===0));
});

function observed(first:StockReport,ms:number,status:"format"|"filtered",reply?:ReplyEvidence):ErrorRun {
  const report=retry(first,[1,3],[answer(1),answer(3)],[answer(1),{slot:3,ms,status}]);
  const source=hash(report);
  const good:ReplyEvidence={body:"text",format:"json",finish:"stop"};
  const lane=(side:StockSide)=>({expectedContext:null,maxContext:null,loadedContext:null,preflightMs:1,
    rows:report[side].rows.map(r=>({slot:r.slot,beforeMs:1,requestMs:r.ms-1,afterMs:1,promptTokens:null,
      cachedTokens:null,cacheInvalid:false,inputTruncated:null,reply:reply&&(side==="B"&&r.slot===3?reply:good)}))});
  const schema=reply?explainedSchema:observationsSchema;
  const data={schema,source,condition:"unspecified",A:lane("A"),B:lane("B")};
  return {report,observation:parseStockObservations(JSON.stringify(data),report,source)};
}

test("legacy format-only records never acquire a specific v2 cause from another round",()=>{
  const {first}=stockRuns();
  const syntax:ReplyEvidence={body:"text",finish:"stop",format:"syntax"};
  const v1=observed(first,12,"format");
  const noFile=observed(first,13,"format");
  const groups=groupStockErrors([v1,observed(first,14,"format",syntax),{report:noFile.report},
    observed(first,15,"format",{...syntax,format:"duplicate"}),observed(first,16,"format",syntax)]);
  assert.equal(groups.length,3);
  assert.ok(groups.every(g=>g.category==="format"&&g.side==="B"&&g.slot===3));
  assert.deepEqual(groups.find(g=>g.reply===undefined)?.rounds,[0,2]);
  assert.deepEqual(groups.find(g=>g.reply?.format==="syntax")?.rounds,[1,4]);
  assert.deepEqual(groups.find(g=>g.reply?.format==="duplicate")?.rounds,[3]);
});

test("identical high-level statuses with different body or finish evidence stay separate",()=>{
  const {first}=stockRuns();
  const missing:ReplyEvidence={body:"missing",format:"empty",finish:"content_filter"};
  const groups=groupStockErrors([observed(first,20,"filtered",missing),
    observed(first,21,"filtered",{...missing,body:"null"}),observed(first,22,"filtered",{...missing,finish:"stop"}),
    observed(first,23,"filtered",missing)]);
  assert.equal(groups.length,3);
  assert.deepEqual(groups[0].rounds,[0,3]);
  assert.deepEqual(groups[0].reply,missing);
  assert.deepEqual(groups.find(g=>g.reply?.body==="null")?.rounds,[1]);
  assert.deepEqual(groups.find(g=>g.reply?.finish==="stop")?.rounds,[2]);
});
