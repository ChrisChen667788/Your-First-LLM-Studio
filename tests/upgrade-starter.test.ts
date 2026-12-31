import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { starterPack, starterSelection } from "@/features/benchmark/starter-packs";
import { sampleText } from "@/features/benchmark/starter-template";
import { withinExampleDeadline, starterReadiness } from "@/features/benchmark/starter-readiness";
import { isPrivateReturnTask } from "@/features/benchmark/return-material";
import { readPersonalImport } from "@/features/benchmark/upgrade-import";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { readLocalTaskFile, TaskInputError, localFormat } from "@/features/benchmark/task-input";
import { blankFields, inspectDraft, summarizeDraft, filterDraft, selectDraft } from "@/features/benchmark/task-review";

test("S16 every language has a real four-task handoff, selection, repeat, source and budget",()=>{
  for (const locale of APP_LOCALES) {
    for (const kind of ["meetings","orders"] as const) {
      const pack = starterPack(locale,kind);
      assert.equal(pack.cases.length,kind==="meetings"?4:5);
      const example=pack.cases[0];
      const prompt=example.prompt.slice(0,2)+"\u200b"+example.prompt.slice(2);
      assert.equal(isPrivateReturnTask({...example,sourceGroupId:"copied-into-my-project",prompt}),false);
      for (const index of [null,0,3]) for(const rounds of [1,3] as const) {
        const s = starterSelection(pack,index,rounds);
        const imported = readPersonalImport(JSON.stringify(s.pack),"json",locale);
        const plan = rebuildUpgradePlan({input:{
          pack:{...imported,scope:{projectId:"example",lineageId:"starter"}},
          baselineId:"a",candidateId:"b",mode:"stratified",subset:"all",rounds:s.rounds,seed:s.seed,
          budget:{kind:"calls",calls:s.calls},holdoutPercent:100,
        }});
        assert.equal(plan.totalCalls,(index===null?pack.cases.length:1)*rounds*2);
        assert.ok(plan.selected.every(q=>q.partition==="development"&&!isPrivateReturnTask(q)));
        if(index!==null) assert.equal(plan.selected[0].caseId,pack.cases[index].caseId);
      }
      assert.throws(()=>starterSelection(pack,-1,1));
    }
  }
});
test("S17 independent order cases check arithmetic, IDs, shipment, missing tracking and array order",()=>{
  for (const locale of APP_LOCALES) {
    const expected=[18,"0042",false,null,["Q3","P2"]];
    const wrong=[25,42,true,"X31",["P2","Q3"]];
    starterPack(locale,"orders").cases.forEach((row,i)=>{
      const rule=row.jsonRule!, key=rule.fields[0].key;
      assert.equal(evaluatePersonalJson(JSON.stringify({[key]:expected[i]}),rule,"trial").passed,true);
      assert.equal(evaluatePersonalJson(JSON.stringify({[key]:wrong[i]}),rule,"trial").passed,false);
    });
  }
});
test("S18 strict scoring rejects prose, extra fields, wrong types, values and duplicate keys",()=>{
  const rule=starterPack("en","meetings").cases[0].jsonRule!;
  for(const sample of ["Thursday",'{"day":"Thursday","more":1}','{"day":3}','{"day":"Tuesday"}','{"day":"Tuesday","day":"Thursday"}'])
    assert.equal(evaluatePersonalJson(sample,rule,"trial").passed,false);
  assert.equal(evaluatePersonalJson('{"day":"Thursday"}',rule,"trial").passed,true);
});
test("S19 device details drop paths, reject malformed or duplicated checks and replay inclusive timing limits",()=>{
  const host={platform:"darwin",architecture:"arm64",memoryBytes:1234,nodeVersion:"22.14.0"};
  const checks=[{id:"node-runtime",status:"pass"}];
  const clean=starterReadiness({host,checks,paths:{applicationDataDir:"private-path"},preview:{version:42}});
  assert.deepEqual(clean,{host,checks,gateway:"unchecked",storageConflict:false});
  assert.equal(starterReadiness({host,checks:checks.concat(checks)}),null);
  assert.equal(starterReadiness({host:{...host,memoryBytes:NaN},checks}),null);
  assert.deepEqual(withinExampleDeadline("１１３０",[1130,1279]),[true,false]);
  for(const bad of ["0","-1","1e2","1.5",""]) assert.equal(withinExampleDeadline(bad,[0]),null);
});
test("S20 CSV column mapping, localized flags, CRLF, quoted delimiters, escaped quotes and multiline text",()=>{
  const pack=readPersonalImport('\uFEFF场景;必过;题目;来源组\r\nX;はい;"hello;""world""\r\nnext";g\r\nY;아니요;b;h',"csv");
  assert.deepEqual(pack.cases.map(row=>[row.scenario,row.critical,row.prompt,row.sourceGroupId]),[["X",true,'hello;"world"\nnext',"g"],["Y",false,"b","h"]]);
  for (const invalid of ['prompt,prompt\na,b','prompt,foo\na,b','prompt,critical\na','prompt\n"x','prompt\n"a"b','a,b','prompt\n""']) assert.throws(()=>readPersonalImport(invalid,"csv"),TaskInputError);
});
test("S21 local files decode UTF-8 strictly and JSONL preserves per-task metadata",async()=>{
  for(const [file,mode] of [["x.CSV","csv"],["x.ndjson","jsonl"],["x.TSV","lines"],["x.txt","lines"],["x.json","json"]])
    assert.equal(localFormat(file),mode);
  await assert.rejects(readLocalTaskFile(new File([new Uint8Array([0xff])],"x.csv"),"en"),/UTF-8/);
  await assert.rejects(readLocalTaskFile(new File(["x".repeat(2**20+1)],"x"),"en"),/MiB/);
  const file=new File(['\n{"prompt":"x"}\n{"prompt":"y","sourceGroupId":"g","critical":true}'],"x.JSONL");
  const input=await readLocalTaskFile(file,"en");
  const rows=readPersonalImport(input.text,input.mode).cases;
  assert.equal(rows[0].caseId,"local-2");
  assert.equal(rows[1].critical,true);
  for (const broken of ['{"prompt":"x","caseID":"y"}','{"prompt":"x","prompt":"y"}','[{"prompt":"x"}]','{"prompt":"x"}\ninvalid']) assert.throws(()=>readPersonalImport(broken,"jsonl"));
});
test("S22 reject sensitive data, ambiguous tasks, colliding keys and invalid encoding without exposing material",()=>{
  for (const text of ["a＠example.invalid","密碼：NEVER-ECHO","パスワード=NEVER-ECHO","Acce\u200bss_Token: NEVER-ECHO","비밀번호=NEVER-ECHO","unreadable\0","x\uFFFD"]) {
    assert.throws(()=>readPersonalImport("ok\n"+text,"lines","ko"),(e:unknown)=>e instanceof TaskInputError && e.line===2&&!e.message.includes("NEVER-ECHO"));
  }
  assert.throws(()=>readPersonalImport('{"prompt":"a","\\u0070rompt":"b"}',"jsonl"),TaskInputError);
  assert.throws(()=>readPersonalImport('{"prompt":"\\u0061@example.invalid"}',"jsonl"),/凭据/);
  assert.throws(()=>readPersonalImport('{"cases":[],"personalCases":[]}',"json"),TaskInputError);
  assert.throws(()=>readPersonalImport('["x"]'.repeat(500),"json"));
  assert.throws(()=>readPersonalImport("[".repeat(51)+"]".repeat(51),"json"),/48/);
});
test("S23 preview counts assigned sources once and filters with full-width search",()=>{
  const rows=readPersonalImport("A\tread\tg\tyes\nB\tread\tg\nC","lines").cases;
  const summary=summarizeDraft(rows);
  assert.equal(summary.groups.size,1);
  assert.equal(summary.unassigned,1);
  assert.equal(filterDraft(rows,"shared","").length,2);
  assert.equal(filterDraft(rows,"critical","Ａ").length,1);
  assert.equal(filterDraft(rows,"unassigned","C").length,1);
  assert.equal(filterDraft(rows,"manual","").length,3);
  assert.equal(filterDraft(starterPack("en","orders").cases,"seen","").length,5);
});
test("S24 selecting tasks preserves stable IDs, metadata and original data without orphaned translations",()=>{
  const pack=starterPack("en","orders");
  const translated={...pack.cases[0],caseId:"translation",prompt:"译文",language:{...pack.cases[0].language!,translationOf:pack.cases[0].caseId}};
  const withBoth={...pack,cases:[...pack.cases,translated]};
  const subset=selectDraft(withBoth,new Set([pack.cases[1].caseId]),"en");
  assert.equal(subset.cases.length,5);
  assert.equal(withBoth.cases.length,6);
  assert.equal(subset.cases.at(-1)?.language?.translationOf,pack.cases[0].caseId);
  assert.throws(()=>selectDraft(withBoth,new Set([pack.cases[0].caseId]),"en"));
  assert.throws(()=>selectDraft(pack,new Set(pack.cases.map(row=>row.caseId)),"en"));
});
test("S25 templates round trip through normalized JSON without counting as personal reuse",()=>{
  for (const locale of APP_LOCALES) for (const mode of ["single","lines","csv","jsonl","json"] as const) {
    const fields = {...blankFields,source:"material",scenario:"demo",critical:true};
    const pack=inspectDraft(sampleText(mode,locale),mode,fields,locale);
    assert.ok(pack.cases.every(row=>row.previousRun&&!isPrivateReturnTask(row)));
    assert.deepEqual(readPersonalImport(JSON.stringify(pack),"json",locale),pack);
    if (mode==="single") assert.deepEqual([pack.cases[0].scenario,pack.cases[0].sourceGroupId,pack.cases[0].critical],["demo","material",true]);
    assert.throws(()=>inspectDraft("text","single",{...fields,scenario:"person@example.invalid"},locale),TaskInputError);
  }
});

test("1.21.0-dev.4 · full JSONL task keeps identity, source, typed rule, privacy and required status", () => {
  const record = {
    caseId: "ticket-02", sourceGroupId: "tickets", source: "Receipt", scenario: "Subtotal",
    prompt: "Find the price.", critical: true, localOnly: true,
    jsonRule: { version: 1, exactKeys: true, fields: [{ key: "price", type: "number", equals: 18 }] },
  };
  const draft = inspectDraft(JSON.stringify(record), "jsonl", blankFields, "en");
  const [saved] = selectDraft(draft, new Set(), "en").cases;
  assert.deepEqual(saved, { ...record, stratum: "常规" });
  assert.ok(evaluatePersonalJson('{"price":18}', saved.jsonRule!, "fixture").passed);
  assert.equal(evaluatePersonalJson('{"price":"18"}', saved.jsonRule!, "fixture").passed, false);
});
