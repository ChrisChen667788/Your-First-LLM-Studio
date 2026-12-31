import assert from "node:assert/strict";
import {once} from "node:events";
import {createServer,type ServerResponse} from "node:http";
import type {AddressInfo} from "node:net";
import test,{type TestContext} from "node:test";
import {stockTasks} from "../features/benchmark/inventory";
import type {IdentityReason} from "../features/benchmark/stock-failure";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {inventoryConflictReason} from "../scripts/inventory-conflict";
import {inventoryArgs,inventoryClient} from "../scripts/inventory-protocol";
import {StudioSelectionConflict} from "../scripts/inventory-studio";

const model="private-model",signal=new AbortController().signal;
const answer={model,choices:[{index:0,finish_reason:"stop",message:{role:"assistant",content:'{"sku":"0000","units":0}'}}]};
const provider=(reason:IdentityReason)=>(error:unknown)=>{
  assert.ok(error instanceof EndpointRefreshConflict);
  assert.equal(inventoryConflictReason(error),reason);
  assert.doesNotMatch(error.message,/private-|0000/);
  return true;
};
const fault=(error:unknown)=>error instanceof Error&&!(error instanceof EndpointRefreshConflict);

async function fixture(t:TestContext){
  const calls:string[]=[];
  const responses=new Map<string,unknown>([
    ["/v1/models",{data:[{id:model}]}],
    ["/v1/chat/completions",answer],
    ["/api/version",{version:"1.0"}],
    ["/version",{version:"1.0"}],
  ]);
  const server=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];
    for await(const part of req)chunks.push(part);
    if(req.method==="POST")calls.push(Buffer.concat(chunks).toString());
    const body=responses.get(req.url!);
    if(typeof body==="function")return body(res);
    res.writeHead(body?200:404,{"content-type":"application/json"});
    res.end(JSON.stringify(body));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const port=String((server.address() as AddressInfo).port);
  const make=(service="vllm",...args:string[])=>inventoryClient(inventoryArgs([
    service,model,"vllm","other","--port-a",port,"--identity-v2",...args,
  ]).A,"schema");
  return {calls,responses,make};
}

test("failed requests distinguish preflight, no response, partial body and complete unscored response",async t=>{
  const {responses,make}=await fixture(t);
  const client=make();
  const state=()=>[client.phase(),client.delivery()];
  await client.ask(1,signal);
  assert.deepEqual(state(),["after-response","body"]);
  const disconnected=(res:ServerResponse)=>res.destroy();
  const partial=(res:ServerResponse)=>{
    res.writeHead(200,{"content-length":200});
    res.write('{"model":',()=>res.socket?.end());
  };
  const blocked=(res:ServerResponse)=>res.writeHead(302,{location:"/v1/models"}).end();
  responses.set("/version",disconnected);
  await assert.rejects(client.ask(2,signal),fault);
  assert.deepEqual(state(),["before-request","not-sent"]);
  responses.set("/version",{version:"1.0"});
  for(const response of [disconnected,partial,blocked]){
    responses.set("/v1/chat/completions",response);
    await assert.rejects(client.ask(2,signal),fault);
    assert.deepEqual(state(),response===disconnected?["transport","unknown"]:["response","headers"]);
  }
  responses.set("/v1/chat/completions",{...answer,model:"private-other"});
  await assert.rejects(client.ask(2,signal),provider("reply-model"));
  assert.deepEqual(state(),["response","body"]);
  responses.set("/v1/models",partial);
  await assert.rejects(client.check(signal),fault);
  assert.deepEqual(state(),["catalog","not-sent"]);
  assert.equal(inventoryConflictReason({reason:"remote"}),"identity-unknown");
});

test("compatible catalog, version, remote declaration and response pins give separate causes",async t=>{
  const {calls,responses,make}=await fixture(t);
  const client=make("vllm","--alias-a","private-allowed");
  const original={id:model,artifact_revision:"private-1"};
  responses.set("/v1/models",{data:[original,{id:"other",name:model,remote:true}]});
  await client.check(signal);
  for(const [data,reason] of [
    [[],"catalog-missing"],[[{}],"catalog-invalid"],
    [[{...original,artifact_revision:"private-2"}],"catalog-changed"],
    [[{...original,remote:true}],"remote"],
  ] as const){
    responses.set("/v1/models",{data});
    await assert.rejects(client.ask(1,signal),provider(reason));
  }
  responses.set("/v1/models",{data:[original]});
  const pinned=make();
  await pinned.check(signal);
  responses.set("/version",{version:"1.1"});
  await assert.rejects(pinned.ask(1,signal),provider("service-version"));
  responses.set("/version",(res:ServerResponse)=>res.end("bad version"));
  await assert.rejects(pinned.ask(1,signal),provider("service-version"));
  assert.equal(calls.length,0);
  responses.set("/version",{version:"1.0"});
  responses.set("/v1/chat/completions",{...answer,model:"private-allowed",artifact_revision:"private-2"});
  await assert.rejects(client.ask(1,signal),provider("reply-evidence"));
  responses.set("/v1/chat/completions",{...answer,model:"private-other"});
  await assert.rejects(client.ask(1,signal),provider("reply-model"));
  responses.set("/v1/chat/completions",{...answer,remote:true});
  await assert.rejects(client.ask(1,signal),provider("remote"));
});

test("a selected instance vanishing after generation differs from ambiguous initial selection",async t=>{
  const {calls,responses,make}=await fixture(t);
  const first={id:"one"},second={id:"two"};
  responses.set("/v1/models",{data:[{id:model},first,second]});
  responses.set("/v1/chat/completions",{...answer,model:first.id});
  responses.set("/api/v1/models",(res:ServerResponse)=>res.end(JSON.stringify({
    models:[{type:"llm",key:model,loaded_instances:calls.length?[second]:[first,second]}],
  })));
  await assert.rejects(make("lm-studio").check(signal),provider("instance-selection"));
  const client=make("lm-studio","--instance-a","one");
  await assert.rejects(client.ask(1,signal),err=>err instanceof StudioSelectionConflict&&provider("instance-changed")(err));
  assert.equal(client.phase(),"after-response");
  assert.equal(client.delivery(),"body");
  assert.equal(calls.length,1);
});

test("residency disagreement and malformed observations block the request, missing observations stay unknown",async t=>{
  const {calls,responses,make}=await fixture(t);
  const entry={model,digest:"a".repeat(64)};
  responses.set("/api/tags",{models:[entry]});
  responses.set("/api/ps",{models:[]});
  const client=make("ollama");
  await client.check(signal);
  assert.equal(client.snapshot?.(0).resident,null);
  responses.set("/api/ps",{models:[entry,entry]});
  await assert.rejects(client.ask(1,signal),provider("resident-invalid"));
  responses.set("/api/ps",{models:[{...entry,digest:"b".repeat(64)}]});
  await assert.rejects(client.ask(1,signal),provider("resident-changed"));
  assert.equal(calls.length,0);
});

test("manual warmup uses its own unscored input and cannot be combined with runs or retry files",async t=>{
  const base=["vllm",model,"ollama","other","--warmup-only"];
  assert.throws(()=>inventoryArgs(base));
  base.push("--identity-v2");
  assert.equal(inventoryArgs(base).warmupOnly,true);
  for(const flags of [["--load-timing"],["--run","--out","inventory-test.json"],
    ["--retry","1","--source","f".repeat(64)],["--list-instances"],["--warmup-only"]]){
    assert.throws(()=>inventoryArgs([...base,...flags]));
  }
  const {calls,make}=await fixture(t);
  const client=make("vllm","--max-tokens","88","--warmup-only");
  const row=await client.warmup(signal);
  assert.equal(row.slot,0);
  assert.equal(client.phase(),"after-response");
  assert.equal(calls.length,1);
  const req=JSON.parse(calls[0]);
  assert.equal(req.max_tokens,88);
  assert.equal(req.response_format.type,"json_schema");
  assert.match(req.messages[1].content,/0000/);
  assert.equal(stockTasks.some(task=>req.messages[1].content.includes(task.question)),false);
});
