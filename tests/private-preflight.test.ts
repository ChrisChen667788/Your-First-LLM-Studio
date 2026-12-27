import test from "node:test";
import assert from "node:assert/strict";
import { readPersonalImport } from "../features/benchmark/upgrade-import";
import { selectDraft } from "../features/benchmark/task-review";
import { restrictedTask } from "../features/benchmark/private-scope";
import type { PersonalJsonRule } from "../lib/agent/types";
import {
  preflightRows, clipExercise, probePrivateRule, canRewrite, rewritePrivate,
  contractHint, pinPrivate, type Hint, privateRuleDrill, startCalibration, type ProbeKind,
} from "../features/benchmark/private-preflight";

type Case = {prompt:string;[k:string]:unknown};
const draft=(...rows:Case[])=>readPersonalImport(rows.map(row=>JSON.stringify(row)).join("\n"),"jsonl","en");
const match=(prompt:string,kind:Hint,jsonRule?:PersonalJsonRule)=>
  preflightRows(draft({prompt,jsonRule}))[0].marks.find(m=>m.kind===kind);
const rule:PersonalJsonRule={version:1,exactKeys:true,fields:[
  {key:"city",type:"string",equals:"HIDDEN_REFERENCE"},
  {key:"code",type:"number",amount:{expected:50843,tolerance:4.2}},
]};
const citation:PersonalJsonRule={version:1,exactKeys:true,fields:[
  {key:"answer",type:"string",equals:"Green"},
  {key:"quote",type:"string",equals:"[1] Green arrived."},
]};

test("6.40.0-dev.1 repeated references from raw files have no dependency metadata",()=>{
  for(const p of ["按上面的方法再做一遍","Make it shorter","上記の続きを作成","이전 답변을 다시","依照剛才的標準"])
    assert(match(p,"context"));
  assert(!match("Rewrite this notice: new hours start tomorrow.","context"));
});
test("6.40.0-dev.2 jump to the original assistant line without including text in findings",()=>{
  const prompt="User: 🍵\nAssistant: Synthetic private answer\nUser: summarize.";
  const mark=match(prompt,"priorAnswer")!;
  assert.equal(prompt.slice(mark.start,mark.start+mark.length),"Assistant: Synthetic private answer");
  assert.doesNotMatch(JSON.stringify(mark),/private|Synthetic/);
});
test("6.40.0-dev.3 system and developer markers require an explicit line role",()=>{
  assert(match("开发笔记\n系统：请只回答价格","system"));
  assert(match("developer: answer 99","system"));
  assert(!match("The system: always on.","system"));
});
test("6.40.0-dev.4 multi-line tool blocks stop at the next role",()=>{
  const block="Tool: details\n"+"z".repeat(1040)+"\n";
  const text="User: lookup\n"+block+"User: use facts";
  const m=match(text,"tool")!;
  assert.equal(text.slice(m.start,m.start+m.length),block);
  assert(!match("Tool: 42\nUser: "+"x".repeat(3000),"tool"));
});
test("6.40.0-dev.5 old template fragments are detectable without exposing the source",()=>{
  for (const s of ["<|im_start|>","<|eot_id|>","[/INST]","<|assistant|>"])
    assert.equal(match("sample "+s,"template")?.start,7);
  assert(!match("JSON details","template"));
});

test("6.41.0-dev.1 an attachment reference is not proof of an attached document",()=>{
  assert(match("请检查附件。","missingDocument"));
  assert(!match("See attachment\n[1] Provided excerpt","missingDocument"));
});
test("6.41.0-dev.2 duplicate numbers and repeated normalized text are independent of numbering gaps",()=>{
  assert(match("[1] A\n[1] B","duplicate"));
  assert(match("[1] A\n[2] Ａ","duplicate"));
  assert(!match("[1] A\n[2] B","duplicate"));
});
test("6.41.0-dev.3 locate a jump or a missing initial paragraph",()=>{
  assert.equal(match("[1] A\n[3] B","sequence")?.start,6);
  assert(match("[2] B","sequence"));
  assert(!match("[1] A\n\n[2] B\nQuestion","sequence"));
});
test("6.41.0-dev.4 compare numbered quotes literally, including the answer inside the source",()=>{
  assert(match("[1] Brown arrived.","staleQuote",citation));
  assert(!match("[1] Green arrived.","staleQuote",citation));
  const wrong=structuredClone(citation);
  wrong.fields[0].equals="1";
  assert(match("[1] Green arrived.","unsupported",wrong));
  const a=draft({prompt:"[1] Green arrived.",jsonRule:citation});
  assert.throws(()=>rewritePrivate(a,0,"[1] Changed.\nWhat color?","en"),/citation/);
});
test("6.41.0-dev.5 connect shared numbered excerpts across source groups with stable positions",()=>{
  const pack=draft(
    {prompt:"[1] ABC sample with details.\nQuestion A",sourceGroupId:"a"},
    {prompt:"[1] unrelated\n[2] ＡＢＣ  sample with details.\nQuestion B",sourceGroupId:"b"},
    {prompt:"[1] ABC sample with details.\nQuestion C",sourceGroupId:"a"},
  );
  const peers=preflightRows(pack).map(r=>r.marks.find(m=>m.kind==="shared")?.peer);
  assert.deepEqual(peers,[1,0,1]);
  assert(!preflightRows({...pack,cases:[pack.cases[0],pack.cases[2]]}).some(r=>r.marks.length));
});

test("6.42.0-dev.1 explicit omission markers do not treat casual ellipses as truncation",()=>{
  assert(match("Start... <Truncated in logs> ...end","gap"));
  assert(match("[已截断]","gap"));
  assert(!match("Maybe... later","gap"));
});
test("6.42.0-dev.2 a fence closes only with its matching delimiter",()=>{
  assert(match("~~~json\n{}\n\x60\x60\x60","fence"));
  assert(!match("\x60\x60\x60ts\nlet x=1;\n\x60\x60\x60","fence"));
  assert(!match("~~~~\n~~~\n~~~~","fence"));
});
test("6.42.0-dev.3 two character limits are compared by code point, not UTF-16 length",()=>{
  const result=clipExercise("a\r\n🍵🪴\r\nz","2","3","4","head");
  assert.deepEqual(result,{first:{dropped:3,kept:1,whole:false},second:{dropped:2,kept:2,whole:true},required:4,total:2});
  assert.equal(preflightRows(draft({prompt:"🍵🪴"}))[0].count,2);
});
test("6.42.0-dev.4 keeping the end can lose an early premise",()=>{
  const a=clipExercise("Must\nterms","1","5","99","tail")!;
  assert.equal(a.first.kept,0);
  assert.equal(a.second.whole,true);
  assert.equal(a.required,10);
  assert.equal(clipExercise("Must\nterms","1","5","99","head")!.first.whole,true);
});
test("6.42.0-dev.5 no inference on invalid limits or an empty or nonexistent anchor line",()=>{
  for (const n of ["0","1e4","-1","0.5","1048577","0001"]) assert.equal(clipExercise("demo","1","1",n,"head"),null);
  assert.equal(clipExercise("x\n  \nabc","2","2","2","tail"),null);
  assert.equal(clipExercise("x","3","2","2","head"),null);
});

test("6.43.0-dev.1 detect gaps between JSON instructions, key names and selected scorer",()=>{
  assert(match("请返回 JSON。","noRule"));
  assert(match("Extract fields","noFormat",rule));
  assert(match("Return JSON with city","noKeys",rule));
  assert(!match("Return JSON with city and code","noKeys",rule));
});
test("6.43.0-dev.2 type checks alone cannot establish factual correctness",()=>{
  assert(match("Return JSON","shapeOnly",{version:1,fields:[{key:"summary",type:"string"}]}));
  assert(!match("Return JSON","shapeOnly",rule));
});
test("6.43.0-dev.3 use the actual JSON grader to test reasoning, extra keys and fences",()=>{
  const result=probePrivateRule(rule);
  assert.deepEqual(result,{valid:true,extra:false,thinking:false,clipped:null,fenced:false});
  assert.equal(probePrivateRule({...rule,exactKeys:false})?.extra,true);
  assert.doesNotMatch(JSON.stringify(result),/HIDDEN|city|50843/);
});
test("6.43.0-dev.4 parseable clipped answers stay unscored, including custom thought keys",()=>{
  const checks=probePrivateRule({version:1,exactKeys:true,fields:[{key:"thought",type:"string",equals:"valid"}]});
  assert.equal(checks?.clipped,null);
  assert.equal(checks?.valid,true);
  assert.equal(checks?.thinking,false);
  assert.equal(probePrivateRule({version:1,fields:[]}),null);
  assert.equal(probePrivateRule({version:1,fields:[{key:"name",type:"string",equals:"x".repeat(12001)}]}),null);
});
test("6.43.0-dev.5 append field names and types in five languages without supplying private answers",()=>{
  for (const locale of ["zh-CN","en","zh-TW","ja","ko"] as const) {
    const suffix=contractHint(rule,locale)!;
    assert.match(suffix,/"city":"string","code":"number"/);
    assert.doesNotMatch(suffix,/HIDDEN|50843|4\.2/);
  }
  assert.equal(contractHint({version:1,fields:[{key:"mixed\ntext",type:"string"}]},"en"),null);
});

test("6.44.0-dev.1 avoid surfacing local paths, signed URLs and hidden direction controls in the overview",()=>{
  for (const text of ["Read /Users/user/demo.pdf","See C:\\Users\\sample\\doc","Visit https://example.invalid/a?ref=abc"])
    assert(match(text,"location"));
  assert(match("Hidden\u202Esource","invisible"));
  const pack=draft({caseId:"client",prompt:"Visit /Users/user/demo.pdf",sourceGroupId:"sensitive"});
  assert.doesNotMatch(JSON.stringify(preflightRows(pack)),/client|user|demo|sensitive/);
});
test("6.44.0-dev.2 revised prompts are local, previously seen and independently reversible",()=>{
  const original=draft({prompt:"Prior task",sourceGroupId:"day",critical:true,jsonRule:rule});
  const before=structuredClone(original);
  const next=rewritePrivate(original,0,"New task","en");
  assert.deepEqual(original,before);
  assert.deepEqual(next.cases[0],{...before.cases[0],prompt:"New task",localOnly:true,previousRun:{holdout:false}});
  assert.equal(rewritePrivate(next,0,"Revised again","en").cases[0].prompt,"Revised again");
});
test("6.44.0-dev.3 revalidate the entire worksheet before changing any record",()=>{
  const d=draft({prompt:"original"},{prompt:"duplicate"});
  for (const text of ["","  ","original","duplicate","contact sample@example.test","bad\\0\0","\uD800"])
    assert.throws(()=>rewritePrivate(d,0,text,"en"));
  assert.equal(d.cases[0].prompt,"original");
});
test("6.44.0-dev.4 preserve identity, links, original chat limits and existing restrictions",()=>{
  const pack=draft({prompt:"Original",caseId:"chat-1-1"});
  assert.throws(()=>rewritePrivate(pack,0,"x".repeat(8193),"en"));
  assert(restrictedTask(pack.cases[0]));
  assert.equal(canRewrite({...pack,sourcePackId:"protected"},0),false);
  for(const fields of [{previousRun:{holdout:true}},{previousRun:{holdout:false,regressionId:"linked"}},{contextProbe:"verbatim-v1"}])
    assert.equal(canRewrite(draft({prompt:"protected",...fields}),0),false);
  const language={input:"en",answer:"en",weight:1,format:"plain",rubric:"rewrite"};
  const linked=draft({caseId:"src",sourceGroupId:"g",prompt:"source",language},
    {caseId:"tr",sourceGroupId:"g",prompt:"翻译",language:{...language,translationOf:"src"}});
  assert(!canRewrite(linked,0) && !canRewrite(linked,1));
  assert.throws(()=>selectDraft(linked,new Set(["src"]),"en"));
});
test("6.44.0-dev.5 pin a single task, omit a flagged task and round-trip only the reviewed subset",()=>{
  const pack=draft({prompt:"review this"},{prompt:"old transcript"});
  const pinned=pinPrivate(pack,0,"en");
  assert.equal(restrictedTask(pack.cases[0]),false);
  assert.equal(restrictedTask(pinned.cases[0]),true);
  assert.equal(restrictedTask(pinned.cases[1]),false);
  const selected=selectDraft(pinned,new Set(["local-2"]),"en");
  assert.deepEqual(readPersonalImport(JSON.stringify(selected),"json","en"),selected);
  assert.doesNotMatch(JSON.stringify(selected),/old transcript/);
  assert.throws(()=>selectDraft(pinned,new Set(["local-1","local-2"]),"en"));
});

function calibrated(r:PersonalJsonRule,kind:ProbeKind,index=0) {
  const state={...startCalibration(r),index};
  return privateRuleDrill(r,state)!.rows.find(row=>row.kind===kind)!;
}
const mixed:PersonalJsonRule={version:1,fields:[
  {key:"hidden",type:"array"},{key:"count",type:"number",equals:123456},{key:"value",type:"null"},
  {key:"flag",type:"boolean"},{key:"site",type:"object"},{key:"label",type:"string"},
]};

test("7.12.0-dev.1 a corrected object with whitespace and reversed member order still passes",()=>{
  for (const r of [rule,mixed,citation]) assert.equal(calibrated(r,"reordered").actual,true);
  assert.equal(privateRuleDrill(rule,{...startCalibration(rule),index:9}),null);
});
test("7.12.0-dev.2 reject repeated members even if the valid member would win in JSON.parse",()=>{
  const r:PersonalJsonRule={version:1,fields:[{key:"__proto__",type:"string"},{key:'"\\',type:"number"}]};
  for (const index of [0,1]) assert.equal(calibrated(r,"duplicate",index).actual,false);
  assert.equal(calibrated(r,"extra").actual,true);
});
test("7.12.0-dev.3 a missing member and a wrong type must fail for each field including null",()=>{
  mixed.fields.forEach((_,i)=>{
    assert.equal(calibrated(mixed,"wrongType",i).actual,false);
    assert.equal(calibrated(mixed,"missing",i).actual,false);
  });
});
test("7.12.0-dev.4 isolate changed values one field at a time without manufacturing another null",()=>{
  assert.equal(calibrated(mixed,"changed",0).actual,true);
  assert.equal(calibrated(mixed,"changed",1).actual,false);
  assert.equal(calibrated(mixed,"changed",2).skipped,true);
  for (const i of [3,4,5]) assert.equal(calibrated(mixed,"changed",i).actual,true);
  assert.equal(privateRuleDrill(mixed,{...startCalibration(mixed),index:2})!.tested,8);
});
test("7.12.0-dev.5 reject a dangling comma separately from a code fence or unscored length stop",()=>{
  assert.equal(calibrated(rule,"malformed").actual,false);
  assert.equal(calibrated(rule,"fenced").actual,false);
  assert.equal(calibrated(rule,"clipped").actual,null);
  const r:PersonalJsonRule={version:1,fields:[{key:"a",type:"string",equals:"x".repeat(11992)}]};
  assert.equal(calibrated(r,"malformed").skipped,true);
  assert.equal(calibrated(r,"malformed").mismatch,false);
});
test("7.13.0-dev.1 count unexpected passes separately from rejected or unscored responses",()=>{
  const out=privateRuleDrill(mixed,startCalibration(mixed))!;
  assert.deepEqual(out.rows.filter(r=>r.unexpectedPass).map(r=>r.kind),["extra","changed"]);
  assert.equal(out.unexpected,2);
  assert.equal(out.mismatches,2);
});
test("7.13.0-dev.2 a personal expectation can require pass, fail or unscored without altering the grader",()=>{
  const s=startCalibration(mixed);
  s.expectations[0].changed=true;
  s.expectations[0].wrongType=null;
  s.expectations[0].clipped=false;
  const out=privateRuleDrill(mixed,s)!;
  assert.equal(out.unexpected,1);
  assert.equal(out.mismatches,3);
  assert.equal(s.expectations[1].changed,false);
});
test("7.13.0-dev.3 identify type, exact value or amount without exposing field names or references",()=>{
  const s=startCalibration(rule);
  const first=privateRuleDrill(rule,s)!;
  const second=privateRuleDrill(rule,{...s,index:1})!;
  assert.equal(first.valueCheck,"value");
  assert.equal(second.valueCheck,"amount");
  assert.equal(privateRuleDrill(mixed,startCalibration(mixed))!.valueCheck,"type");
  assert.doesNotMatch(JSON.stringify([s,first,second]),/HIDDEN_REFERENCE|city|50843|4\.2/);
});
test("7.13.0-dev.4 trial exact keys and zero tolerance use identical samples while leaving source intact",()=>{
  const before=structuredClone(rule);
  const report=privateRuleDrill(rule,{...startCalibration(rule),index:1,zero:true})!;
  assert.equal(report.mismatches,1);
  assert.equal(report.after,0);
  assert.deepEqual(rule,before);
  const strict=privateRuleDrill(mixed,{...startCalibration(mixed),exact:true})!;
  assert.equal(strict.mismatches,2);
  assert.equal(strict.after,1);
  assert.equal(mixed.exactKeys,undefined);
});
test("7.13.0-dev.5 new sessions cannot inherit changed expectations or comparison settings",()=>{
  const s=startCalibration(rule);
  s.index=1;
  s.zero=true;
  s.exact=false;
  s.expectations[1].changed=true;
  const fresh=startCalibration(rule);
  assert.equal(fresh.index,0);
  assert.equal(fresh.zero,false);
  assert.equal(fresh.exact,true);
  assert.equal(fresh.expectations[1].changed,false);
});
