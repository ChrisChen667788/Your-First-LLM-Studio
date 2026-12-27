import assert from "node:assert/strict";
import test from "node:test";
import { extractionFormat, extractionPrompt, extractionTasks } from "../features/benchmark/extraction-contract";
import { probeSlot } from "../features/benchmark/json-probe";
import {
  extractionBytes,extractionLimit,extractionReview,extractionSchema,extractionVerdict,
  gradeExtraction,parseExtraction,syntheticTrial,trialNames,type ExtractionReport,
} from "../features/benchmark/extraction-probe";

const row=syntheticTrial(1,"original").text;
function checks(raw:string) {
  const g=gradeExtraction(raw,1);
  assert.equal(g.kind,"fields");
  return g.checks;
}
function fixture():ExtractionReport {
  const rows=Array.from({length:8},(_,i)=>{
    const slot=probeSlot(i);
    const grade=syntheticTrial(slot.task,i===1?"extra":"original").result;
    return {...slot,grade,ms:22,echoed:true};
  });
  return {schema:extractionSchema,rounds:1,outputLimit:extractionLimit,budgetMs:300000,timeoutMs:60000,stopped:null,rows};
}
test("7.26.0-dev.1 fixed receipt tasks have their own protocol and correct synthetic controls",()=>{
  assert.equal(extractionTasks.length,4);
  for(let i=1;i<=4;i++) {
    assert.match(extractionPrompt(i),/fictional receipt/);
    for(const variant of trialNames) {
      const v=syntheticTrial(i,variant);
      assert.equal(v.strict,["original","optional","reorder"].includes(variant) || (variant==="null" && i%2===1),variant);
    }
  }
  assert.throws(()=>extractionPrompt(5));
  assert.throws(()=>parseExtraction(JSON.stringify({...fixture(),schema:"studio.total-pairs.v1"})));
});
test("7.26.0-dev.2 required keys cannot be omitted, optional booleans must be correct when present",()=>{
  assert.deepEqual(extractionFormat.json_schema.schema.required,["amount","currency","status","note"]);
  assert.equal(checks(syntheticTrial(1,"optional").text)[4],"omitted");
  assert.equal(checks(row.replace("true","false"))[4],"value");
  assert.equal(checks(row.replace("true","0"))[4],"type");
  assert.equal(checks(row.replace("true","null"))[4],"null");
  assert.deepEqual(checks("{}"),["missing","missing","missing","missing","omitted"]);
});
test("7.26.0-dev.3 reordering is observable but neutral, even with extra numeric keys",()=>{
  const original=syntheticTrial(1,"original").result;
  const reversed=syntheticTrial(1,"reorder").result;
  assert.deepEqual(reversed,{...original,reordered:true});
  assert.deepEqual(extractionVerdict(reversed),extractionVerdict(original));
  assert.deepEqual(gradeExtraction('{"17":"x",'+row.slice(1),1),{...original,extra:true});
});
test("7.26.0-dev.4 reject literal, escaped and nested duplicate members before either grading policy",()=>{
  for(const text of ['{"amount":0,'+row.slice(1),'{"\\u0061mount":0,'+row.slice(1),'{"extra":[{"x":1,"x":2}],'+row.slice(1)]) {
    const outcome=gradeExtraction(text,1);
    assert.equal(outcome.kind,"duplicate");
    assert.deepEqual(extractionVerdict(outcome),{strict:false,relaxed:false});
  }
  assert.equal(gradeExtraction('{"extra":[{"x":"}x"},{"x":2}],'+row.slice(1),1).kind,"fields");
});
test("7.26.0-dev.5 relaxed evaluation only ignores extra members and never changes a report",()=>{
  const data=fixture();
  const saved=JSON.stringify(data);
  assert.deepEqual(extractionReview(data).schema,{returned:4,objects:4,strict:3,relaxed:4,reordered:0});
  const bad=syntheticTrial(1,"extra").text.replace("USD","CNY");
  assert.equal(extractionVerdict(gradeExtraction(bad,1)).relaxed,false);
  assert.equal(JSON.stringify(data),saved);
});
test("7.27.0-dev.1 skip field comparison on the wrong top-level type, truncated input or missing reply",()=>{
  for(const bad of ["[]","null","0","true",'"ok"']) assert.equal(gradeExtraction(bad,1).kind,"object");
  assert.equal(gradeExtraction("",1).kind,"empty");
  assert.equal(gradeExtraction("x".repeat(12001),1).kind,"oversize");
  assert.equal(gradeExtraction("}",1).kind,"syntax");
  assert.equal(gradeExtraction(row,1,"length").kind,"truncated");
  assert.equal(gradeExtraction(row,1,"stop",true).kind,"truncated");
  assert.equal(gradeExtraction(row,1,"content_filter").kind,"filtered");
});
test("7.27.0-dev.2 an explicit null, literal null string, missing member and wrong type differ",()=>{
  assert.equal(checks(row)[3],"ok");
  assert.equal(checks(row.replace("null",'"null"'))[3],"value");
  assert.equal(checks(syntheticTrial(1,"missing").text)[3],"missing");
  assert.equal(checks(row.replace("null","false"))[3],"type");
  const v=syntheticTrial(2,"null").result;
  assert.equal(v.kind,"fields");assert.equal(v.checks[3],"null");
});
test("7.27.0-dev.3 amount comparisons retain lexical precision, reject cents, exponents and unknown units",()=>{
  for(const bad of ["12.400","12.400000000000000000000001","124e-1","1.24e1"])
    assert.equal(checks(row.replace("12.4",bad))[0],"precision");
  assert.equal(checks(row.replace("12.4","12.40"))[0],"ok");
  assert.equal(checks(row.replace("amount","\\u0061mount"))[0],"ok");
  assert.equal(checks(row.replace("12.4","1240"))[0],"value");
  assert.equal(checks(row.replace("12.4",'"12.40"'))[0],"type");
  assert.equal(checks(row.replace("USD","cents"))[1],"unit");
  assert.equal(checks(row.replace("USD","CNY"))[1],"value");
});
test("7.27.0-dev.4 an unseen category, wrong case and valid but incorrect status stay separate",()=>{
  assert.equal(checks(row.replace("PAID","Paid"))[2],"case");
  assert.equal(checks(row.replace("PAID","DUE"))[2],"value");
  assert.equal(checks(row.replace("PAID","VOID"))[2],"enum");
  assert.equal(checks(row.replace("USD","usd"))[1],"case");
  assert.deepEqual(checks(row.replace("USD","cny").replace("PAID","due")).slice(1,3),["value","value"]);
});
test("7.27.0-dev.5 an anonymous report preserves only numbered field outcomes and verified order",()=>{
  const text=JSON.stringify(fixture());
  assert.doesNotMatch(text,/currency|note|USD|CNY|PAID|12\.4|BLUE|MINT/);
  assert.deepEqual(parseExtraction(text),fixture());
  assert.throws(()=>parseExtraction(text.replace('"checks"','"checks":[],"checks"')));
  assert.throws(()=>parseExtraction(text+" ".repeat(extractionBytes)));
  assert.throws(()=>parseExtraction(text.replace('"task":1','"task":2')));
  assert.throws(()=>parseExtraction(text.replace('"ok"','"unit"')));
  assert.throws(()=>parseExtraction(text.replace('"ms":22','"ms":22,"host":"private"')));
  assert.throws(()=>parseExtraction(text.replace('"fields"','"fields","output":"secret"')));
  const data=fixture();data.rows.length=3;
  assert.throws(()=>parseExtraction(JSON.stringify(data)));
  data.stopped="budget";
  assert.equal(extractionReview(parseExtraction(JSON.stringify(data))).complete,1);
  data.rows[2].grade=null;
  assert.throws(()=>parseExtraction(JSON.stringify(data)));
  data.rows[2].echoed=false;
  assert.equal(extractionReview(parseExtraction(JSON.stringify(data))).complete,1);
});
