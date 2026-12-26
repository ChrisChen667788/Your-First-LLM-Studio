import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { POST } from "@/app/api/benchmarks/public-packs/route";
import { publicShards } from "@/features/benchmark/public-catalog";
import { commitPackOperation, operationStatus, reviewPackOperation } from "@/features/benchmark/public-operation";
import { PublicPackError } from "@/features/benchmark/public-store-http";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const context = sha("private project / worksheet");
const origin = "http://127.0.0.1:3011";
const url = origin + "/api/benchmarks/public-packs";
const shard = publicShards[0];
const headers = { origin, cookie: "studio-test=local-reviewer", "x-studio-context": context };
const op = (id: string) => ({ "x-studio-operation": id });
const request = (id = "", extra: Record<string,string> = {}) => new Request(url, { headers: { ...headers, ...op(id), ...extra } });
const json = (body: object, extra: Record<string,string> = {}) => POST(new Request(url, {
  method: "POST", headers: { ...headers, "content-type":"application/json", ...extra }, body: JSON.stringify(body),
}));
const status = async (id: string, extra?: Record<string,string>) => (await json({ action: "status", id }, extra)).json();
const failure = (code: string) => (error: unknown) => error instanceof PublicPackError && error.code === code;

function isolated(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "operation-test-")));
  const data = join(root,"private-data"), cache = join(root,"private-cache"), other = join(root,"other");
  for (const dir of [data,cache,other]) mkdirSync(dir);
  const restore = ["FIRST_LLM_PUBLIC_PACKS_DIR", "LOCAL_AGENT_DATA_DIR", "FIRST_LLM_OPERATOR_TOKEN", "FIRST_LLM_WEB_HOST"]
    .map(key => [key, process.env[key]] as const);
  process.env.LOCAL_AGENT_DATA_DIR = data;
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = cache;
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  delete process.env.FIRST_LLM_WEB_HOST;
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected network access"); });
  t.after(() => {
    for (const [key,value] of restore) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, {recursive:true, force:true});
    assert.equal(network.mock.callCount(), 0);
  });
  return { data, cache, other, folder: join(cache,"public-packs-v1"), journal:join(data,"public-operation-receipts.json") };
}

test("a preview is local and read-only, and an absent, malformed or expired approval cannot install a shard", async t => {
  const { data, cache, folder } = isolated(t);
  const review = { action:"review", id:shard.id, operation:"install" };
  const install = { action:"install", id:shard.id };
  assert.equal((await json(review, {"x-studio-context":"unhashed project"})).status,409);
  assert.equal((await json({ ...review, operation:"execute" })).status,400);
  assert.equal((await json(install)).status,409);
  assert.equal((await json(install,op("bad id"))).status,409);
  const preview = await (await json(review)).json();
  assert.equal(preview.dest,folder);
  assert.equal(preview.revision,shard.revision);
  assert.equal(preview.sha256,shard.sha256);
  assert.ok(preview.sources.includes("https://huggingface.co"));
  assert.deepEqual(await status(preview.id), {id:preview.id,state:"unknown"});
  t.mock.method(Date,"now",()=>preview.expires);
  assert.equal((await (await json(install,op(preview.id))).json()).code,"review");
  assert.deepEqual(readdirSync(data),[]);
  assert.deepEqual(readdirSync(cache),[]);
});

test("approval binds the operator, receiver, project, action, shard, revision, bytes and current storage root", async t => {
  const { data, cache, other } = isolated(t);
  const apply = t.mock.fn(async () => ({ok:true}));
  const approve = () => reviewPackOperation(request(),"install",shard).id;
  for (const extra of [
    {cookie:"studio-test=another-reviewer"},
    {host:"localhost:3011"},
    {"x-studio-context":sha("another project")},
    {"x-studio-context":""},
  ] as Record<string,string>[]) {
    const id = approve();
    await assert.rejects(commitPackOperation(request(id,extra),"install",shard,apply),failure("review"));
    await assert.rejects(commitPackOperation(request(id),"install",shard,apply),failure("unknown"));
  }
  for (const changed of [publicShards[1], { ...shard, revision:"f".repeat(40) }, { ...shard, sha256:sha("other") },
    { ...shard, bytes:shard.bytes+1 }, { ...shard, license:"different" }])
    await assert.rejects(commitPackOperation(request(approve()),"install",changed,apply),failure("review"));
  await assert.rejects(commitPackOperation(request(approve()),"import",shard,apply),failure("review"));
  const id = approve();
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = other;
  await assert.rejects(commitPackOperation(request(id),"install",shard,apply),failure("review"));
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = cache;
  const replaced = approve();
  renameSync(cache,cache+"-previous");
  mkdirSync(cache);
  await assert.rejects(commitPackOperation(request(replaced),"install",shard,apply),failure("review"));
  assert.equal(apply.mock.callCount(),0);
  for (const dir of [cache,other,data]) assert.deepEqual(readdirSync(dir),[]);
});

test("a second click while writing stays unknown and a completed operation skips only an identical retry", async t => {
  const { other } = isolated(t);
  const id = reviewPackOperation(request(),"install",shard).id;
  let finish!: () => void;
  const ready = new Promise<void>(resolve => { finish = resolve; });
  const apply = t.mock.fn(async () => { await ready; return {ok:true}; });
  const first = commitPackOperation(request(id),"install",shard,apply);
  assert.deepEqual(await status(id),{id,state:"unknown"});
  await assert.rejects(commitPackOperation(request(id),"install",shard,apply),failure("unknown"));
  finish();
  await first; // Drop the response, as if the connection closed just after the write.
  assert.deepEqual(await status(id),{id,state:"completed"});
  assert.deepEqual(await status(id,{cookie:"studio-test=other"}),{id,state:"unknown"});
  assert.deepEqual(await commitPackOperation(request(id),"install",shard,apply),{id,state:"completed",skipped:true});
  await assert.rejects(commitPackOperation(request(id),"remove",shard,apply),failure("review"));
  await assert.rejects(commitPackOperation(request(id),"install",publicShards[1],apply),failure("review"));
  await assert.rejects(commitPackOperation(request(id,{"x-studio-context":sha("other")}),"install",shard,apply),failure("review"));
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = other;
  await assert.rejects(commitPackOperation(request(id),"install",shard,apply),failure("review"));
  assert.equal(apply.mock.callCount(),1);
});

test("a fresh process reads outcomes without applying a preview or replaying an uncertain write", async t => {
  const { data, cache, journal } = isolated(t);
  const approve = () => reviewPackOperation(request(),"import",shard).id;
  const done = approve(), uncertain = approve(), failed = approve(), canceled = approve();
  await commitPackOperation(request(done),"import",shard,async()=>({ok:true}));
  const perform = t.mock.fn(async () => { throw new Error("private diagnostic"); });
  await assert.rejects(commitPackOperation(request(uncertain),"import",shard,perform),/private diagnostic/);
  await assert.rejects(commitPackOperation(request(uncertain),"import",shard,perform),failure("unknown"));
  assert.equal(perform.mock.callCount(),1);
  await assert.rejects(commitPackOperation(request(failed),"import",shard,async()=>{ throw new PublicPackError("integrity"); }),failure("integrity"));
  const before = readFileSync(journal,"utf8");
  for (const file of [journal,journal+".bak"]) {
    const text = readFileSync(file,"utf8");
    for (const field of [context,data,cache,headers.cookie,"private",shard.file,shard.revision,shard.id,canceled])
      assert.equal(text.includes(field),false);
  }
  const ids = [done,uncertain,failed,canceled,randomUUID()];
  const child = spawnSync(process.execPath,["--require","tsx/cjs","-e",`
    globalThis.fetch = () => { throw new Error("Unexpected network access"); };
    const {POST} = require("./app/api/benchmarks/public-packs/route");
    Promise.all(${JSON.stringify(ids)}.map(async id => {
      const res = await POST(new Request("${url}", { method:"POST",
        headers:${JSON.stringify({...headers,"content-type":"application/json"})},
        body:JSON.stringify({action:"status",id}) }));
      return res.json();
    })).then(rows => process.stdout.write(JSON.stringify(rows)));
  `],{encoding:"utf8",timeout:20000,env:{NODE_ENV:"test",PATH:process.env.PATH,HOME:process.env.HOME,
    SystemRoot:process.env.SystemRoot,TMP:process.env.TMP,TEMP:process.env.TEMP,TMPDIR:process.env.TMPDIR,
    LOCAL_AGENT_DATA_DIR:data,FIRST_LLM_PUBLIC_PACKS_DIR:cache}});
  assert.equal(child.status,0,child.stderr);
  assert.deepEqual(JSON.parse(child.stdout),ids.map((id,i)=>({id,state:["completed","unknown","failed","unknown","unknown"][i]})));
  assert.equal(readFileSync(journal,"utf8"),before);
  assert.deepEqual(readdirSync(cache),[]);
});

test("route imports a verified local original once and checks the copy again before removing it", async t => {
  const { folder } = isolated(t);
  const text = "private fixture for a local import\n";
  const sample = { ...shard, bytes:Buffer.byteLength(text), sha256:sha(text) };
  publicShards[0] = sample;
  t.after(()=>{ publicShards[0] = shard; });
  const review = async (operation:string) => (await json({action:"review",operation,id:sample.id})).json();
  const upload = (id:string) => POST(new Request(url+"?id="+encodeURIComponent(sample.id),{
    method:"POST",headers:{...headers,...op(id),"content-type":"application/octet-stream"},body:text,
  }));
  const preview = await review("import");
  assert.deepEqual(preview.sources,[]);
  assert.equal((await upload(preview.id)).status,200);
  const file = join(folder,readdirSync(folder)[0]);
  const before = statSync(file);
  assert.equal(readFileSync(file,"utf8"),text);
  assert.deepEqual(await (await upload(preview.id)).json(),{id:preview.id,state:"completed",skipped:true});
  assert.equal(statSync(file).ino,before.ino);
  assert.equal(statSync(file).mtimeMs,before.mtimeMs);
  // A different drive or directory may appear under the same textual path.
  // The historical receipt stays readable but cannot certify that destination.
  renameSync(folder,folder+"-original");
  mkdirSync(folder);
  assert.equal((await (await upload(preview.id)).json()).code,"review");
  assert.deepEqual(readdirSync(folder),[]);
  assert.deepEqual(await status(preview.id),{id:preview.id,state:"completed"});
  rmSync(folder,{recursive:true});
  renameSync(folder+"-original",folder);
  const stale = await review("remove");
  writeFileSync(file,text+"changed");
  assert.equal((await (await upload(preview.id)).json()).code,"review");
  const remove = (id:string) => json({action:"remove",id:sample.id},op(id));
  assert.equal((await (await remove(stale.id)).json()).code,"review");
  assert.equal(readFileSync(file,"utf8"),text+"changed");
  const next = await review("remove");
  assert.equal((await remove(next.id)).status,200);
  assert.deepEqual(readdirSync(folder),[]);
  assert.deepEqual(operationStatus(request(),next.id),{id:next.id,state:"completed"});
  assert.deepEqual(await (await remove(next.id)).json(),{id:next.id,state:"completed",skipped:true});
});
