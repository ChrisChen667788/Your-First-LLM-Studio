import {strict as assert} from "node:assert";
import {test} from "node:test";
import {stockRuns} from "./fixtures/stock-repeat";
import {narrowSelection,recipeDelta,scopeChange,sortedSlots,type StockCheck} from "../features/benchmark/stock-scope";
import {makeStockRecipe,readStockRecipe,taskSlots} from "../features/benchmark/stock-recovery";
import {parseStockIdentity,compareStockIdentity} from "../features/benchmark/stock-identity";

const digest=(digit:string)=>digit.repeat(64);
function check(field:string):StockCheck{
  const lane={service:"ollama",modelHash:digest("a"),resident:null,reply:null,catalog:null,
    maxContext:8192,loadedContext:4096,variantHash:null,quantizationHash:null,instanceHash:null,
    replyModelHash:null,revisionHash:null,serviceVersionHash:null,serviceVersion:null,
    templateHash:digest("b"),temperature:0,topP:null,maxTokens:100,stopHash:null};
  const initial={tasks:"inventory.zh.1",schema:"studio.stock-identity.v2",source:digest("0"),A:lane,B:lane};
  const second={...initial,source:digest("1"),B:{...lane,[field]:digest("c")}};
  return compareStockIdentity(parseStockIdentity(JSON.stringify(initial)),parseStockIdentity(JSON.stringify(second)));
}
test("9.36 · budget changes preserve eligible tasks while a changed lane or template requires all pairs",()=>{
  const {first}=stockRuns();
  const plan=makeStockRecipe(first,[1,2,4],[3],10000);
  const delta=recipeDelta(first,plan,{...plan,budgetMs:20000});
  assert.ok(delta.compatible&&delta.budgetChanged);
  assert.deepEqual(delta.skipped,[3]);
  assert.deepEqual(delta.added,[]);
  assert.deepEqual(delta.removed,[]);
  for(const field of ["modelHash","templateHash"]){
    const comparison=check(field);
    assert.deepEqual(scopeChange(comparison),{full:true,template:field==="templateHash",changed:["B"]});
    assert.equal(narrowSelection(first,plan.slots,[],{check:comparison}),null);
  }
  assert.deepEqual(scopeChange(),{full:false,template:false,changed:[]});
});
test("9.38 · review a checklist with no answers, compare prior selection and export a fresh allowlist",async()=>{
  const {first}=stockRuns();
  const recipe=makeStockRecipe(first,[2,4,5],[2,3],30000);
  const restored=await readStockRecipe(new Blob([JSON.stringify(recipe)]));
  const prior={...recipe,slots:[2,3,4],critical:[1,2]};
  assert.deepEqual(recipeDelta(first,restored,prior),{
    compatible:true,added:[5],removed:[3],requiredAdded:[3],requiredRemoved:[1],skipped:[3],budgetChanged:false,
  });
  assert.ok(!recipeDelta(first,{...recipe,order:"BA"},prior).compatible);
  assert.ok(!recipeDelta(first,{...recipe,timeoutMs:2000},prior).compatible);
  assert.ok(!recipeDelta(first,{...recipe,mode:"schema"},prior).compatible);
  const clean=makeStockRecipe(first,restored.slots,restored.critical,restored.budgetMs);
  assert.deepEqual(clean,restored);
  assert.doesNotMatch(JSON.stringify(clean),/sensitive|source|file|model|service|device|host|machine|hash|digest|sku|ollama/i);
  await assert.rejects(readStockRecipe(new Blob([JSON.stringify({...clean,host:"machine"})])));
});
test("9.38 · narrowing retains failures, unanswered items and required passes, never resurrects unselected tasks",()=>{
  const {first}=stockRuns();
  const before=[1,2,3,4,5,6];
  assert.deepEqual(narrowSelection(first,before,[]),[1,2,3,5,6]);
  assert.deepEqual(before,taskSlots);
  assert.equal(narrowSelection(first,before,[4]),null);
  assert.equal(narrowSelection(first,[4],[]),null);
  assert.equal(narrowSelection(first,before,[],{pending:true}),null);
  assert.deepEqual(narrowSelection(first,[1,4,6],[3]),[1,6]);
  assert.deepEqual(sortedSlots([6,4,3,3,9]),[3,4,6]);
  const retry={slots:[1],A:first.A,B:{...first.B,rows:[first.A.rows[0]]}};
  assert.deepEqual(narrowSelection(first,[1,4],[],{retry}),[1]);
  first.A.rows.length=2;first.stop="timeout";
  assert.equal(narrowSelection(first,before,[]),null);
});
