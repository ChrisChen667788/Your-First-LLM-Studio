import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync} from "node:fs";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import test,{type TestContext} from "node:test";
import {parseStock,stockTasks} from "../features/benchmark/inventory";
import {parseRetry} from "../features/benchmark/inventory-retry";
import {readStockFailure} from "../features/benchmark/stock-failure";
import {initialSlots,retryIssue} from "../features/benchmark/stock-recovery";
import {stockCounts} from "../features/benchmark/stock-handoff";

// Wait until the child receives actual response bytes. Pausing for a fixed
// time after res.write() would race the headers on a busy loopback interface.
const interruptOnData="data:text/javascript,"+encodeURIComponent(`
  import {subscribe} from "node:diagnostics_channel";
  subscribe("http.client.response.finish", ({response}) => {
    if (response.headers["x-test-interrupt"]) {
      response.once("data", () => setImmediate(() => process.kill(process.pid, "SIGINT")));
    }
    if (response.headers["x-test-disconnect"]) {
      response.once("data", () => process.stdout.write("!"));
    }
  });
`);
const parent="e".repeat(64);
const a="private-route-a",b="private-route-b";
const output="inventory-interrupted.json",failure="inventory-interrupted-failure.json";
const secrets=/private-route|private-alias|private-answer|private-reasoning|\b(?:0048|0031)\b/;
const faults={
  reset:{phase:"transport",stop:"service",delivery:"unknown",reason:null},
  partial:{phase:"response",stop:"service",delivery:"headers",reason:null},
  malformed:{phase:"response",stop:"protocol",delivery:"body",reason:null},
  encoding:{phase:"response",stop:"protocol",delivery:"body",reason:null},
  cancel:{phase:"response",stop:"cancelled",delivery:"headers",reason:null},
  alias:{phase:"response",stop:"identity",delivery:"body",reason:"reply-model"},
} as const;
type Fault=keyof typeof faults;

async function run(t:TestContext,fault:Fault|"success"|"collision"|"missing"|"replace"|"recover"|"midstream",flag="--identity-v2"){
  const cwd=mkdtempSync(join(tmpdir(),"inventory-interruption-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const read=(file:string)=>readFileSync(join(cwd,file),"utf8");
  if(fault==="collision")writeFileSync(join(cwd,failure),"do-not-overwrite");
  let requests=0;
  const posts:string[]=[];
  const slots:number[]=[];
  let disconnect:(()=>void)|undefined;
  const server=createServer(async(req,res)=>{
    requests++;
    res.setHeader("Content-Type","application/json");
    if(req.url==="/v1/models")return res.end(JSON.stringify({data:fault==="missing"?[{id:b}]:[{id:a},{id:b}]}));
    if(req.url==="/version")return res.end('{"version":"1.0.0"}');
    if(req.url!=="/v1/chat/completions"){res.writeHead(404);res.end();return;}
    let raw="";
    for await(const chunk of req)raw+=String(chunk);
    const {model,messages}=JSON.parse(raw);
    posts.push(model);
    slots.push(stockTasks.findIndex(task=>messages[1].content.startsWith(task.question))+1);
    if(fault==="midstream"&&model===a&&slots.at(-1)===3&&posts.length===stockTasks.length+3){
      // Destroy the real loopback socket only after the CLI has consumed
      // part of a chunked body. No artificial timeout or client cancellation.
      disconnect=()=>res.destroy();
      res.setHeader("x-test-disconnect","1");
      res.write('{"choices":[{"message":{"content":"private-answer');
      return;
    }
    if(posts.length===2){
      if(fault==="replace"||fault==="recover"){
        const temporary=join(cwd,"replacement");
        writeFileSync(temporary,"do-not-overwrite");
        renameSync(temporary,join(cwd,fault==="replace"?failure:output));
        res.destroy();return;
      }
      if(fault==="reset"){res.destroy();return;}
      if(fault==="encoding"){res.end(Buffer.from([0xff,0xd8,0xc0]));return;}
      if(fault==="partial"||fault==="malformed"){
        // An incomplete HTTP body differs from a complete but invalid JSON document.
        if(fault==="partial")res.writeHead(200,{"Content-Length":"1024",Connection:"close"});
        res.end('{"model":"private-answer');
        return;
      }
      if(fault==="cancel"){
        res.setHeader("x-test-interrupt","1");
        res.write('{"model":"private-answer');
        return;
      }
    }
    const echoed=fault==="alias"&&posts.length===4?"private-alias-unapproved":model;
    res.end(JSON.stringify({model:echoed,choices:[{index:0,finish_reason:"stop",message:{
      role:"assistant",content:'{"sku":"0048","units":24}',reasoning_content:"private-reasoning",
    }}]}));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const port=String((server.address() as AddressInfo).port);
  const args=["--import",require.resolve("tsx"),...(fault==="cancel"||fault==="midstream"?["--import",interruptOnData]:[]),
    resolve("scripts/compare-inventory.ts"),"vllm",a,"vllm",b,"--port-a",port,"--port-b",port,
    "--order","BA",...(flag?[flag]:[]),...(fault==="alias"?["--alias-a","private-alias-approved"]:[])];
  const launch=(out:string,...selection:string[])=>new Promise<{code:string|number;stdout:string;stderr:string}>(done=>{
    const child=execFile(process.execPath,[...args,...selection,"--run","--out",out],{cwd,timeout:30000,killSignal:"SIGKILL",
      env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")}},
      (error,stdout,stderr)=>done({code:error?error.code??"terminated":0,stdout,stderr}));
    if(fault==="midstream")child.stdout?.once("data",chunk=>{
      if(String(chunk)==="!")disconnect?.();
    });
  });
  const result=await launch(output,...(fault==="midstream"?[]:["--retry","2,5","--source",parent]));
  assert.doesNotMatch(result.stderr+result.stdout,secrets);
  assert.ok(!result.stderr.includes(parent));
  const events=result.stderr.split("\n").filter(line=>line.startsWith("{")).map(line=>JSON.parse(line));
  const failures=events.filter(e=>e.firstFailure).map(e=>e.firstFailure);
  return {...result,read,files:readdirSync(cwd),posts,slots,launch,requests,failures,summary:events.at(-1)};
}

test("disconnect after the first response chunk preserves the BA prefix and allows an explicit paired retry of task 3",async t=>{
  const {code,stdout,stderr,read,posts,slots,launch,failures}=await run(t,"midstream");
  assert.equal(code,1,stderr);
  assert.equal(stdout,"!");
  assert.deepEqual(posts,[b,b,b,b,b,b,a,a,a]);
  assert.deepEqual(slots,[1,2,3,4,5,6,1,2,3]);
  const original=read(output),detail=read(failure),report=parseStock(original);
  const source=createHash("sha256").update(original).digest("hex");
  const point=await readStockFailure(new Blob([detail]),report,source);
  assert.equal(report.stop,"service");
  assert.deepEqual(report.A.rows.map(r=>r.slot),[1,2]);
  assert.deepEqual(report.B.rows.map(r=>r.slot),[1,2,3,4,5,6]);
  assert.deepEqual(initialSlots(report),[3,4,5,6]);
  assert.deepEqual(failures,[{side:"A",slot:3,...faults.partial}]);
  assert.deepEqual(point,{schema:"studio.stock-failure.v1",source,...failures[0]});
  const counts=stockCounts(report,point.phase);
  assert.equal(counts.responses.complete,8);
  assert.equal(counts.stops.response,1);
  assert.doesNotMatch(original,/private-/);
  assert.doesNotMatch(detail+JSON.stringify(counts),secrets);

  const next="inventory-resumed.json";
  const retried=await launch(next,"--retry",String(point.slot),"--source",source);
  assert.equal(retried.code,0,retried.stderr);
  assert.doesNotMatch(retried.stdout+retried.stderr,secrets);
  assert.deepEqual(posts.slice(9),[b,a]);
  assert.deepEqual(slots.slice(9),[3,3]);
  const pair=parseRetry(read(next));
  assert.equal(pair.stop,null);
  assert.deepEqual(pair.slots,[3]);
  assert.equal(retryIssue(report,source,pair),null);
  assert.equal(read(output),original);
  assert.equal(read(failure),detail);
});

for(const fault of Object.keys(faults) as Fault[]){
  test("inventory CLI keeps the exact BA prefix and reports a single failure on "+fault,
    {skip:fault==="cancel"&&process.platform==="win32"},async t=>{
      const {code,stderr,read,files,posts,failures,summary}=await run(t,fault);
      assert.equal(code,1,stderr);
      const alias=fault==="alias";
      assert.deepEqual(posts,alias?[b,b,a,a]:[b,b]);
      const original=read(output),report=parseRetry(original);
      assert.ok(original.endsWith("\n"));
      assert.equal(report.source,parent);
      assert.equal(report.stop,faults[fault].stop);
      assert.deepEqual(report.B.rows.map(row=>row.slot),alias?[2,5]:[2]);
      assert.deepEqual(report.A.rows.map(row=>row.slot),alias?[2]:[]);
      assert.doesNotMatch(original,/private-/);
      const expected={side:alias?"A":"B",slot:5,...faults[fault]};
      assert.deepEqual(failures,[expected]);
      assert.equal(summary.diagnosticSaved,true);
      const data=read(failure);
      assert.doesNotMatch(data,secrets);
      const source=createHash("sha256").update(original).digest("hex");
      assert.deepEqual(await readStockFailure(new Blob([data]),report,source),
        {schema:"studio.stock-failure.v1",source,...expected});
      if(alias)assert.ok(!files.includes("inventory-interrupted-identity.json"));
    });
}

test("the second preflight can fail before the first BA task is sent",async t=>{
  const {code,stderr,read,posts}=await run(t,"missing");
  assert.equal(code,1,stderr);
  assert.deepEqual(posts,[]);
  const original=read(output),source=createHash("sha256").update(original).digest("hex");
  assert.deepEqual(await readStockFailure(new Blob([read(failure)]),parseRetry(original),source),{
    schema:"studio.stock-failure.v1",source,side:"A",slot:null,phase:"catalog",stop:"identity",
    delivery:"not-sent",reason:"catalog-missing",
  });
});

test("inventory CLI reserves the diagnostic before network access and leaves existing files intact",async t=>{
  const result=await run(t,"collision");
  assert.equal(result.code,2,result.stderr);
  assert.equal(result.requests,0);
  assert.deepEqual(result.files,[failure]);
  assert.equal(result.read(failure),"do-not-overwrite");
});

test("a replaced diagnostic leaves the report and original transport failure recoverable",async t=>{
  const {code,stderr,read,failures,summary}=await run(t,"replace");
  assert.equal(code,1,stderr);
  assert.equal(read(failure),"do-not-overwrite");
  const report=parseRetry(read(output));
  assert.equal(report.stop,"service");
  assert.deepEqual(report.B.rows.map(r=>r.slot),[2]);
  assert.deepEqual(failures,[{side:"B",slot:5,...faults.reset}]);
  assert.equal(summary.diagnosticSaved,false);
});

test("moving the original report recovers the interrupted group together without rerunning",async t=>{
  const {code,read,files,posts,summary}=await run(t,"recover");
  assert.equal(code,1);
  assert.equal(read(output),"do-not-overwrite");
  assert.deepEqual(posts,[b,b]);
  const base=files.find(name=>/^inventory-recovered-[a-f0-9]{24}\.json$/.test(name))!;
  assert.ok(base);
  const data=read(base);
  assert.equal(parseRetry(data).stop,"service");
  const digest=createHash("sha256").update(data).digest("hex");
  for(const kind of ["identity","failure"])assert.equal(JSON.parse(read(base.slice(0,-5)+"-"+kind+".json")).source,digest);
  assert.equal(summary.diagnosticSaved,true);
  assert.equal(files.length,4);
});

test("inventory CLI creates no diagnostic on success or without v2 opt-in",async t=>{
  for(const flag of ["--identity-v2","--identity",""]){
    const success=flag==="--identity-v2";
    const result=await run(t,success?"success":"reset",flag);
    assert.equal(result.code,success?0:1,result.stderr);
    assert.equal(parseRetry(result.read(output)).stop,success?null:"service");
    assert.ok(!result.files.includes(failure));
    assert.doesNotMatch(result.stderr,/firstFailure/);
  }
});
