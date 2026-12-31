import assert from "node:assert/strict";
import test from "node:test";
import { stockRuns } from "./fixtures/stock-repeat";
import { inventoryBytes, sides, stockTasks, type StockReport } from "../features/benchmark/inventory";
import { analyzeStockStability, maxStockRuns, readStabilityRun } from "../features/benchmark/stock-stability";

const file = (value:unknown) => new Blob([JSON.stringify(value)]);
const change = (r:StockReport) => {
  const copy = structuredClone(r);
  copy.B.rows[0].ms++;
  return copy;
};
function varyText(run:StockReport,side:"A"|"B",slot:number) {
  const row = run[side].rows[slot-1];
  assert(row.status === "complete");
  const {sku,units} = JSON.parse(row.output);
  row.output = JSON.stringify({units,sku},null,1);
}

test("9.37 · only distinct completed paired runs contribute", async () => {
  const {first,second} = stockRuns();
  assert.equal(analyzeStockStability([]),null);
  assert.equal(analyzeStockStability([first]),null);
  assert.equal(analyzeStockStability([first,structuredClone(first)]),null);
  const read = await readStabilityRun([first],file(second));
  assert.deepEqual(read,{report:second});
  second.stop = "timeout";
  second.A.rows.pop();
  assert.equal(analyzeStockStability([second,first]),null);
  assert.deepEqual(await readStabilityRun([first],file(second)),{issue:"incomplete"});
  assert.deepEqual(await readStabilityRun([second],file(first)),{issue:"incomplete"});
  assert.deepEqual(await readStabilityRun([first],file({...first,schema:"studio.stock-retry.v1"})),{issue:"invalid"});
});

test("9.37 · reversed request order does not exchange lanes, and answers are compared separately from grades", () => {
  const {first,second} = stockRuns();
  varyText(second,"A",4);
  varyText(second,"B",3);
  const result = analyzeStockStability([first,second])!;
  assert.equal(result.orderChanged,true);
  assert.equal(result.rounds,2);
  assert.deepEqual([result.A,result.B,result.paired,result.excluded],[1,1,4,2]);
  assert.deepEqual(result.rows.map(row=>[row.A,row.B,row.paired]),[
    ["changed","changed",true],["changed","samePass",true],
    ["sameFail","variedFail",true],["variedPass","changed",true],
    ["gap","samePass",false],["gap","gap",false],
  ]);
  assert.deepEqual(analyzeStockStability([second,first]),result);
  assert.doesNotMatch(JSON.stringify(result),/sku|units|sensitive-answer|output|custom_id|model|update|temperature|ollama/i);
});

test("9.37 · a gap in any round removes a task from both counts, even after two successful rounds", () => {
  const {first} = stockRuns();
  const second = change(first);
  for (const status of ["empty","truncated","filtered","format","incomplete","tool"] as const) {
    const third = change(second);
    third.B.rows[3] = {slot:4,ms:7,status};
    const before = analyzeStockStability([first,second])!;
    assert.equal(before.paired,4);
    const result = analyzeStockStability([first,second,third])!;
    assert.equal(result.paired,3);
    assert.equal(result.A,before.A-1);
    assert.equal(result.B,before.B-1);
    assert.equal(result.rows[3].A,"samePass");
    assert.equal(result.rows[3].B,"gap");
  }
  for (const side of sides) second[side].rows = stockTasks.map((_,i)=>({slot:i+1,ms:3,status:"empty"}));
  assert.equal(analyzeStockStability([first,second])?.paired,0);
});

test("9.37 · repeated files, reordered JSON keys, modified headers and stripped optional timings do not inflate sample size", async () => {
  const {first,second} = stockRuns();
  const reordered = {B:second.B, ...Object.fromEntries(Object.entries(second).reverse())};
  const again = new Blob(["\n"+JSON.stringify(reordered,null,2)+"\n"]);
  assert.deepEqual(await readStabilityRun([first,second],again),{issue:"duplicate"});
  const relabelled:StockReport = structuredClone(second);
  relabelled.order = "AB";
  relabelled.A.rows[0].loadNs = 4;
  assert.deepEqual(await readStabilityRun([first,second],file(relabelled)),{issue:"duplicate"});
  assert.equal(analyzeStockStability([first,second,relabelled,first])?.rounds,2);
});

test("9.37 · reject lane changes, mixed constraints, inconsistent row ordering and overlarge imports", async () => {
  const {first,second} = stockRuns();
  for (const altered of [
    {...second,A:second.B,B:second.A},{...second,mode:"schema" as const},
    {...second,timeoutMs:60000},{...second,budgetMs:360000},
  ]) {
    assert.deepEqual(await readStabilityRun([first],file(altered)),{issue:"settings"});
    assert.equal(analyzeStockStability([first,altered]),null);
  }
  second.A.rows.reverse();
  assert.deepEqual(await readStabilityRun([first],file(second)),{issue:"invalid"});
  assert.equal(analyzeStockStability([first,second]),null);
  assert.deepEqual(await readStabilityRun([first],new Blob([" ".repeat(inventoryBytes+1)])),{issue:"invalid"});
  assert.deepEqual(await readStabilityRun(Array(maxStockRuns).fill(first),file(second)),{issue:"limit"});
});
