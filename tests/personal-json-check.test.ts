import test from "node:test";
import assert from "node:assert/strict";
import { displayLocalPath, personalJsonLimit, readLocalDocument } from "../features/benchmark/personal-json-document";
import {
  anonymousChecks, compareDocuments, defaultPolicy, previewChecks, reviewRows, type JsonPolicy,
} from "../features/benchmark/personal-json-check";

function parse(s:string) {
  const result=readLocalDocument(s);
  assert.ok(result.root,result.issue);
  return result.root;
}
function check(a:string,b:string,overrides:Partial<JsonPolicy>={}) {
  return previewChecks(compareDocuments(parse(a),parse(b)),{...defaultPolicy,...overrides},"complete");
}

test("7.35.1 · accepts pasted objects and top-level arrays, including empty containers",()=>{
  assert.equal(check("[]","[]").trial,"pass");
  assert.equal(check("{}","{}").trial,"pass");
  assert.equal(check("{}", "[]").trial,"fail");
  for (const input of ["null","true",'"{}"', "0"]) assert.equal(readLocalDocument(input).issue,"root");
});
test("7.35.2 · do not infer or repair a JSON payload from provider prose, code fences, or multiple values",()=>{
  assert.equal(readLocalDocument("  ").issue,"blank");
  assert.equal(readLocalDocument("```json\n{}\n```").issue,"fence");
  for(const source of ["{} {}","here {}","[1,]","{]"]) assert.equal(readLocalDocument(source).issue,"syntax");
});
test("7.35.3 · distinguish unfinished braces or quotes from a valid string containing brackets",()=>{
  for (const partial of ['{"k":"a','[1,2','{"k":'] ) assert.equal(readLocalDocument(partial).issue,"incomplete");
  assert.equal(parse(JSON.stringify([']"','}'])).kind,"array");
});
test("7.35.4 · parser caps source, depth and nodes without arbitrarily truncating the checked text",()=>{
  assert.equal(parse("{}".padEnd(personalJsonLimit)).kind,"object");
  assert.equal(readLocalDocument("{}".padEnd(personalJsonLimit+1)).issue,"limit");
  assert.equal(parse("[".repeat(24)+"1"+"]".repeat(24)).kind,"array");
  assert.equal(readLocalDocument("[".repeat(25)+"1"+"]".repeat(25)).issue,"limit");
  assert.equal(parse(JSON.stringify(Array(1023).fill(0))).children.size,1023);
  assert.equal(readLocalDocument(JSON.stringify(Array(1024).fill(0))).issue,"limit");
});
test("7.35.5 · unknown or clipped completion cannot pass or produce a downloadable result",()=>{
  for(const state of ["unknown","partial"] as const) {
    const result=previewChecks(check("[]","[]").rows,defaultPolicy,state);
    assert.deepEqual([result.base,result.trial],["pending","pending"]);
    assert.throws(()=>anonymousChecks(result));
  }
  assert.equal(previewChecks([],defaultPolicy,"complete").trial,"pending");
});

test("7.36.1 · nested duplicate names are compared after escape decoding, with a precise source span",()=>{
  const input=String.raw`{"rows":[{"x":1,"\u0078":2}]}`;
  const doc=readLocalDocument(input);
  assert.equal(doc.issue,"duplicate");
  assert.equal(input.slice(doc.span!.start,doc.span!.end),String.raw`"\u0078"`);
  assert.equal(parse('[{"x":1},{"x":1}]').children.size,2);
});
test("7.36.2 · keep empty keys, slash and tilde paths distinct, including prototype-like user keys",()=>{
  const row=check('{"__proto__":{"":[{"a~/b":4}]}}','{"__proto__":{"":[{"a~/b":5}]}}').rows[0];
  assert.equal(row.expected?.path,"/__proto__//0/a~0~1b");
  assert.equal(row.issue,"value");
  assert.equal(check('{"constructor":{}}','{}').rows[0].issue,"missing");
});
test("7.36.3 · missing group counts once and differs from explicit null or wrong type",()=>{
  const rows=check('{"a":{"x":2,"y":3},"b":null,"c":false,"d":null}','{"b":0,"c":"false"}').rows;
  assert.deepEqual(rows.map(r=>r.issue),["missing","null","type","missing"]);
  assert.equal(rows[0].observed,undefined);
});
test("7.36.4 · object extras cannot mask missing or additional array elements",()=>{
  const x=check('{"a":[1,2],"b":[]}','{"a":[1],"b":[4],"z":{"x":1}}',{extras:true,arrays:true});
  assert.deepEqual(x.rows.map(r=>r.issue),["match","short","long","extra"]);
  assert.equal(x.remaining,2);
});
test("7.36.5 · only decoded scalar equality passes, strings and booleans keep their types",()=>{
  const rows=check(String.raw`["\u0061",true,0,"01",null]`,'["a",1,false,"1",null]').rows;
  assert.deepEqual(rows.map(r=>r.issue),["match","type","type","value","match"]);
});

test("7.37.1 · compare long integer identifiers exactly beyond binary64 precision",()=>{
  assert.equal(check("[9007199254740993]","[9007199254740992]").trial,"fail");
  assert.equal(check("[9007199254740993]","[90071992547409930e-1]").trial,"pass");
});
test("7.37.2 · tiny monetary differences do not disappear through floating point conversion",()=>{
  const x=check("[0.10,-1.0000000000000000001]","[0.100000000000000001,-1]");
  assert.equal(x.remaining,2);
});
test("7.37.3 · normalize decimal exponents exactly without expanding very large magnitudes",()=>{
  const r=check("[10e999999,-0.00,1.23e+2,1e-800]","[1e1000000,0,123,0]");
  assert.deepEqual(r.rows.map(row=>row.issue),["notation","notation","notation","value"]);
});
test("7.37.4 · preserve raw key order even for integer-like keys, disabled by default",()=>{
  const x=check('{"10":"x","2":"y"}','{"2":"y","10":"x"}',{keys:true});
  assert.equal(x.base,"pass");
  assert.equal(x.trial,"fail");
  assert.equal(x.rows[0].issue,"keys");
});
test("7.37.5 · only exact permutations qualify, duplicate frequency and value type remain binding",()=>{
  const x=check('[{"x":1},{"x":1},{"x":3}]','[{"x":3},{"x":1},{"x":1}]',{arrays:true});
  assert.equal(x.base,"fail");
  assert.equal(x.trial,"pass");
  assert.equal(x.rows[1].observed?.path,"/1/x");
  for (const output of ['[1,2,2]','["2",1,1]','[2,1]'])
    assert.equal(check("[1,1,2]",output,{arrays:true}).trial,"fail");
});

test("7.38.1 · extra object fields may be allowed across nesting, but different values still fail",()=>{
  const x=check('{"k":{"a":1}}','{"k":{"a":2,"z":0},"extra":null}',{extras:true});
  assert.deepEqual([x.waived,x.remaining],[2,1]);
});
test("7.38.2 · allow only the selected missing field, not siblings, nulls or array slots",()=>{
  const x=check('{"a":1,"b":2,"c":null,"d":[1]}','{"c":0,"d":[]}',{optional:[1,3,4]});
  assert.deepEqual(x.rows.map(r=>r.trial),[true,false,false,false]);
});
test("7.38.3 · trim only surrounding whitespace of string values",()=>{
  const x=check('{"k":"a b","z":" C ","n":"A"}','{"k":"a  b","z":"C","n":"a"}',{trim:true});
  assert.deepEqual(x.rows.map(r=>r.trial),[false,true,false]);
  assert.equal(check('{" k":true}','{"k":true}',{trim:true}).trial,"fail");
});
test("7.38.4 · explicit amount notation rules survive array realignment",()=>{
  const x=check('[{"fee":2.50},{"fee":3.00}]','[{"fee":3.00},{"fee":2.5}]',{arrays:true,notation:true});
  assert.deepEqual([x.waived,x.added,x.remaining],[1,1,1]);
  assert.equal(x.rows[1].observed?.path,"/1/fee");
});
test("7.38.5 · reset policy without mutating original checks, distinguish waivers from new defects",()=>{
  const rows=check('{"k":2.0,"v":"A "}','{"k":2,"v":"A","extra":true}').rows;
  const before=structuredClone(rows);
  const trial=previewChecks(rows,{...defaultPolicy,extras:true,trim:true,notation:true},"complete");
  assert.deepEqual([trial.baseline,trial.waived,trial.added,trial.remaining],[2,2,1,1]);
  const reset=previewChecks(rows,defaultPolicy,"complete");
  assert.deepEqual([reset.remaining,reset.added,reset.waived],[2,0,0]);
  assert.deepEqual(rows,before);
});

test("7.39.1 · review filter preserves row numbers after rule changes",()=>{
  const x=check('[2,2.0,"A "]','[2,2,"a"]',{notation:true});
  assert.deepEqual(reviewRows("changed",x).map(r=>r.id),[2]);
  assert.deepEqual(reviewRows("blocking",x).map(r=>r.id),[2,3]);
  assert.equal(reviewRows("differences",x).length,2);
  assert.equal(reviewRows("all",x).length,3);
});
test("7.39.2 · source selection uses UTF-16 offsets including multibyte text before a difference",()=>{
  const a='{"🛒":[{"价": 5.000}]}', b='{"🛒":[{"价": 5.01}]}';
  const row=check(a,b).rows[0];
  assert.equal(a.slice(row.expected!.start,row.expected!.end),"5.000");
  assert.equal(b.slice(row.observed!.start,row.observed!.end),"5.01");
});
test("7.39.3 · isolate path controls, reject malformed Unicode and preserve paired characters",()=>{
  assert.equal(displayLocalPath("/a\u202E/\n"),String.raw`"/a\u202e/\n"`);
  assert.equal(readLocalDocument(String.raw`{"x":"\ud800"}`).issue,"unicode");
  assert.equal(readLocalDocument(String.raw`{"\udfff":1}`).issue,"unicode");
  assert.equal(parse('["🛒"]').kind,"array");
});
test("7.39.4 · export only fixed anonymous counts, no keys, values, positions or rules",()=>{
  const x=check('{"private-id":"secret"}','{"private-id":"SECRET","local":3}',{extras:true});
  const data=anonymousChecks(x);
  assert.deepEqual(data,{schema:"studio.json-example-counts.v1",checks:2,baselineFailures:2,trialFailures:1,waived:1,added:0});
  assert.doesNotMatch(JSON.stringify(data),/secret|local|private|rule|path/i);
});
test("7.39.5 · a new pair starts with a fresh strict set of rules, no shared state or special cases",()=>{
  const first=check('{"key":1}','{}',{optional:[1]});
  const next=check('{"different":1}','{}');
  assert.deepEqual([first.trial,next.trial],["pass","fail"]);
  assert.deepEqual(defaultPolicy.optional,[]);
});
