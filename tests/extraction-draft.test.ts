import {strict as assert} from "node:assert";
import test from "node:test";
import {APP_LOCALES} from "@/lib/i18n";
import {starterPack} from "@/features/benchmark/starter-packs";
import {readPersonalImport} from "@/features/benchmark/upgrade-import";
import {extractionPack, inspectExtraction, newTask, tryExtraction, type TaskDraft} from "@/features/benchmark/extraction-draft";

function example(): TaskDraft {
  return {...newTask(),prompt:"First line\nSecond line",source:"memo",critical:true,fields:[
    {key:"sku",type:"string",value:"0012"},
    {key:"count",type:"number",value:"-9"},
    {key:"cancelled",type:"boolean",value:"false"},
  ]};
}

test("9.40–41 · extraction authoring rejects an incomplete or ambiguous brief before adding it",()=>{
  const row=example();
  function issue(task:TaskDraft){
    const result=inspectExtraction(task,"en");
    assert.equal(result.ok,false);
    return result.issue;
  }
  assert.equal(issue(newTask()),"prompt");
  assert.equal(issue({...row,source:"\t"}),"source");
  assert.equal(issue({...row,prompt:"\0"}),"privacy");
  assert.equal(issue({...row,fields:[]}),"size");
  assert.equal(issue({...row,fields:Array(9).fill(row.fields[0])}),"size");
  assert.equal(issue({...row,fields:[{...row.fields[0],key:"\t"}]}),"key");
  assert.equal(issue({...row,fields:[{...row.fields[0],key:"é"},{...row.fields[0],key:" e\u0301 "}]}),"duplicate");
  for(const value of ["01","000","1e3","1.0","2.1","9007199254740992","-01"]){
    assert.equal(issue({...row,fields:[{key:"units",type:"number",value}]}),"integer");
  }
  assert.equal(issue({...row,fields:[{key:"closed",type:"boolean",value:"0"}]}),"value");
  assert.equal(inspectExtraction({...row,fields:[{key:"units",type:"number",value:"0"}]},"en").ok,true);
  const fields=Array.from({length:8},(_,i)=>({...row.fields[0],key:"value"+i}));
  assert.equal(inspectExtraction({...row,fields},"en").ok,true);
});

test("9.42 · five localized prompts keep values out of generated instructions and use the actual evaluator",()=>{
  const prompts=new Set<string>();
  const strict=example();
  for(const locale of APP_LOCALES){
    const checked=inspectExtraction(strict,locale);
    assert.equal(checked.ok,true);
    assert.ok(checked.prompt.startsWith("First line\nSecond line\n\n"));
    assert.doesNotMatch(checked.prompt,/0012|-9|false|memo/);
    assert.deepEqual(JSON.parse(checked.answer),{sku:"0012",count:-9,cancelled:false});
    prompts.add(checked.prompt);
    assert.equal(tryExtraction(checked.answer,checked.rule).reason,"pass");
    assert.equal(tryExtraction('{"sku":"0012","sku":"0012"}',checked.rule).reason,"parse");
    assert.equal(tryExtraction("```json\n{}\n```",checked.rule).reason,"parse");
    assert.deepEqual(tryExtraction(checked.answer.replace('"0012"',"12"),checked.rule),{reason:"type",key:"sku"});
    assert.deepEqual(tryExtraction(checked.answer.replace("false",'"false"'),checked.rule),{reason:"type",key:"cancelled"});
    assert.deepEqual(tryExtraction(checked.answer.replace("-9","8"),checked.rule),{reason:"value",key:"count"});
    const more=checked.answer.slice(0,-1)+',"comment":"ok"}';
    assert.equal(tryExtraction(more,checked.rule).reason,"keys");
    const loose=inspectExtraction({...strict,exact:false},locale);
    assert.equal(loose.ok,true);
    assert.notEqual(loose.prompt,checked.prompt);
    assert.equal(tryExtraction(more,loose.rule).reason,"pass");
  }
  assert.equal(prompts.size,5);
});

test("9.43 · bound the worksheet, keep shared sources and refuse duplicate prompts or relabeled starter material",()=>{
  const rows=Array.from({length:12},(_,n)=>({...example(),prompt:"Order "+n,source:n%2?"memo":"dispatch"}));
  const pack=extractionPack("Order entry",rows,"en");
  assert.equal(pack.cases.length,12);
  assert.equal(new Set(pack.cases.map(r=>r.sourceGroupId)).size,2);
  assert.equal(new Set(pack.cases.map(r=>r.caseId)).size,12);
  assert.ok(pack.cases.every((r,i)=>r.prompt.startsWith("Order "+i+"\n")));
  assert.throws(()=>extractionPack(" ",rows,"en"));
  assert.throws(()=>extractionPack("Order entry",[],"en"));
  assert.throws(()=>extractionPack("Order entry",[...rows,{...example(),prompt:"more"}],"en"));
  assert.throws(()=>extractionPack("Order entry",[rows[0],{...rows[0],source:"other"}],"en"));
  for(const lang of APP_LOCALES){
    const prompt=starterPack(lang,"orders").cases[0].prompt;
    assert.throws(()=>extractionPack("My tasks",[{...example(),prompt}],lang));
  }
});

test("9.44 · only the public pack structure survives handoff and it stays local and exposed",()=>{
  const row={...example(),practice:"excluded-answer"};
  const pack=extractionPack("Invoices",[row],"en");
  assert.doesNotMatch(JSON.stringify(pack),/excluded-answer/);
  const restored=readPersonalImport(JSON.stringify(pack),"json","en");
  assert.deepEqual(restored,pack);
  const first=restored.cases[0];
  assert.equal(first.critical,true);
  assert.equal(first.localOnly,true);
  assert.equal(first.scenario,"Invoices");
  assert.deepEqual(first.previousRun,{holdout:false});
  assert.equal(tryExtraction('{"sku":"0012","count":-9,"cancelled":false}',first.jsonRule!).reason,"pass");
});

test("a reformatted starter question cannot become a private case through the extraction editor",()=>{
  for(const locale of APP_LOCALES)for(const kind of ["meetings","orders"] as const){
    for(const row of starterPack(locale,kind).cases){
      const question=row.prompt.split("\n")[kind==="orders"?0:1];
      for(const text of [question, "Task: "+row.prompt, question+"\u200B\nReturn a record."]){
        const result=inspectExtraction({...example(),prompt:text},locale);
        assert.ok(!result.ok&&result.issue==="example");
      }
    }
  }
});

test("invisible or collapsed spacing cannot inflate the draft but is kept in actual requests",()=>{
  const original={...example(),prompt:"Invoice 003"};
  for(const prompt of ["Invoice\u200B 003","Invoice \t\n003"]){
    const next={...original,prompt,source:"other"};
    assert.throws(()=>extractionPack("work",[original,next],"en"));
    const composed=inspectExtraction(next,"en");
    assert.ok(composed.ok&&composed.prompt.startsWith(prompt+"\n"));
  }
  assert.equal(inspectExtraction({...original,prompt:"\u200B"},"en").ok,false);
});
