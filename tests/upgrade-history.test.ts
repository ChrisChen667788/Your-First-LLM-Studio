import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, statSync, renameSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeSession } from "@/features/benchmark/upgrade-session";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const createdAt = "2026-01-01T00:00:00.000Z";
function fixture(projectId: string, suffix = ""): UpgradeSession {
  const {cases,log} = upgradeReportFixture(1);
  const id = randomUUID();
  return {
    id, createdAt, settings: { changeKind: "model", thinkingMode: "standard", contextWindow: 4096, maxTokens: 128 },
    identities: [log.results[0].modelIdentity!,log.results[1].modelIdentity!],
    plan: rebuildUpgradePlan({input: {
      pack: { label: "Pack " + suffix, scope: { projectId, lineageId: "line" },
        cases: [{ ...cases[0], source: "private material", prompt: "secret prompt " + "文".repeat(500) }] },
      baselineId: "old", candidateId: "new", rounds: 1, seed: "seed", mode: "quick",
      holdoutPercent: 0, subset: "all", budget: { kind: "calls", calls: 2 },
    }}),
    policy: defaultUpgradePolicy(),
    jobs: {evaluation: {status: "completed", runId: "run-" + id, pid: process.pid, startedAt: createdAt}},
    revisions: [], votes: [],
  };
}

function isolated(t: {after(fn: () => void): void}) {
  const saved = process.env.LOCAL_AGENT_DATA_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), "history fixture 记录 "));
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (saved === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = saved;
    rmSync(dir, {recursive: true, force:true});
  });
  return { dir, legacy: path.join(dir,"benchmark-upgrades-v1.json"), db: path.join(dir,"benchmark-upgrades-v2.sqlite") };
}

const request = (query = "") => new Request("http://localhost/api/benchmarks/upgrade?view=history" + query);

test("500 archived comparisons keep anonymous summaries seekable by project, despite tied clocks and a new freeze", async t => {
  const {legacy,db} = isolated(t);
  const { GET } = await import("@/app/api/benchmarks/upgrade/route");
  const {withHistory} = await import("@/features/benchmark/upgrade-history");
  const {readUpgradeSession, readUpgradeProgress, previouslyTestedGroups} = await import("@/features/benchmark/upgrade-store");
  assert.deepEqual(await GET(request()).json(), {sessions: [], nextCursor: null});
  assert.equal(existsSync(db), false);
  const rows = Array.from({length:500}, (_,i) => fixture(i%2 ? "甲" : "乙", String(i)));
  const raw = JSON.stringify(rows);
  writeFileSync(legacy,raw);
  const first = await GET(request("&projectId=甲")).json();
  assert.equal(first.sessions.length, 5);
  assert.deepEqual(first.sessions.map((s:{id:string})=>s.id),[499,497,495,493,491].map(i=>rows[i].id));
  assert.equal(first.nextCursor,rows[491].id);
  assert.doesNotMatch(JSON.stringify(first), /secret prompt|sourceGroup|private material|lineage|jobs|policy/);
  const added = fixture("甲","latest");
  withHistory("write",h => h.put(added));
  const second = await GET(request("&projectId=甲&cursor=" + first.nextCursor)).json();
  assert.deepEqual(second.sessions.map((s:{id:string})=>s.id),[489,487,485,483,481].map(i=>rows[i].id));
  assert.equal(GET(request("&projectId=乙&cursor="+first.nextCursor)).status,400);
  assert.equal(GET(request("&limit=0")).status,400);
  assert.equal(GET(request("&limit=51")).status,400);
  assert.equal(GET(request("&cursor=invalid")).status,400);
  assert.equal((await GET(request("&q=pack%20latest")).json()).sessions[0].id, added.id);
  assert.equal((await GET(request("&q=%25")).json()).sessions.length, 0);
  assert.equal((await GET(request("&projectId=missing")).json()).sessions.length,0);
  assert.equal(previouslyTestedGroups().length, 2);
  assert.equal(withHistory("read",h=>h.seen("甲")).length, 1);
  assert.equal(readUpgradeSession(rows[421].id).id,rows[421].id);
  assert.deepEqual(readUpgradeProgress(rows[498].id), {jobs:rows[498].jobs,progress:null});
  assert.equal(readFileSync(legacy,"utf8"),raw);
  const bench = (work: () => unknown) => {
    const samples = Array.from({length:30}, () => { const start=performance.now(); work(); return performance.now()-start; }).sort((a,b)=>a-b);
    return { medianMs:+samples[14].toFixed(3),p95Ms:+samples[28].toFixed(3) };
  };
  const {upgradeHistoryPage}=await import("@/features/benchmark/upgrade-store");
  const params = new URLSearchParams("limit=5");
  const timings = {
    legacyBytes: statSync(legacy).size, sqliteBytes: statSync(db).size,
    summaryBytes: Buffer.byteLength(JSON.stringify(upgradeHistoryPage(params))),
    legacy:bench(()=> (JSON.parse(readFileSync(legacy,"utf8")) as UpgradeSession[]).reverse()
      .map(({id,createdAt,plan})=>({id,createdAt,label:plan.input.pack.label}))),
    firstPage:bench(()=>upgradeHistoryPage(params)),
    recent:bench(()=>upgradeHistoryPage(new URLSearchParams("recent=1&limit=5"))),
    progress:bench(()=>readUpgradeProgress(rows[402].id)),
  };
  t.diagnostic("500 synthetic local sessions / 30 warm reads " + JSON.stringify(timings));
  const pending = fixture("甲","incomplete");
  pending.jobs.evaluation!.status="stopped";
  withHistory("write", h=>h.put(pending));
  const welcome = upgradeHistoryPage(new URLSearchParams("recent=1&limit=5"));
  assert.deepEqual(welcome.interrupted?.map(s=>s.id), [pending.id]);
  assert.doesNotMatch(JSON.stringify(welcome), /secret prompt|private material/);
  pending.jobs.evaluation!.status="completed";
  withHistory("write", h=>h.put(pending));
  assert.equal(upgradeHistoryPage(new URLSearchParams("recent=1&limit=5")).interrupted,undefined);
});

test("an interrupted or malformed v1 import preserves source, and a rolled-back edit exposes no jobs or holdout keys", async t => {
  const {legacy,db,dir} = isolated(t);
  const {GET} = await import("@/app/api/benchmarks/upgrade/route");
  const {withHistory} = await import("@/features/benchmark/upgrade-history");
  const good = fixture("A");
  writeFileSync(legacy,JSON.stringify([good,good]));
  const failed = GET(request());
  assert.equal(failed.status,503);
  assert.ok(!(await failed.text()).includes(dir));
  assert.equal(JSON.parse(readFileSync(legacy,"utf8")).length,2);
  writeFileSync(legacy,JSON.stringify([good]));
  assert.equal((await GET(request()).json()).sessions.length,1);
  const other = fixture("B");
  assert.throws(()=>withHistory("write",h=>{
    h.put(other);
    const changed = h.get(good.id);
    changed.jobs = {};
    h.put(changed);
    throw new Error("interrupted");
  }),/interrupted/);
  assert.equal(withHistory("read",h=>h.has(other.id)),false);
  assert.deepEqual(withHistory("read",h=>h.progress(good.id)).jobs,good.jobs);
  assert.deepEqual(withHistory("read",h=>h.seen("B")),[]);
  withHistory("write",h=>h.put(other));
  // A different legacy writer must never overwrite new work.
  writeFileSync(legacy, "[]");
  assert.equal(GET(request()).status,503);
  writeFileSync(legacy,JSON.stringify([good]));
  assert.equal((await GET(request()).json()).sessions.length,2);
  // A copied v2 archive works independently of the immutable v1 backup.
  renameSync(legacy,legacy+".old");
  assert.equal((await GET(request()).json()).sessions.length,2);
  assert.ok(statSync(db).size>0);
});

test("a damaged detail fails closed without breaking unrelated summaries, progress or a different record", async t=>{
  const {db} = isolated(t);
  const {GET} = await import("@/app/api/benchmarks/upgrade/route");
  const {withHistory} = await import("@/features/benchmark/upgrade-history");
  const [one,two] = [fixture("A"),fixture("B")];
  withHistory("write",h=>{h.put(one);h.put(two);});
  const {DatabaseSync}=createRequire(import.meta.url)("node:sqlite");
  const conn=new DatabaseSync(db);
  try { conn.prepare("UPDATE details SET payload='{}' WHERE id=?").run(one.id); }
  finally { conn.close(); }
  assert.equal((await GET(request()).json()).sessions.length,2);
  const detail=(id:string,query="")=>GET(new Request("http://localhost/api/benchmarks/upgrade?id="+id+query));
  assert.equal(detail(one.id).status,503);
  assert.deepEqual((await detail(one.id,"&view=progress").json()).jobs,one.jobs);
  assert.equal((await detail(two.id).json()).session.id,two.id);
});

test("missing primary never falls back to v1, and offline recovery verifies the latest mirror without overwriting data", async t=>{
  const {legacy,db,dir}=isolated(t);
  const {spawnSync}=await import("node:child_process");
  const {withHistory}=await import("@/features/benchmark/upgrade-history");
  const {GET}=await import("@/app/api/benchmarks/upgrade/route");
  const old=fixture("old"), added=fixture("new");
  const source=JSON.stringify([old]);
  writeFileSync(legacy,source);
  withHistory("write",h=>h.put(added));
  const verify=(...args:string[])=>spawnSync(process.execPath,["scripts/recover-upgrade-history.mjs","--data-dir",dir,...args],{encoding:"utf8"});
  assert.deepEqual(JSON.parse(verify().stdout),{ok:true,restored:false,comparisons:2});
  assert.equal(verify("--restore").status,1);
  rmSync(db);
  assert.equal(GET(request()).status,503);
  assert.equal(existsSync(db),false);
  assert.throws(()=>withHistory("write",h=>h.put(fixture("blocked"))));
  assert.equal(existsSync(db),false);
  assert.deepEqual(JSON.parse(verify("--restore").stdout),{ok:true,restored:true,comparisons:2});
  assert.equal(withHistory("read",h=>h.get(added.id)).id,added.id);
  assert.equal(withHistory("read",h=>h.list()).length,2);
  assert.equal(readFileSync(legacy,"utf8"),source);
  writeFileSync(db,"");
  assert.equal(GET(request()).status,503);
  rmSync(db);
  writeFileSync(db+".bak","broken");
  assert.equal(verify("--restore").status,1);
  assert.equal(existsSync(db),false);
  rmSync(db+".bak");
  assert.equal(GET(request()).status,503);
});

test("a killed process with spilled dirty pages leaves no partial comparison or seen keys in primary or backup", async t=>{
  const {db,legacy,dir}=isolated(t);
  const {spawnSync}=await import("node:child_process");
  const {utimesSync}=await import("node:fs");
  const {withHistory}=await import("@/features/benchmark/upgrade-history");
  const first=fixture("p");
  withHistory("write",h=>h.put(first));
  const code=`
    const {withHistory}=require("./features/benchmark/upgrade-history");
    withHistory("write",h=>{
      const row=h.get("${first.id}");
      row.id="${randomUUID()}";
      row.plan.input.pack.scope.projectId="uncommitted";
      row.plan.selected[0].prompt="x".repeat(3500000);
      h.put(row);
      process.kill(process.pid,"SIGKILL");
    });`;
  const killed=spawnSync(process.execPath,["--require","tsx/cjs","-e",code],{
    env:{...process.env,LOCAL_AGENT_DATA_DIR:dir},encoding:"utf8",timeout:15000,
  });
  assert.equal(killed.signal,"SIGKILL",killed.stderr);
  assert.equal(withHistory("read",h=>h.list()).length,1);
  assert.equal(withHistory("read",h=>h.seen("uncommitted")).length,0);
  const lock=legacy+".lock";
  assert.throws(()=>withHistory("write",h=>h.put(fixture("too early"))),/locked/);
  const old=new Date(Date.now()-40000);
  utimesSync(lock,old,old);
  const next=fixture("after restart");
  withHistory("write",h=>h.put(next));
  assert.equal(withHistory("read",h=>h.list()).length,2);
  assert.ok(existsSync(db+".bak"));
  const check=spawnSync(process.execPath,["scripts/recover-upgrade-history.mjs","--data-dir",dir],{encoding:"utf8"});
  assert.equal(check.status,0,check.stderr);
  assert.equal(JSON.parse(check.stdout).comparisons,2);
});

test("recent projects survive more than eight consecutive freezes in another series", async t => {
  isolated(t);
  const {withHistory} = await import("@/features/benchmark/upgrade-history");
  const rows = [fixture("one"), fixture("two"), ...Array.from({length: 12}, () => fixture("three"))];
  rows.push(fixture("incomplete"));
  for (const row of rows) row.plan.manifestDigest = "fixture";
  rows.at(-1)!.jobs.evaluation!.retryable = true;
  withHistory("write", h => rows.forEach(r => h.put(r)));
  const page = withHistory("read", h => h.page({ recent: true }));
  assert.deepEqual(page.recent?.map(item => item.id), [rows[13].id, rows[1].id, rows[0].id]);
  assert.equal(page.interrupted?.[0].id, rows.at(-1)!.id);
});

test("model and series filters stay literal, scoped and independent from private answers and file paths", async t => {
  isolated(t);
  const {GET} = await import("@/app/api/benchmarks/upgrade/route");
  const {withHistory} = await import("@/features/benchmark/upgrade-history");
  const first = fixture("one", "a");
  const second = fixture("two", "b");
  first.identities[1].requestedModel = "/Users/private-folder/CAFÉ-Q5_K";
  second.identities[0].requestedModel = "file:///private/location?password=never";
  second.plan.input.pack.scope!.lineageId = "winter-2026";
  first.plan.manifestDigest = second.plan.manifestDigest = "fixture";
  withHistory("write", h => [first,second].forEach(row => h.put(row)));
  const find = (query: string) => GET(request(query)).json();
  const result = await find("&model=cafe%CC%81-q5_&projectId=one&q=pack%20a");
  assert.deepEqual(result.sessions.map((r: {id:string}) => r.id), [first.id]);
  assert.equal(result.sessions[0].candidate, "CAFÉ-Q5_K");
  assert.equal((await find("&model=WINTER")).sessions[0].id, second.id);
  assert.equal((await find("&model=OLD")).sessions[0].id, first.id);
  for (const token of ["private-folder", "password", "%25", "secret", "WINTER&projectId=one"])
    assert.equal((await find("&model=" + token)).sessions.length, 0);
  assert.doesNotMatch(JSON.stringify(await find("&state=all&recent=1")), /Users|private-folder|secret|password|location|jobs|prompt/);
  assert.doesNotMatch(JSON.stringify(await find("")), /candidate|baseline|lineage|state/);
  assert.equal(GET(request("&model=" + "x".repeat(201))).status,400);
});

test("the picker pages unfinished work and suppresses direct reuse for drafts, retries, legacy and supplement runs", async t => {
  isolated(t);
  const {GET} = await import("@/app/api/benchmarks/upgrade/route");
  const {withHistory} = await import("@/features/benchmark/upgrade-history");
  const [draft, legacy, supplement, ready, ...pending] = Array.from({length: 10}, () => fixture("one"));
  for (const row of [draft, supplement, ready, ...pending]) row.plan.manifestDigest="fixture";
  draft.jobs={};
  supplement.plan.input.supplementOf=ready.id;
  pending.forEach((item, index) => { item.jobs.evaluation!.status = index % 2 ? "stopped" : "failed"; });
  pending[1].jobs.evaluation!.status="running";
  Object.assign(pending[0].jobs.evaluation!, {status:"completed", retryable:true});
  withHistory("write",h => [draft,legacy,supplement,ready,...pending].forEach(row=>h.put(row)));
  const page = (state:string) => GET(request("&state=" + state)).json();
  const ids = async (state: string) => (await page(state)).sessions.map((row:{id:string})=>row.id);
  assert.deepEqual(await ids("draft"), [draft.id]);
  assert.deepEqual(await ids("reuse"), [ready.id]);
  assert.deepEqual(await ids("done"), [ready.id,supplement.id,legacy.id]);
  const a = await page("pending");
  assert.equal(a.sessions.length,5);
  assert.deepEqual(await ids("pending&cursor=" + a.nextCursor),[pending[0].id]);
  assert.equal(GET(request("&state=done&cursor=" + a.nextCursor)).status,400);
  assert.equal(GET(request("&state=")).status,400);
  assert.equal(GET(request("&state=other")).status,400);
});

test("series navigation uses the exact owning project and series, including page anchors", async t => {
  isolated(t);
  const { GET } = await import("@/app/api/benchmarks/upgrade/route");
  const { withHistory } = await import("@/features/benchmark/upgrade-history");
  const rows = Array.from({ length: 7 }, () => fixture("work"));
  for (const entry of rows) entry.plan.manifestDigest = "fixture";
  const other = fixture("Work");
  other.plan.manifestDigest = "fixture";
  const original = fixture("work");
  original.plan.manifestDigest = "fixture";
  original.plan.input.pack.scope!.lineageId = "line2";
  const legacy = fixture("work");
  withHistory("write", h => [...rows, other, original, legacy].forEach(row => h.put(row)));
  const view = "&recent=1&seriesOf=" + rows[0].id;
  const page = await GET(request(view)).json();
  const older = await GET(request(view + "&cursor=" + page.nextCursor)).json();
  assert.deepEqual([...page.sessions, ...older.sessions].map(r => r.id), [...rows].reverse().map(r => r.id));
  assert.equal(page.recent, undefined);
  assert.equal(GET(request(view + "&cursor=" + other.id)).status, 400);
  for (const bad of [legacy.id, randomUUID(), "", "unbound"]) {
    assert.equal(GET(request("&seriesOf=" + bad)).status, 400);
  }
});

test("pack, series and model search fold width and combining marks without folding identifiers", async t => {
  isolated(t);
  const { GET } = await import("@/app/api/benchmarks/upgrade/route");
  const { withHistory } = await import("@/features/benchmark/upgrade-history");
  const row = fixture("Work", "CAFE\u0301・ﾁｰﾑ");
  row.plan.manifestDigest = "fixture";
  row.plan.input.pack.scope!.lineageId = "ＢＵＤＧＥＴ-É";
  row.identities[1].requestedModel = "/Users/private/モデル3Ｂ";
  withHistory("write", h => h.put(row));
  for (const filter of ["&q=café・チーム", "&model=budget-e\u0301", "&model=モデル３b"]) {
    assert.deepEqual((await GET(request(filter)).json()).sessions.map((s: {id:string}) => s.id), [row.id]);
  }
  assert.equal((await GET(request("&q=%25")).json()).sessions.length, 0);
  assert.equal((await GET(request("&model=private")).json()).sessions.length, 0);
  assert.equal((await GET(request("&projectId=Ｗｏｒｋ")).json()).sessions.length, 0);
});
