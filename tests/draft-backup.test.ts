import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { extractionPack, newTask, type TaskDraft } from "@/features/benchmark/extraction-draft";
import { hasContent, loadDraftBackup, previewDraft, readDraftBackup, serializeDraft, type DraftState } from "@/features/benchmark/draft-backup";

function task(n=1):TaskDraft {
  return {
    ...newTask(),prompt:"Read the order.\nTicket "+n,source:"receipt",critical:true,
    fields:[{key:"ticket",type:"string",value:"001"},{key:"paid",type:"boolean",value:"false"}],
  };
}
const empty:DraftState={scenario:"",tasks:[],draft:null,at:null};
const local:DraftState={...empty,scenario:"Café",tasks:[task()]};
const read=(text:string)=>readDraftBackup(text,"en").state;
const save=(state:DraftState)=>serializeDraft(state,"en");
const canonical=save(local);

test("9.60 · round-trip just a name, an unfinished task, or both versions of an edit without private scratch state",()=>{
  assert.equal(hasContent(empty),false);
  assert.throws(()=>save(empty));
  const partial={...newTask(),prompt:"✈️",fields:[{key:"total",type:"number" as const,value:"0."}]};
  for (const state of [{...empty,scenario:"Name"},{...empty,draft:partial},{...local,draft:partial,at:0}]) {
    const enriched={...state,undo:"discarded",practice:"trial",result:"failed"};
    assert.ok(hasContent(enriched));
    assert.deepEqual(read(save(enriched)),state);
    assert.doesNotMatch(save(enriched),/trial|discarded|failed/);
  }
  assert.match(save({...local,draft:partial,at:0}),/"editing":"1"/);
});

test("9.60 · prevent private material entering via unfinished fields, file or editor",()=>{
  const note="example@invalid.test";
  for(const draft of [
    {...newTask(),prompt:note},{...newTask(),source:note},
    {...newTask(),fields:[{...task().fields[0],key:note}]},
    {...newTask(),fields:[{...task().fields[0],value:note}]},
  ]) assert.throws(()=>save({...local,draft}),/personal information/);
  assert.throws(()=>read(canonical.replace("Café",note)),/personal information/);
  assert.throws(()=>read(canonical.replace("Café","example\\u0040invalid.test")),/personal information/);
});

test("9.61 · bound bytes before reading, refuse lossy UTF-8 and accept a valid UTF-8 BOM",async()=>{
  let attempted=false;
  const large={size:1024*1024+1,arrayBuffer(){attempted=true;}} as unknown as File;
  await assert.rejects(loadDraftBackup(large,"en"),/1 MiB/);
  assert.equal(attempted,false);
  assert.throws(()=>read("稿".repeat(350000)),/1 MiB/);
  await assert.rejects(loadDraftBackup(new File([Uint8Array.of(0xc3,0x28)],"draft.json"),"en"),/UTF-8/);
  const loaded=await loadDraftBackup(new File(["\uFEFF"+canonical],"draft.json"),"en");
  assert.deepEqual(loaded.state,local);
});

test("9.61 · refuse unsupported shapes and nested or escaped aliases before they hide old values",()=>{
  for (const malformed of [
    "", "[]", JSON.stringify({cases:[]}),canonical.replace("@1","@2"),canonical.replace('"en"','"fr"'),
    canonical.replace('"format":','"constructor":{}, "format":'),
    canonical.replace('"key":','"__proto__":{}, "key":'),
    canonical.replace('"key":','"passwordHint":{}, "key":'),
    canonical.replace('"key":','"\\u006bey":"extra", "key":'),
    canonical.replace('"scenario":','"scenario":"shadow", "scenario":'),
    canonical.replace("Café","\\ud800"), canonical.replace("Café","A\\nB"),
    canonical.replace('"001"','1'),canonical.replace('"false"','"1"'),canonical.replace('"critical":true','"critical":"true"'),
    canonical.replace('"draft":null','"draft":'+JSON.stringify({...newTask(),fields:[]})),
    canonical.replace('"draft":null','"draft":'+JSON.stringify({...newTask(),fields:Array(9).fill(task().fields[0])})),
    canonical.replace('"draft":null','"draft":'+JSON.stringify({...newTask(),prompt:"x".repeat(6001)})),
  ]) assert.throws(()=>read(malformed),malformed.slice(0,75));
});

test("9.61 · retain only representable edit positions and revalidate even rows claimed saved",()=>{
  const editing=save({...local,draft:task(2),at:0});
  for (const value of ['"0"','"01"','"2"', '1.000000000000000001', 'true','{}']) {
    assert.throws(()=>read(editing.replace('"editing":"1"','"editing":'+value)));
  }
  assert.throws(()=>save({...local,at:0}));
  assert.throws(()=>save({...local,tasks:[newTask()]}),/#1/);
  assert.throws(()=>save({...local,tasks:[task(),{...task(),prompt:"  Read the  order. Ticket 1\u200B "}]}),/#2/);
  const tasks=Array.from({length:12},(_,i)=>task(i));
  assert.throws(()=>save({...local,tasks:[...tasks,task(13)]}));
  assert.throws(()=>save({...local,tasks,draft:newTask()}));
  const full={...local,tasks,draft:newTask(),at:11};
  assert.deepEqual(read(save(full)),full);
});

test("9.62 · compare against normalized question IDs without treating changed fields as matches",()=>{
  for(const variant of [
    {...task(),prompt:"Read   the order. Ticket 1"}, {...task(),source:"other"}, {...task(),critical:false},
    {...task(),exact:false}, {...task(),fields:task().fields.reverse()}, {...task(),fields:[task().fields[0]]},
    {...task(),fields:[task().fields[0],{...task().fields[1],value:"true"}]},
  ]) {
    const result=previewDraft(local,{...local,tasks:[task(2),variant]});
    assert.equal(result.blocked,"conflict");
    assert.equal(result.merged,null);
    assert.deepEqual(result.matches,[{file:2,local:1,same:false}]);
  }
  const plan=previewDraft(local,{...local,tasks:[task(),{...task(2),critical:false},{...task(3),source:"dispatch"}]});
  assert.equal(plan.critical,2);
  assert.equal(plan.sources,2);
  assert.equal(plan.added,2);
  assert.deepEqual(plan.matches,[{file:1,local:1,same:true}]);
});

test("9.63 · preserve order and settings without mutating either source or overrunning 12 tasks",()=>{
  const incoming={...local,scenario:" Cafe\u0301 ",tasks:[task(2),task(),task(3)]};
  const plan=previewDraft(local,incoming);
  assert.deepEqual(plan.merged,{...local,tasks:[task(),task(2),task(3)]});
  assert.equal(plan.total,3);
  assert.equal(local.tasks.length,1);
  assert.deepEqual(incoming.tasks,[task(2),task(),task(3)]);
  assert.equal(previewDraft(local,local).blocked,"unchanged");
  assert.equal(previewDraft(local,{...incoming,scenario:"other"}).blocked,"scenario");
  assert.equal(previewDraft({...local,draft:newTask()},incoming).blocked,"editing");
  assert.equal(previewDraft(local,{...incoming,draft:newTask()}).blocked,"editing");
  const tasks=Array.from({length:12},(_,i)=>task(i+2));
  assert.equal(previewDraft(local,{...incoming,tasks}).blocked,"size");
  assert.equal(previewDraft(local,{...incoming,tasks:tasks.slice(0,11)}).merged?.tasks.length,12);
});

test("9.64 · translated instructions regenerate only at handoff, retaining seen and local-only constraints",()=>{
  const prompts=new Set<string>();
  for(const language of APP_LOCALES) {
    const backup=readDraftBackup(canonical,language);
    assert.equal(backup.locale,"en");
    assert.deepEqual(backup.state,local);
    const [row]=extractionPack(backup.state.scenario,backup.state.tasks,language).cases;
    assert.equal(row.localOnly,true);
    assert.equal(row.previousRun?.holdout,false);
    assert.ok(row.prompt.startsWith(task().prompt+"\n\n"));
    assert.doesNotMatch(row.prompt,/001/);
    prompts.add(row.prompt);
  }
  assert.equal(prompts.size,APP_LOCALES.length);
});
