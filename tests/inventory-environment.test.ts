import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createServer,type IncomingMessage} from "node:http";
import {once} from "node:events";
import {execFile} from "node:child_process";
import {mkdtempSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import type {AddressInfo} from "node:net";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {inventoryArgs,inventoryClient} from "../scripts/inventory-protocol";
import {listStudioInstances} from "../scripts/inventory-studio";
import {fingerprint} from "../scripts/inventory-identity";
import {parseStockIdentity} from "../features/benchmark/stock-identity";
import {parseRetry} from "../features/benchmark/inventory-retry";

const signal=new AbortController().signal;
const names=["lm-studio","local-family","vllm","named-route"];
const flags=["--identity-v2","--instance-a","instance-two","--alias-b","shared-path"];
const retry=["--retry","1","--source","d".repeat(64)];
const first={id:"instance-one",config:{context_length:2048}};
const second={id:"instance-two",config:{context_length:4096}};
const key=names[1],id=names[3];
const answer=(model:string)=>({model,choices:[{index:0,finish_reason:"stop",
  message:{role:"assistant",content:'{"sku":"0032","units":9}'}}]});

async function loopback(t:TestContext,reply:(req:IncomingMessage,body:Record<string,unknown>)=>unknown){
  const server=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];
    for await(const chunk of req)chunks.push(chunk);
    const value=reply(req,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{});
    res.writeHead(value===undefined?404:200,{"content-type":"application/json"});
    res.end(JSON.stringify(value));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  return String((server.address() as AddressInfo).port);
}

test("instance routing, response aliases and fixed presets require explicit v2 recording",()=>{
  const valid=[...names,...flags];
  assert.equal(inventoryArgs(valid).A.instance,second.id);
  assert.equal(inventoryArgs(valid).B.alias,"shared-path");
  assert.throws(()=>inventoryArgs([...names,"--instance-a",first.id]));
  for(const placeholder of ["INSTANCE_A","INSTANCE_B","ALIAS_A","ALIAS_B"])
    assert.throws(()=>inventoryArgs([...names,"--identity-v2","--instance-a",placeholder]));
  for(const extra of [["--identity"],["--list-instances"],["--alias-a","other"],["--instance-b","other"],
    ["--template","user input"],["--max-tokens","1025"],["--top-p","0"],["--top-p","1.1"],
    ["--temperature","2.0001"],["--stop","private"],["--temperature","1e-3"]]){
    assert.throws(()=>inventoryArgs([...valid,...extra]));
  }
  for(const extra of [["--run","--out","inventory-a.json"],["--load-timing"],["--order","BA"]])
    assert.throws(()=>inventoryArgs([...names,"--list-instances",...extra]));
  const same=["lm-studio",key,"lm-studio",key,"--identity-v2","--instance-a",first.id];
  assert.doesNotThrow(()=>inventoryArgs([...same,"--instance-b",second.id]));
  assert.throws(()=>inventoryArgs([...same,"--instance-b",first.id]));
  assert.throws(()=>inventoryArgs(same));
});

test("LM Studio distinguishes a legacy catalog without instance metadata from an empty instance list",async t=>{
  const calls:string[]=[];
  let instances:unknown=undefined;
  const port=await loopback(t,req=>{
    calls.push(req.method+" "+req.url);
    if(req.url==="/v1/models")return {data:[{id:key}]};
    if(req.url==="/api/v1/models")return {models:[{type:"llm",key,max_context_length:8192,loaded_instances:instances}]};
  });
  const target=inventoryArgs([...names,"--port-a",port]).A;
  assert.deepEqual(await listStudioInstances(target,signal),{manual:true,maxContext:8192,choices:[]});
  instances=[];
  assert.deepEqual(await listStudioInstances(target,signal),{manual:false,maxContext:8192,choices:[]});
  instances={id:key};
  await assert.rejects(listStudioInstances(target,signal),EndpointRefreshConflict);
  assert.ok(calls.every(call=>call==="GET /v1/models"||call==="GET /api/v1/models"));
});

test("listing and choosing two LM Studio instances uses native IDs only if chat advertises them",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"studio-instances-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const sent:Record<string,unknown>[]=[];
  let calls=0;
  let drift=false;
  const port=await loopback(t,(req,body)=>{
    calls++;
    if(req.url==="/v1/models")return {data:[{id:key},{id:first.id},{id:second.id}]};
    if(req.url==="/api/v1/models")return {models:[{type:"llm",key,max_context_length:8192,
      loaded_instances:[...(drift&&sent.length>2?[]:[first]),second,{id:"not-routable"}],quantization:{name:"Q4"}}]};
    if(req.url==="/v1/chat/completions"){sent.push(body);return answer(String(body.model));}
  });
  const pair=["lm-studio",key,"lm-studio",key,"--port-a",port,"--port-b",port];
  const run=(args:string[])=>new Promise<{code:number|string;stdout:string;stderr:string}>(done=>{
    execFile(process.execPath,["--import",require.resolve("tsx"),resolve("scripts/compare-inventory.ts"),...args],
      {cwd,env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")},timeout:30000},
      (e,stdout,stderr)=>done({code:e?.code??0,stdout,stderr}));
  });
  const opts=[...pair,"--identity-v2","--instance-a",first.id,"--instance-b",second.id,
    "--temperature","0.4","--top-p","0.85","--max-tokens","112","--template","compact","--stop","paragraph",...retry];
  const preview=await run(opts);
  assert.equal(preview.code,0,preview.stderr);
  assert.doesNotMatch(preview.stdout,/instance-one|local-family/);
  assert.equal(calls,0);
  const listing=await run([...pair,"--list-instances"]);
  assert.equal(listing.code,0,listing.stderr);
  assert.deepEqual(JSON.parse(listing.stdout).A,{manual:false,maxContext:8192,choices:[
    {id:first.id,selectable:true,loadedContext:2048},{id:second.id,selectable:true,loadedContext:4096},
    {id:"not-routable",selectable:false,loadedContext:null}]});
  assert.deepEqual(readdirSync(cwd),[]);
  assert.equal(sent.length,0);
  const read=(file:string)=>readFileSync(join(cwd,file),"utf8");
  const legacy=inventoryClient(inventoryArgs([...names,"--port-a",port]).A,"schema");
  await assert.rejects(legacy.ask(1,signal),EndpointRefreshConflict);
  const sibling=inventoryClient(inventoryArgs(["lm-studio",first.id,"vllm","route",
    "--port-a",port,"--instance-a",second.id,"--identity-v2"]).A,"schema");
  await assert.rejects(sibling.ask(1,signal),EndpointRefreshConflict);
  const ambiguous=await run(["lm-studio",key,"lm-studio",first.id,"--identity-v2","--port-a",port,"--port-b",port,
    "--run","--out","inventory-multi.json"]);
  assert.equal(ambiguous.code,1);
  assert.match(ambiguous.stderr,/"firstFailure":\{"side":"A","slot":null,"phase":"catalog"/);
  assert.match(ambiguous.stderr,/--list-instances/);
  assert.equal(sent.length,0);
  assert.ok(!readdirSync(cwd).includes("inventory-multi-identity.json"));
  const ok=await run([...opts,"--run","--out","inventory-match.json"]);
  assert.equal(ok.code,0,ok.stderr);
  assert.deepEqual(sent.map(v=>v.model),[first.id,second.id]);
  const bytes=read("inventory-match.json"),raw=read("inventory-match-identity.json");
  assert.equal(parseRetry(bytes).source,retry[3]);
  assert.doesNotMatch(raw+ok.stderr,/instance-one|instance-two|local-family|Q4|0032/);
  const identity=parseStockIdentity(raw);
  assert.equal(identity.schema,"studio.stock-identity.v2");
  assert.equal(identity.source,fingerprint(bytes));
  assert.deepEqual(Object.keys(identity.A).sort(),JSON.parse(preview.stdout).identity.fields.sort());
  assert.equal(identity.A.modelHash,identity.B.modelHash);
  assert.equal(identity.A.instanceHash,fingerprint(first.id));
  assert.equal(identity.B.instanceHash,fingerprint(second.id));
  assert.equal(identity.B.replyModelHash,identity.B.instanceHash);
  assert.equal(identity.B.serviceVersionHash,null);
  assert.equal(identity.A.maxContext,8192);
  assert.equal(identity.A.loadedContext,2048);
  assert.doesNotMatch(ok.stderr,/firstFailure/);
  drift=true;
  const stopped=await run([...opts,"--run","--out","inventory-drift.json"]);
  assert.equal(stopped.code,1);
  assert.match(stopped.stderr,/"firstFailure":\{"side":"A","slot":1,"phase":"after-response"/);
  assert.doesNotMatch(stopped.stderr,/instance-one|instance-two|local-family|0032/);
  assert.equal(parseRetry(read("inventory-drift.json")).A.rows.length,0);
  assert.ok(!readdirSync(cwd).includes("inventory-drift-identity.json"));
  assert.equal(identity.B.loadedContext,4096);
  for(const [i,side] of [identity.A,identity.B].entries()){
    const request=sent[i];
    assert.equal(side.templateHash,fingerprint((request.messages as {content:string}[])[0].content));
    assert.equal(side.stopHash,fingerprint(JSON.stringify(request.stop)));
    assert.equal(side.temperature,request.temperature);
    assert.equal(side.maxTokens,request.max_tokens);
    assert.equal(side.topP,request.top_p);
  }
});

test("cold loading resamples the instance, rejects replacement after a reply and keeps missing instance data unknown",async t=>{
  let posts=0,mode="cold";
  const port=await loopback(t,req=>{
    if(req.url==="/v1/models")return {data:[{id:key},{id:first.id}]};
    if(req.url==="/api/v1/models"){
      const loaded=mode==="legacy"?undefined:mode==="cold"?(posts===0?[]:posts===1?[first]:[second]):
        mode==="remote"?[{...first,remote:true}]:mode==="duplicate"?[first,first]:[first,second];
      return {models:[{type:"llm",key,max_context_length:8192,loaded_instances:loaded}]};
    }
    if(req.url==="/v1/chat/completions"){posts++;return answer(key);}
  });
  function client(...extra:string[]){
    return inventoryClient(inventoryArgs([...names,"--port-a",port,"--identity-v2",...extra]).A,"schema");
  }
  const cold=client();
  await cold.check(signal);
  assert.equal(cold.instance?.(),null);
  assert.equal((await cold.ask(1,signal)).status,"complete");
  assert.equal(cold.instance?.(),first.id);
  assert.equal(cold.snapshot?.(1).loadedContext,2048);
  await assert.rejects(cold.ask(2,signal),EndpointRefreshConflict);
  assert.equal(posts,2);
  mode="legacy";
  const legacy=client();
  await legacy.ask(1,signal);
  assert.equal(legacy.instance?.(),null);
  assert.equal(legacy.snapshot?.(1).loadedContext,null);
  await assert.rejects(client("--instance-a",first.id).check(signal),EndpointRefreshConflict);
  for(mode of ["remote","duplicate","ambiguous"])
    await assert.rejects(client().ask(1,signal),EndpointRefreshConflict);
  await assert.rejects(client("--instance-a",second.id).ask(1,signal),EndpointRefreshConflict);
  assert.equal(posts,3);
});

test("compatible aliases require consent, never replace route identities and do not supply a revision or version",async t=>{
  let mode="unknown",echo="shared-path",version="0.11.0-dev.45";
  const port=await loopback(t,req=>{
    if(req.url==="/v1/models")return {data:[{id},{id:"other-route"}]};
    if(req.url==="/version")return mode==="unknown"?undefined:mode==="remote"?{version,cloud:true}:{version};
    if(req.url==="/v1/chat/completions")return {...answer(echo),artifact_revision:mode==="declared"?"release-A":undefined};
  });
  const make=(name:string,alias=true)=>inventoryClient(inventoryArgs([...names.slice(0,3),name,
    "--port-b",port,"--identity-v2",...(alias?["--alias-b","shared-path"]:[])]).B,"prompt");
  await assert.rejects(make(id,false).ask(1,signal),EndpointRefreshConflict);
  const left=make(id),right=make("other-route");
  for(const client of [left,right])await client.ask(1,signal);
  const data=(c:ReturnType<typeof make>)=>c.snapshot!(1) as Record<string,unknown>;
  assert.notEqual(data(left).modelHash,data(right).modelHash);
  assert.equal(data(left).replyModelHash,data(right).replyModelHash);
  assert.equal(data(left).revisionHash,null);
  assert.equal(data(left).serviceVersionHash,null);
  echo=id;
  await assert.rejects(left.ask(2,signal),EndpointRefreshConflict);
  mode="declared";
  const pinned=make(id);
  await pinned.ask(1,signal);
  assert.equal(data(pinned).serviceVersion,version);
  assert.equal(data(pinned).serviceVersionHash,fingerprint(version));
  assert.equal(data(pinned).revisionHash,fingerprint("release-A"));
  assert.equal(data(pinned).reply,null);
  version="0.11.1";
  await assert.rejects(pinned.ask(2,signal),EndpointRefreshConflict);
  version="/private/version";
  const unsafe=make(id);
  await unsafe.ask(1,signal);
  assert.equal(data(unsafe).serviceVersion,null);
  mode="remote";
  await assert.rejects(make(id).ask(1,signal),EndpointRefreshConflict);
});
