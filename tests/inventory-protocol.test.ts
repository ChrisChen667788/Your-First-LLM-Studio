import assert from "node:assert/strict";
import http from "node:http";
import {syncBuiltinESMExports} from "node:module";
import {Readable} from "node:stream";
import test,{type TestContext} from "node:test";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {inventoryArgs,inventoryClient,StockProtocol} from "../scripts/inventory-protocol";

const model="alias";
const content='{"sku":"0032","units":9}';
const candidate={index:0,finish_reason:"stop",message:{role:"assistant",content}};
const reply={model,choices:[candidate]};
const catalog={data:[{id:model}]};
const native={type:"llm",key:model};
const signal=new AbortController().signal;

// Replace the socket boundary only. Exercise the real catalog, response decoder,
// identity checks and classification without opening any network connections.
function mockService(t:TestContext){
  const endpoints=new Map<string,unknown>([
    ["/v1/models",catalog],["/api/v1/models",{models:[native]}],["/v1/chat/completions",reply],
  ]);
  let posts=0,status=200;
  const mock=t.mock.method(http,"request",(options:http.RequestOptions,done:(res:Readable)=>void)=>({
    once(){},
    end(){
      const path=options.path!;
      assert.equal(options.hostname,"127.0.0.1");
      assert.ok(endpoints.has(path));
      if(options.method==="POST")posts++;
      const body=Readable.from([Buffer.from(JSON.stringify(endpoints.get(path)))]);
      done(Object.assign(body,{statusCode:status,headers:{"content-type":"application/json"}}));
    },
  }));
  syncBuiltinESMExports();
  t.after(()=>{mock.mock.restore();syncBuiltinESMExports();});
  function client(service="vllm"){
    return inventoryClient(inventoryArgs([service,model,"vllm","other"]).A,"schema");
  }
  return {
    client,posts:()=>posts,httpStatus:(n:number)=>{status=n;},
    catalog:(body:unknown)=>endpoints.set("/v1/models",body),
    native:(...models:unknown[])=>endpoints.set("/api/v1/models",{models}),
    reply:(fields:object)=>endpoints.set("/v1/chat/completions",{...reply,...fields}),
  };
}

test("inventory refuses a self comparison but allows separate models or ports",()=>{
  const args=["vllm",model,"vllm",model];
  assert.throws(()=>inventoryArgs(args));
  assert.throws(()=>inventoryArgs([...args,"--port-b","08000"]));
  assert.equal(inventoryArgs([...args,"--port-b","8001"]).B.port,8001);
  assert.equal(inventoryArgs(["vllm",model,"vllm","other"]).B.model,"other");
});

test("cold catalog pins every newly observed LM Studio field before further POSTs",async t=>{
  const api=mockService(t);
  const loaded=(context:number)=>[{id:model,config:{context_length:context}}];
  const fields=[
    [{selected_variant:"small"},{selected_variant:"large"}],
    [{loaded_instances:loaded(1024)},{loaded_instances:loaded(2048)}],
    [{size_bytes:123},{size_bytes:456}],
    [{max_context_length:2048},{max_context_length:4096}],
    [{params_string:"1B"},{params_string:"2B"}],
    [{quantization:{name:"Q4_0"}},{quantization:{name:"Q8_0"}}],
  ];
  for(const [initial,changed] of fields)for(const next of [changed,{}]){
    const client=api.client("lm-studio");
    api.native(native);
    await client.check(signal);
    api.native({...native,...initial});
    await client.check(signal);
    api.native({...native,...next});
    await assert.rejects(client.ask(1,signal),EndpointRefreshConflict);
  }
  assert.equal(api.posts(),0);
});

test("late revision, quantization and repository pins survive normalized forms and reject loss",async t=>{
  const api=mockService(t);
  const pins={base_repository:"studio/one",artifact_revision:"abcdef01",quantization:"Q4_0"};
  for(const change of [{base_repository:"studio/two"},{base_repository:null},{artifact_revision:null},
    {quantization:null},{artifact_revision:"aabbccdd"},{quantization:"Q5_0"}]){
    const client=api.client();
    api.catalog(catalog);
    await client.check(signal);
    api.catalog({data:[{id:model,...pins}]});
    await client.check(signal);
    api.catalog({data:[{id:model,...pins,artifact_revision:"sha256:ABCDEF01",quantization:"q4_0"}]});
    await client.check(signal);
    api.catalog({data:[{id:model,...pins,...change}]});
    await assert.rejects(client.ask(1,signal),EndpointRefreshConflict);
  }
  assert.equal(api.posts(),0);
});

test("generation evidence may be absent on the other channel but cannot drift or disappear",async t=>{
  const api=mockService(t);
  const pins={artifact_revision:"abcdef01",quantization:"Q4_0"};
  for(const change of [{quantization:null},{artifact_revision:null},{quantization:"Q8"},{artifact_revision:"abcdef02"}]){
    const client=api.client();
    api.reply({});
    assert.equal((await client.ask(1,signal)).status,"complete");
    api.reply(pins);
    assert.equal((await client.ask(2,signal)).status,"complete");
    api.reply({...pins,...change});
    await assert.rejects(client.ask(3,signal),EndpointRefreshConflict);
  }
  api.catalog({data:[{id:model,...pins}]});
  api.reply({});
  const client=api.client();
  assert.equal((await client.ask(1,signal)).status,"complete");
  api.reply({quantization:"Q8"});
  await assert.rejects(client.ask(2,signal),EndpointRefreshConflict);
});

test("ambiguous and remote catalogs invalidate identity, HTTP failure stays a service failure",async t=>{
  const api=mockService(t);
  for(const body of [{data:[{id:model,quantization:"Q4"},{id:model,quantization:"Q8"}]},
    {...catalog,remote:true},{data:[{id:model,cloud:true}]}]){
    api.catalog(body);
    await assert.rejects(api.client().ask(1,signal),EndpointRefreshConflict);
  }
  api.catalog(catalog);
  api.native(native,native);
  await assert.rejects(api.client("lm-studio").ask(1,signal),EndpointRefreshConflict);
  api.httpStatus(503);
  await assert.rejects(api.client().ask(1,signal),err=>err instanceof Error && !(err instanceof EndpointRefreshConflict));
  assert.equal(api.posts(),0);
});

test("explicit remote reply declarations override a matching alias and valid content",async t=>{
  const api=mockService(t);
  for(const fields of [{remote_host:"example.invalid"},{cloud:true},{details:{remote:true}},
      {measurement:{remote_model:"remote-id"}},{choices:[{...candidate,remoteHost:"example.invalid"}]}]){
    api.reply(fields);
    await assert.rejects(api.client().ask(1,signal),EndpointRefreshConflict);
  }
  const output='{"cloud":true,"truncated":true}';
  api.reply({cloud:false,choices:[{...candidate,message:{role:"assistant",content:output}}]});
  const row=await api.client().ask(1,signal);
  assert.equal(row.status,"complete");
  assert.equal(row.output,output);
});

test("truncation signals remove answer text even on a well-formed stop",async t=>{
  const api=mockService(t);
  for(const fields of [{input_truncated:true},{truncated:true},{measurement:{input_truncated:true}},
      {measurement:{truncated:true}},{choices:[{...candidate,truncated:true}]}]){
    api.reply(fields);
    const row=await api.client().ask(1,signal);
    assert.equal(row.status,"truncated");
    assert.ok(!("output" in row));
  }
  api.reply({input_truncated:"true"});
  await assert.rejects(api.client().ask(1,signal),StockProtocol);
  api.reply({truncated:false,filtered:true});
  assert.equal((await api.client().ask(1,signal)).status,"filtered");
});
