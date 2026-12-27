import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { retestFixture } from "./fixtures/retest-history";
import { editPins, loadPins, readPins, PIN_KEY } from "@/features/benchmark/history-pins";
import { defaultFilters, historyParams, readHistoryFilters, validateFilters } from "@/features/benchmark/history-filters";
import type { HistoryPage } from "@/features/benchmark/upgrade-history";

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(),"studio-history-pins-"));
  const old = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(()=>{
    if (old === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = old;
    rmSync(dir,{recursive:true,force:true});
  });
  const {withHistory} = await import("@/features/benchmark/upgrade-history");
  const {GET} = await import("@/app/api/benchmarks/upgrade/route");
  const rows = Array.from({length:9},(_,i)=>{
    const {session:s} = retestFixture(1+i%3).next;
    s.createdAt="2026-03-0"+(i+1)+"T23:59:59.999Z";
    s.plan.input.pack.label=i%2===0?"Ａ":"B";
    s.plan.input.pack.scope!.projectId=i>6?"Other":"Team";
    s.plan.input.pack.scope!.lineageId="series";
    s.identities[0].requestedModel="/private/absolute/Base-"+(i%3);
    s.identities[1].requestedModel="Trial-"+(i%2);
    return s;
  });
  rows[0].jobs={};
  rows[1].jobs={pilot:rows[1].jobs.evaluation};
  rows[2].jobs.evaluation!.status="failed";
  rows[3].jobs.evaluation!.status="stopped";
  rows[4].jobs.evaluation!.retryable=true;
  rows[5].jobs.evaluation!.status="running";
  rows[6].plan.input.supplementOf=rows[0].id;
  withHistory("write",h=>rows.forEach(row=>h.put(row)));
  const request=(query:string)=>GET(new Request("http://localhost/api/benchmarks/upgrade?view=history&"+query));
  const page=async(q:string)=>{
    const result=request(q);
    assert.equal(result.status,200,q);
    assert.equal(result.headers.get("cache-control"),"private, no-store");
    return await result.json() as HistoryPage;
  };
  return {rows,request,page,ids:rows.map(row=>row.id)};
}

test("priorities support deduplication, explicit promotions, full-list rejection and corrupt stores",()=>{
  const ids=Array.from({length:20},()=>randomUUID());
  assert.deepEqual(editPins([ids[0]],"add",[ids[1],ids[1],ids[0]]),[ids[1],ids[0]]);
  assert.deepEqual(editPins(ids,"first",[ids[2]])?.slice(0,4),[ids[2],ids[0],ids[1],ids[3]]);
  assert.equal(editPins(ids,"add",[randomUUID()]),null);
  assert.deepEqual(editPins(ids,"remove",ids),[]);
  assert.equal(editPins(ids,"first",["private text"]),null);
  const store = (s:string)=>({getItem(k:string){assert.equal(k,PIN_KEY);return s;}});
  assert.deepEqual(loadPins(store(JSON.stringify(ids))),ids);
  for(const text of ["invalid",JSON.stringify([...ids,randomUUID()]),'["../sensitive"]',"a".repeat(1200)]) {
    assert.throws(()=>loadPins(store(text)));
    assert.deepEqual(readPins(store(text)),[]);
  }
  assert.deepEqual(readPins({getItem(){throw new Error();}}),[]);
});

test("only stored UUIDs are sent to the picker, with explicit scope, ordering and privacy",async t=>{
  const {page,ids,request}=await setup(t);
  const pinned = [ids[2],ids[7],ids[0],randomUUID()];
  const params = new URLSearchParams("state=all&recent=1");
  historyParams({...defaultFilters,order:"pinned",pins:true},pinned,params);
  assert.deepEqual(readHistoryFilters(params).pins,pinned);
  const data=await page(String(params));
  assert.deepEqual(data.sessions.map(row=>row.id),pinned.slice(0,3));
  assert.equal(data.recent,undefined);
  assert.deepEqual((await page(String(params)+"&projectId=Team")).sessions.map(row=>row.id),[ids[2],ids[0]]);
  assert.doesNotMatch(JSON.stringify(data),/invoice|prompt|private|absolute|"jobs"|题目|回答/);
  for (const q of ["pins=","order=pinned","pins="+ids[0]+","+ids[0],"pins=secret","pins="+Array.from({length:21},()=>randomUUID()).join(",")])
    assert.equal(request(q).status,400,q);
});

test("history keyset preserves tie order across ascending, descending, normalized names and pin order",async t=>{
  const {page,ids,request}=await setup(t);
  for(const [order,indexes] of Object.entries({
    newest:[8,7,6,5,4,3,2,1,0], oldest:[0,1,2,3,4,5,6,7,8],
    label:[0,2,4,6,8,1,3,5,7],fewest:[0,3,6,1,4,7,2,5,8],largest:[8,5,2,7,4,1,6,3,0],
    pinned:[3,7,5,1,8,2,6,0,4],
  })) {
    const query="order="+order+"&limit=2&stats=1"+(order==="pinned"?"&pins="+indexes.map(i=>ids[i]).join(","):"");
    const found:string[]=[];
    let cursor:string|null=null;
    do {
      const result:HistoryPage = await page(query+(cursor?"&cursor="+cursor:""));
      found.push(...result.sessions.map(s=>s.id));
      assert.equal(result.stats?.matches,9);
      assert.ok(found.length<=9);
      cursor=result.nextCursor;
    } while (cursor);
    assert.deepEqual(found,indexes.map(i=>ids[i]),order);
    assert.equal(request(query+"&cursor="+ids[0]+"&projectId=Other").status,400);
  }
});

test("UTC ranges, role-scoped matching, supplements and plan totals do not load private payloads",async t=>{
  const {page,ids}=await setup(t);
  const indexes=async(q:string)=>(await page(q+"&limit=50")).sessions.map(row=>ids.indexOf(row.id as typeof ids[number]));
  assert.deepEqual(await indexes("startDay=2026-03-02&endDay=2026-03-03"),[2,1]);
  assert.deepEqual(await indexes("role=baseline&model=base-2"),[8,5,2]);
  assert.deepEqual(await indexes("role=baseline&model=trial"),[]);
  assert.deepEqual(await indexes("role=candidate&model=TRIAL-1"),[7,5,3,1]);
  assert.deepEqual(await indexes("role=lineage&model=series&projectId=Other"),[8,7]);
  assert.deepEqual(await indexes("role=baseline&model=absolute"),[]);
  assert.deepEqual(await indexes("kind=supplement"),[6]);
  assert.deepEqual(await indexes("kind=primary&low=4&high=4"),[3,0]);
  const data=await page("metadata=1&stats=1&limit=1&kind=supplement");
  assert.equal(data.sessions[0].parent,ids[0]);
  assert.equal(data.sessions[0].planned,4);
  assert.deepEqual((await page("stats=1")).stats,{matches:9,projects:2,planned:72,reusable:2,pending:4,drafts:2});
  assert.equal((await page("state=all")).stats,undefined);
});

test("recorded phase isolates each recovery path, including a completed but retryable job",async t=>{
  const {page,ids}=await setup(t);
  for(const [i,phase] of ["unstarted","pilot","failed","stopped","retry","running"].entries()) {
    const result=await page("phase="+phase+"&metadata=1");
    assert.deepEqual(result.sessions.map(row=>row.id),[ids[i]]);
    assert.equal(result.sessions[0].phase,phase);
  }
});

test("invalid criteria fail closed, including reversed, impossible, and oversized values",()=>{
  for(const q of ["phase=done","role=system","order=desc","kind=a","low=-1","high=1e4","low=3&high=2",
    "startDay=2026-02-29","endDay=2026-04-31","startDay=2026-03-01&endDay=2026-02-27","high=10000000"])
    assert.throws(()=>validateFilters(readHistoryFilters(new URLSearchParams(q))),q);
  assert.doesNotThrow(()=>validateFilters({startDay:"2024-02-29",endDay:"2024-02-29",low:"0",high:"0"}));
});

test("home filters round-trip through the real GET handler and SQLite without loading prompts", async t => {
  const { ids, page } = await setup(t);
  const { homeQuery, homeRecords, nextLink } = await import("@/features/benchmark/home-evaluations");
  const pins = [ids[0], ids[8], ids[3]];
  const query = async (view: "all" | "pending" | "reuse" | "pinned") => {
    const path = homeQuery(view, pins)!;
    const data = await page(path.split("?")[1]);
    assert.doesNotMatch(JSON.stringify(data), /"prompt"|outputText|personalCaseSnapshot/);
    const records = homeRecords(data, view, pins);
    assert.equal(records.length, data.sessions.length);
    assert.ok(records.every(r => r.planned && r.planned > 0));
    return records;
  };
  assert.equal((await query("all")).length, 5);
  const fixed = await query("pinned");
  assert.deepEqual(fixed.map(r => r.id), pins);
  assert.deepEqual(fixed.map(r => r.state), ["draft", "reuse", "pending"]);
  const reusable = await query("reuse");
  assert.ok(reusable.length > 0 && reusable.every(r => nextLink(r).endsWith("&reuse=1")));
  assert.ok(!reusable.some(r => r.id === ids[6]), "supplements cannot become parents");
  const pending = await query("pending");
  assert.ok(pending.length > 0 && pending.every(r => !nextLink(r).includes("reuse=")));
});
