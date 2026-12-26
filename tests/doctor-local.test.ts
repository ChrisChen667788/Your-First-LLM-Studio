import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { once } from "node:events";

async function listen(t: TestContext, handler: RequestListener) {
  const srv=createServer(handler);
  srv.listen(0,"127.0.0.1");
  await once(srv,"listening");
  const {port}=srv.address() as {port:number};
  t.after(()=>{srv.close();srv.closeAllConnections();});
  return port;
}

function root(t: TestContext) {
  const dir=mkdtempSync(path.join(tmpdir(),"doctor local 记录 "));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

async function check(dir:string,port:number,args:string[]=[],env: Record<string,string>={}) {
  const child=spawn(process.execPath,["scripts/doctor-local.mjs","--json","--data-dir",dir,"--port",String(port),...args],{
    env: {...process.env,LANG:"en",LOCAL_AGENT_BASE_URL:"https://untrusted.invalid/v1",...env},
    stdio:["ignore","pipe","pipe"],
  });
  const chunks:Buffer[]=[];
  child.stdout.on("data",chunk=>chunks.push(chunk));
  const [code]=await once(child,"close");
  const body=Buffer.concat(chunks).toString("utf8");
  const result=JSON.parse(body);
  assert.equal(code,result.exitCode);
  assert.ok(!body.includes(dir));
  assert.doesNotMatch(body,/secret|untrusted|model-a|model-b|remote\.invalid/);
  return result;
}

async function freePort() {
  const srv=createServer();
  srv.listen(0,"127.0.0.1");
  await once(srv,"listening");
  const {port}=srv.address() as {port:number};
  srv.close();
  await once(srv,"close");
  return port;
}

test("doctor preview needs no MLX, ignores unrelated runtime URLs and reports unavailable ports and storage",async t=>{
  const dir=root(t);
  const port=await freePort();
  const ok=await check(path.join(dir,"future"),port,["--lang","zh"]);
  assert.equal(ok.exitCode,0);
  assert.equal(ok.mode,"preview");
  assert.equal(ok.models,null);
  assert.match(ok.next,/未访问/);
  assert.deepEqual(readdirSync(dir),[]);
  const occupied=await listen(t,(_,res)=>res.end());
  const busy=await check(dir,occupied);
  assert.equal(busy.exitCode,1);
  assert.equal(busy.checks.find((r:{id:string})=>r.id==="port").status,"blocked");
  const file=path.join(dir,"existing");
  writeFileSync(file,"preserve");
  assert.equal((await check(file,port)).exitCode,1);
  const absent="/Volumes/nonexistent-volume-for-studio-doctor-test/data";
  if (process.platform !== "win32") assert.equal((await check(absent,port)).exitCode,1);
  assert.deepEqual(readdirSync(dir),["existing"]);
});

test("explicit loopback service uses only GET /v1/models, deduplicates IDs and skips proxies, redirects and malformed catalogs",async t=>{
  const dir=root(t);
  const port=await freePort();
  const requests: string[]=[];
  let mode="normal";
  const service=await listen(t,(req,res)=>{
    requests.push(req.method+" "+req.url);
    if (mode==="redirect") {
      res.writeHead(302,{location:"http://127.0.0.1:"+service+"/must-not-follow"});
      res.end();
    } else if (mode==="invalid") res.end('{"data":[{"name":"secret"}]}');
    else if (mode==="large") res.end("x".repeat(2100000));
    else res.end(JSON.stringify({data:[{id:"model-a"},{id:mode==="normal"?"model-b":"model-a"}]}));
  });
  const proxy=await listen(t,(_req,res)=>{requests.push("proxy");res.end();});
  const args=["--endpoint","http://localhost:"+service+"/v1"];
  const result=await check(dir,port,args,{HTTP_PROXY:"http://127.0.0.1:"+proxy,NODE_USE_ENV_PROXY:"1",NO_PROXY:""});
  assert.equal(result.exitCode,0);
  assert.equal(result.models,2);
  assert.equal(result.mode,"http");
  mode="single";
  const one=await check(dir,port,args);
  assert.equal(one.exitCode,3);
  assert.equal(one.models,1);
  for (mode of ["invalid","large","redirect"]) {
    const failure=await check(dir,port,args);
    assert.equal(failure.exitCode,1);
    assert.equal(failure.canStartWeb,true);
  }
  assert.deepEqual(requests,Array(5).fill("GET /v1/models"));
});

test("doctor rejects remote hosts and private credentials before any endpoint access",async t=>{
  const dir=root(t),port=await freePort();
  for(const base of ["http://127.0.0.1/v1?secret","https://user:secret@localhost","http://remote.invalid","http://localhost/anything"])
    assert.equal((await check(dir,port,["--endpoint",base])).exitCode,2);
  assert.equal((await check(dir,port,["--mlx"])).exitCode,2);
  assert.equal((await check(dir,port,["--endpoint","http://127.0.0.1","--mlx"])).exitCode,2);
  assert.equal((await check(dir,65536)).exitCode,2);
});

test("MLX is checked only on request and an import failure prevents model probing",async t=>{
  const dir=root(t);
  const paths:string[]=[];
  const service=await listen(t,(req,res)=>{
    paths.push(req.url!);
    res.end(JSON.stringify({available_models:["model-a"],runtime_import_error:"secret"}));
  });
  const result=await check(dir,await freePort(),["--mlx"],{LOCAL_AGENT_BASE_URL:"http://127.0.0.1:"+service+"/v1"});
  assert.equal(result.exitCode,1);
  assert.equal(result.mode,"mlx");
  assert.deepEqual(paths,["/health"]);
});
