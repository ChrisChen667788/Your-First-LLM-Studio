import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from "node:fs";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import test from "node:test";
import {parseStock} from "../features/benchmark/inventory";
import {parseRetry} from "../features/benchmark/inventory-retry";
import {bindingIssue,parseStockIdentity} from "../features/benchmark/stock-identity";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {trackInventoryIdentity} from "../scripts/inventory-identity";
import {inventoryArgs} from "../scripts/inventory-protocol";

const hash=(body:string)=>createHash("sha256").update(body).digest("hex");
const model="private-model",d1="a".repeat(64),d2="b".repeat(64);
const signal=new AbortController().signal;

test("an opt-in inventory attachment never infers per-request evidence from catalog or residency",async()=>{
  const options=["ollama",model,"vllm","other","--identity"];
  assert.throws(()=>inventoryArgs([...options,"--identity"]));
  assert.throws(()=>inventoryArgs([...options,"--identity-file","../elsewhere"]));
  assert.throws(()=>inventoryArgs(["ollama","remote:cloud","vllm","other","--identity"]));
  let payload:unknown;
  const observer=()=>trackInventoryIdentity(inventoryArgs(options).A,async url=>{
    assert.equal(url,"http://127.0.0.1:11434/api/ps");
    return payload===undefined?new Response(null,{status:404}):Response.json(payload);
  });
  const old=observer();
  await old.check({model,artifactRevision:"abcdef01"},signal);
  old.reply("abcdef01");
  assert.equal(old.snapshot(1).catalog,null);
  assert.equal(old.snapshot(1).resident,null);
  assert.equal(old.snapshot(1).reply,null);
  const installed={model,artifactRevision:d1};
  payload={models:[{model,digest:d1.slice(0,12),context_length:4096}]};
  const partial=observer();
  await partial.check(installed,signal);
  assert.equal(partial.snapshot(1).resident,null);
  assert.equal(partial.snapshot(1).loadedContext,null);
  payload={models:[{model,digest:"SHA256:"+d1.toUpperCase(),context_length:8192}]};
  await partial.check(installed,signal);
  partial.reply(undefined);
  partial.reply(d1);
  assert.equal(partial.snapshot(2).resident,d1);
  assert.equal(partial.snapshot(2).reply,null);
  assert.throws(()=>partial.reply(d2),EndpointRefreshConflict);
  for(const value of [undefined,{models:[]},{models:[{model,digest:d1}]},
    {models:[{model,digest:d1,context_length:4096}]},
    {models:[{model,digest:d2,context_length:8192}]}]){
    payload=value;
    await assert.rejects(partial.check(installed,signal),EndpointRefreshConflict);
  }
  for(const value of [{remote_host:"example.invalid",models:[]},{error:"bad reading",models:[]},
    {models:[{model,digest:d1,details:{remote:true}}]},{models:[{model,name:"other",digest:d1}]},
    {models:[{model,digest:d1},{model,digest:d1}]},{models:[{model,digest:d2}]}]){
    payload=value;
    await assert.rejects(observer().check(installed,signal),EndpointRefreshConflict);
  }
});

test("loopback stock runs bind sidecars to exact bytes, including retries and the last catalog check",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"stock-sidecar-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const read=(name:string)=>readFileSync(join(cwd,name),"utf8");
  let calls=0,ps=0,state="normal";
  const generated={A:0,B:0};
  async function listen(side:"A"|"B"){
    const server=createServer((req,res)=>{
      calls++;
      const send=(data:unknown)=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify(data));};
      if(req.url==="/v1/models")return send({data:[{id:model}]});
      if(side==="A"&&req.url==="/api/tags")return send({models:[{
        model,digest:"sha256:"+d1,details:{quantization_level:"Q8_0",context_length:32768},
      }]});
      if(side==="A"&&req.url==="/api/ps"){
        ps++;
        if(state==="partial"&&generated.A===2){res.writeHead(503);res.end();return;}
        return send({models:state==="remote"?[{model,digest:d1,remote_model:"hidden"}]:
          generated.A?[{model,digest:state==="swapped"&&generated.A===6?d2:d1,context_length:8192}]:[]});
      }
      if(side==="B"&&req.url==="/api/v1/models")return send({models:[{
        type:"llm",key:model,selected_variant:state==="drift"&&generated.B===6?"other":"/private/weights",
        loaded_instances:generated.B?[{id:model,config:{context_length:2048}}]:[],
      }]});
      if(req.url!=="/v1/chat/completions"||req.method!=="POST"){res.writeHead(404);res.end();return;}
      req.resume();
      generated[side]++;
      const content=JSON.stringify({sku:"secret-answer",units:9});
      send({model,artifact_revision:side==="A"?"SHA256:"+d1.toUpperCase():undefined,
        choices:[{index:0,finish_reason:"stop",message:{role:"assistant",content,reasoning_content:"private-data"}}]});
    });
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    t.after(()=>{server.closeAllConnections();server.close();});
    return String((server.address() as AddressInfo).port);
  }
  const ports=["--port-a",await listen("A"),"--port-b",await listen("B")];
  function run(name?:string,flags=["--identity"]){
    calls=0;ps=0;generated.A=0;generated.B=0;
    return new Promise<{code:number|string;stdout:string;stderr:string}>(done=>{
      execFile(process.execPath,["--import",require.resolve("tsx"),resolve("scripts/compare-inventory.ts"),
        "ollama",model,"lm-studio",model,...ports,...flags,...(name?["--run","--out",name]:[])],
        {cwd,env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")},timeout:30000},
        (error,stdout,stderr)=>done({code:error?.code??0,stdout,stderr}));
    });
  }
  const preview=await run();
  assert.equal(preview.code,0,preview.stderr);
  const plan=JSON.parse(preview.stdout).identity;
  assert.equal(plan.suffix,"-identity.json");
  assert.doesNotMatch(preview.stdout,/private-model|127\.0\.0\.1/);
  assert.equal(calls,0);
  assert.deepEqual(readdirSync(cwd),[]);
  writeFileSync(join(cwd,"inventory-used-identity.json"),"untouched");
  assert.equal((await run("inventory-used.json")).code,2);
  assert.equal(calls,0);
  assert.deepEqual(readdirSync(cwd),["inventory-used-identity.json"]);
  assert.equal(read("inventory-used-identity.json"),"untouched");

  assert.equal((await run("inventory-legacy.json",[])).code,0);
  assert.equal(ps,0);
  assert.ok(!readdirSync(cwd).includes("inventory-legacy-identity.json"));
  const first=await run("inventory-first.json");
  assert.equal(first.code,0,first.stderr);
  assert.equal(ps,1+6*2);
  const bytes=read("inventory-first.json"),report=parseStock(bytes),raw=read("inventory-first-identity.json");
  assert.match(bytes,/secret-answer/);
  assert.doesNotMatch(raw+first.stderr,/private-model|weights|secret-answer|private-data|127\.0\.0\.1/);
  if(process.platform!=="win32")assert.equal(statSync(join(cwd,"inventory-first-identity.json")).mode&0o077,0);
  const identity=parseStockIdentity(raw);
  assert.equal(bindingIssue(identity,report,hash(bytes)),null);
  assert.equal(bindingIssue(identity,report,hash(bytes.trimEnd())),"source");
  assert.deepEqual(plan.fields.sort(),Object.keys(identity.A).sort());
  assert.equal(identity.A.modelHash,identity.B.modelHash);
  assert.equal(identity.A.modelHash,hash(model));
  assert.deepEqual(identity.A,{modelHash:hash(model),service:"ollama",catalog:d1,resident:d1,reply:d1,
    quantizationHash:hash("q8_0"),variantHash:null,maxContext:32768,loadedContext:8192});
  assert.deepEqual(identity.B,{modelHash:hash(model),service:"lm-studio",catalog:null,resident:null,reply:null,
    quantizationHash:null,variantHash:hash("/private/weights"),maxContext:null,loadedContext:2048});

  const second=await run("inventory-again.json",["--identity","--retry","3","--source",identity.source]);
  assert.equal(second.code,0,second.stderr);
  const retry=read("inventory-again.json"),linked=parseStockIdentity(read("inventory-again-identity.json"));
  assert.equal(parseRetry(retry).source,identity.source);
  assert.equal(linked.source,hash(retry));
  assert.notEqual(linked.source,identity.source);

  state="partial";
  const interrupted=await run("inventory-partial.json");
  assert.equal(interrupted.code,1);
  const partial=read("inventory-partial.json"),prefix=parseStock(partial);
  assert.equal(prefix.stop,"service");
  assert.equal(prefix.A.rows.length,1);
  assert.equal(prefix.B.rows.length,0);
  const saved=parseStockIdentity(read("inventory-partial-identity.json"));
  assert.equal(bindingIssue(saved,prefix,hash(partial)),null);
  assert.equal(saved.A.reply,d1);
  assert.equal(saved.B.reply,null);

  for(state of ["remote","swapped","drift"]){
    const stopped=await run("inventory-"+state+".json");
    assert.equal(stopped.code,1,stopped.stderr);
    assert.match(stopped.stderr,/"identitySaved":false/);
    const report=parseStock(read("inventory-"+state+".json"));
    assert.equal(report.stop,"identity");
    assert.equal(generated.A+generated.B,state==="remote"?0:state==="swapped"?6:12);
    assert.equal(report.A.rows.length,state==="remote"?0:state==="swapped"?5:6);
    assert.equal(report.B.rows.length,state==="drift"?5:0);
    assert.ok(!readdirSync(cwd).includes("inventory-"+state+"-identity.json"));
  }
});
