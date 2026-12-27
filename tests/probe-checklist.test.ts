import assert from "node:assert/strict";
import test from "node:test";
import { jsonProbeSchema, parseProbe, probeSlot } from "../features/benchmark/json-probe";
import {
  checklistBytes, checklistDiff, checklistFile, checklistReducer as update, checklistRows,
  emptyChecklist, parseChecklist, type ChecklistState,
} from "../features/benchmark/probe-checklist";
import { probeFixture } from "./fixtures/json-probe";

const read = (s:ChecklistState,ticket:number,ids:number[]) =>
  update(update(s,{type:"start",ticket}),{type:"settled",ticket,ids});

test("7.28.1 · count a failure on either side, preserve arm order after round changes and include undispatched requests",()=>{
  const a = probeFixture(4), b = probeFixture(4);
  b.rows[0].outcome = "value";
  b.rows[3].outcome = "correct";
  Object.assign(b.rows[3].detail!,{shape:"object",unfenced:null});
  b.rows.length = 9;
  b.stopped="timeout";
  Object.assign(b.rows[8],{detail:null,outcome:"timeout"});
  const slots = checklistRows(parseProbe(JSON.stringify(a)),parseProbe(JSON.stringify(b)));
  assert.deepEqual(slots.filter(s=>s.candidate).map(s=>s.id), [1,4,6,7,8,...Array.from({length:24},(_,i)=>i+9)]);
  assert.deepEqual(slots[3],{id:4,round:1,task:2,arm:"prompt",a:"format",b:"passed",candidate:true});
  assert.equal(slots[8].b,"stopped");
  assert.equal(slots[9].b,"missing");
  slots.forEach(({id,task,round,arm})=>assert.deepEqual({task,round,arm},probeSlot(id-1)));
  assert.deepEqual(checklistRows(a,probeFixture(2)),[]);
  assert.deepEqual(checklistRows(a,probeFixture(4)),[]);
  assert.deepEqual(checklistRows(a,{...b,service:"lm-studio"}),[]);
});

test("7.28.2 · save only version, schedule size and confirmed anonymous IDs, omitting review progress and report data",()=>{
  const queue = update(update(emptyChecklist,{type:"toggle",id:16}),{type:"toggle",id:4});
  const marked = update(queue,{type:"review",id:16});
  const file = checklistFile(2,marked.confirmed);
  assert.deepEqual(file,{schema:"studio.total-checklist.v1",probe:jsonProbeSchema,rounds:2,confirmed:[4,16]});
  assert.deepEqual(parseChecklist("\uFEFF"+JSON.stringify(file),2),[4,16]);
  assert.throws(()=>checklistFile(2,[]));
  assert.throws(()=>checklistFile(2,[4,4]));
  assert.equal(checklistFile(4,Array.from({length:32},(_,i)=>32-i)).confirmed.at(-1),32);
});

test("7.28.3 · reject mismatched schemas, missing schedule fields, ambiguous keys, malformed or unplanned IDs and oversized files",()=>{
  const file=checklistFile(2,[4]), text=JSON.stringify(file);
  for (const data of [probeFixture(),{...file,additional:"unexpected"},{...file,probe:undefined},{...file,schema:undefined},
    {...file,rounds:undefined},{...file,confirmed:undefined},{...file,probe:"studio.total-pairs.v2"},
    {...file,schema:"studio.total-checklist.v2"},{...file,rounds:3}])
    assert.throws(()=>parseChecklist(JSON.stringify(data),2));
  for (const ids of ["[]","[0]","[-1]","[3.1]","[4.00000000000000001]","[4e0]","[4,4]","[5,1]",'["4"]',"[17]"])
    assert.throws(()=>parseChecklist(text.replace("[4]",ids),2));
  assert.throws(()=>parseChecklist(text.replace('"confirmed"',String.raw`"con\u0066irmed":[2],"confirmed"`),2));
  assert.throws(()=>parseChecklist(text+" ".repeat(checklistBytes),2));
});

test("7.28.4 · merge only new confirmations after preview and surface recovered items even in a fully passing run",()=>{
  const initial=update(update(emptyChecklist,{type:"toggle",id:4}),{type:"toggle",id:7});
  const progress=update(initial,{type:"review",id:7});
  const preview=read(progress,1,parseChecklist(JSON.stringify(checklistFile(2,[1,4])),2));
  assert.deepEqual(preview.confirmed,[4,7]);
  assert.deepEqual(checklistDiff(preview.confirmed,preview.preview!.ids!),{additions:[1],overlap:[4],retained:[7]});
  assert.deepEqual(update(preview,{type:"cancel"}),progress);
  const merged=update(preview,{type:"merge"});
  assert.deepEqual(merged,{confirmed:[1,4,7],reviewed:[7],undo:[1]});
  assert.equal(update(merged,{type:"merge"}),merged);
  const same=read(merged,2,[1,4]);
  assert.equal(update(same,{type:"merge"}),same);
  const a=probeFixture(),b=probeFixture();
  for (const row of [...a.rows,...b.rows]) {
    row.outcome="correct";
    Object.assign(row.detail!,{shape:"object",unfenced:null});
  }
  b.rows[0].ms++;
  assert.deepEqual(checklistRows(a,b).filter(r=>r.candidate||merged.confirmed.includes(r.id)).map(r=>r.id),[1,4,7]);
});

test("7.28.5 · a review needs a manual check after confirmation, never inherits progress from an older report",()=>{
  assert.equal(update(emptyChecklist,{type:"review",id:4}),emptyChecklist);
  const merged=update(read(emptyChecklist,1,[4,8]),{type:"merge"});
  assert.deepEqual(merged.reviewed,[]);
  const marked=update(merged,{type:"review",id:4});
  assert.deepEqual(marked.reviewed,[4]);
  assert.deepEqual(update(marked,{type:"review",id:4}).reviewed,[]);
  assert.deepEqual(update(marked,{type:"toggle",id:4}),{confirmed:[8],reviewed:[],undo:[8]});
  assert.deepEqual(merged.reviewed,[]);
});

test("7.29.1 · third file wins over late success and failure, cancellation and manual edits suppress old previews",()=>{
  let pending=emptyChecklist;
  for (const ticket of [1,2,3]) pending=update(pending,{type:"start",ticket});
  const third=update(pending,{type:"settled",ticket:3,ids:[4,6]});
  assert.equal(update(third,{type:"settled",ticket:1,ids:[7]}),third);
  assert.equal(update(third,{type:"settled",ticket:2}),third);
  for (const s of [update(third,{type:"cancel"}),update(third,{type:"toggle",id:6})]) {
    assert.equal(update(s,{type:"settled",ticket:3,ids:[8]}),s);
    assert.equal(update(s,{type:"merge"}),s);
  }
  const failed=update(update(third,{type:"start",ticket:4}),{type:"settled",ticket:4});
  assert.ok(failed.preview?.error);
  assert.equal(update(failed,{type:"merge"}),failed);
});

test("7.29.1 · undo keeps original IDs, subsequent manual selections and unrelated progress, ignoring late files",()=>{
  const initial=update(emptyChecklist,{type:"toggle",id:7});
  let state=update(read(initial,1,[1,4,7]),{type:"merge"});
  state=update(update(state,{type:"review",id:7}),{type:"review",id:4});
  state=update(update(state,{type:"toggle",id:1}),{type:"toggle",id:1});
  state=update(state,{type:"start",ticket:2});
  const undone=update(state,{type:"undo"});
  assert.deepEqual(undone,{confirmed:[1,7],reviewed:[7],undo:[]});
  assert.equal(update(undone,{type:"settled",ticket:2,ids:[3]}),undone);
});
