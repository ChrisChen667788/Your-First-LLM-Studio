import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePersonalJson, normalizePersonalJsonRule, rescorePersonalAnswer } from "../lib/agent/benchmark-personal-json";
import { extractionPack, tryExtraction } from "../features/benchmark/extraction-draft";
import { rebuildUpgradePlan } from "../features/benchmark/upgrade-planner";
import { readPersonalImport } from "../features/benchmark/upgrade-import";

const numeric = (n: number) => normalizePersonalJsonRule({version:1, fields:[{key:"q",type:"number",equals:n}]});
const grade = (literal: string, target: number) => evaluatePersonalJson('{"q":'+literal+'}',numeric(target),"check");

test("an integer task retains its verdict from draft through the plan, final score and replay", () => {
  for (const [target, literal] of [[0,"1e-400"],[1,"1.0000000000000001"],[-1,"-0.9999999999999999999"],
    [9007199254740991,"9007199254740991.1"]] as const) {
    const draft=extractionPack("Warehouse",[{
      source:"stock", prompt:"Extract the number of boxes", exact:true,critical:true,
      fields:[{key:"q", type:"number",value:String(target)}],
    }],"en");
    const pack=readPersonalImport(JSON.stringify(draft),"json","en");
    const plan=rebuildUpgradePlan({input:{pack,baselineId:"A",candidateId:"B",rounds:1,seed:"extract-v1",
      mode:"stratified",subset:"all",holdoutPercent:0,budget:{kind:"calls",calls:2}}});
    const rule=plan.selected[0].jsonRule!, output='{"q":'+literal+'}';
    assert.equal(Number(literal), target);
    assert.deepEqual(tryExtraction(output,rule),{reason:"value",key:"q"});
    const score=evaluatePersonalJson(output,rule,"test");
    assert.equal(score.evaluation?.evaluatorVersion,"1.2");
    assert.equal(score.passed,false);
    assert.equal(score.evaluation?.checks?.find(c=>c.kind==="value")?.actual,literal);
    assert.deepEqual(rescorePersonalAnswer({ok:true,outputText:output,outputTruncated:false},rule,"test"),score);
  }
});

test("ordinary JSON numbers preserve notation equivalence, types and unsafe integer handling", () => {
  for(const [literal,n] of [["0",0],["-0.0e-400",0],["10.000",10],["0.10E+2",10],["-70e-1",-7],
    ["1.230e-1",0.123],["90071992547409910e-1",Number.MAX_SAFE_INTEGER]] as const) {
    assert.equal(grade(literal,n).passed,true,literal);
  }
  assert.equal(grade('"1.0"',1).passed,false);
  assert.equal(grade("9007199254740992.0",1).passed,null);
  assert.equal(grade("1e999999999999",0).passed,false);
  assert.equal(grade("-1e-999999999999",0).passed,false);
  assert.equal(evaluatePersonalJson('{"q":1.0,"q":1}',numeric(1),"dup").passed,false);
});

test("nested rounded values preserve exact field location, including escaped keys",()=>{
  const rule=normalizePersonalJsonRule({version:1,fields:[{key:"items",type:"array",equals:[{"a/b":3}]}]});
  const r=evaluatePersonalJson('{"items":[{"a\\u002fb":3.0000000000000001}]}',rule,"a");
  assert.equal(r.passed,false);
  assert.equal(r.evaluation?.checks?.find(c=>c.kind==="value")?.differencePath,"/items/0/a~1b");
});

test("amount checks compare the source spelling with both inclusive decimal boundaries",()=>{
  function price(literal:string,expected:number,tolerance:number){
    const rule=normalizePersonalJsonRule({version:1,fields:[{key:"q",type:"number",amount:{expected,tolerance}}]});
    return evaluatePersonalJson('{"q":'+literal+'}',rule,"price").passed;
  }
  for(const sign of [1,-1]){
    const prefix=sign<0?"-":"";
    for(const n of ["1.000","1.020","102e-2"])assert.equal(price(prefix+n,1.01*sign,0.01),true);
    for(const n of ["0.9999999999999999999","1.020000000000000001"])assert.equal(price(prefix+n,1.01*sign,0.01),false);
  }
  assert.equal(price("1e-400",0,0),false);
  assert.equal(price("1e-400",0,0.01),true);
  assert.equal(price("-1e-400",0.01,0.01),false);
});

test("fallback for runtimes without reviver context preserves quoted strings and decimals", t=>{
  const parse=JSON.parse;
  t.mock.method(JSON,"parse",(text:string,reviver?: (key:string,value:unknown)=>unknown)=>
    parse(text,reviver?(key,value)=>reviver(key,value):undefined));
  const rule=normalizePersonalJsonRule({version:1,fields:[
    {key:"note",type:"string",equals:'"1e-300"'},
    {key:"value",type:"number",equals:1},
  ]});
  const row='{"note":"\\"1e-300\\"","value":';
  assert.equal(evaluatePersonalJson(row+"1.0}",rule,"legacy").passed,true);
  assert.equal(evaluatePersonalJson(row+"1.0000000000000001}",rule,"legacy").passed,false);
});
