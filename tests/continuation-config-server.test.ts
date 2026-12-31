import test from "node:test";
import assert from "node:assert/strict";
import {continuationService,localAnswer,localOption} from "@/features/agent/continuation-config-server";
import type {TrialRead} from "@/features/benchmark/trial-catalog";

const target={name:"studio:1b",digest:"a".repeat(64),bytes:123,quantization:"Q4",version:"0.10.0"};
const run={action:"run",model:target.name,fingerprint:localOption(target).fingerprint,reserve:128,
 input:[{role:"user",content:"fixture only"}]};
const response={model:target.name,done:true,done_reason:"stop",message:{role:"assistant",content:"observed"}};
const headers={host:"127.0.0.1:3745",origin:"http://127.0.0.1:3745","sec-fetch-site":"same-origin",
  "content-type":"application/json","x-studio-lab":"continuation"};
function post(value:unknown,overrides?:Record<string,string>,signal?:AbortSignal){
  return new Request(headers.origin+"/api/agent/continuation",{method:"POST",headers:{...headers,...overrides},
  body:typeof value==="string"?value:JSON.stringify(value),signal});
}
function setup(){
  const history:string[]=[];
  const state={cloud:false,changed:false,hidden:false,invalid:false,changedAfter:false,aborted:false,denyFile:false};
  const read:TrialRead=async path=>{
    history.push(path);
    const details={format:"gguf",quantization_level:target.quantization};
    if(path==="/api/version")return {version:target.version};
    if(path==="/api/tags")return {models:[{name:target.name,details,size:target.bytes,digest:state.changed?"b".repeat(64):target.digest}]};
    return {details,template:"fixture",capabilities:["completion"],remote_host:state.cloud?"cloud":null,
      system:state.hidden?"unobserved instruction":""};
  };
  const service=continuationService({allow:()=>true,read,
    async files(model,digest){
      assert.equal(model,target.name);
      assert.equal(digest,target.digest);
      history.push("verify");
      if(state.denyFile)throw Error("unverified artifact");
    },
    async generate(payload){
      history.push("generate");
      assert.deepEqual(payload,{model:target.name,messages:run.input,stream:false,think:false,
        options:{temperature:0,num_predict:128,num_ctx:4096}});
      if(state.changedAfter)state.changed=true;
      if(state.aborted)throw Error("private: fixture only");
      return state.invalid?{...response,remote:true}:response;
    }
  });
  return {service,history,state};
}

test("24 · same-origin, enabled operator scope only, no proxy forwarding",async()=>{
 const keys=["FIRST_LLM_WEB_HOST","FIRST_LLM_DEVICE_CHECK","FIRST_LLM_OPERATOR_TOKEN"];
 const previous=keys.map(k=>process.env[k]);
 const service=continuationService();
 try{
   process.env.FIRST_LLM_WEB_HOST="127.0.0.1";
   process.env.FIRST_LLM_DEVICE_CHECK="1";
   delete process.env.FIRST_LLM_OPERATOR_TOKEN;
   for(const [k,v] of [["origin","http://localhost"],["sec-fetch-site","cross-site"],["x-studio-lab","x"],
     ["x-forwarded-host","proxy"],["x-forwarded-for","203.0.113.11"],["content-type","text/plain"]]){
     // Invalid payload also prevents a real catalog read in case a guard breaks.
     assert.equal((await service(post({}, {[k]:v}))).status,403);
   }
   process.env.FIRST_LLM_DEVICE_CHECK="0";
   assert.equal((await service(post({}))).status,403);
 }finally{keys.forEach((k,i)=>{if(previous[i]===undefined)delete process.env[k];else process.env[k]=previous[i]});}
});

test("24 · catalog does not generate, controlled input sends once, verifies before and after",async()=>{
  const {service,history}=setup();
  const options=await service(post({action:"catalog"}));
  assert.deepEqual(await options.json(),{models:[localOption(target)]});
  assert.deepEqual(history,["/api/tags","/api/version"]);
  const res=await service(post(run));
  assert.equal(res.status,200);
  assert.match(res.headers.get("cache-control")??"",/no-store/);
  assert.deepEqual(await res.json(),{text:"observed",truncated:false});
  assert.deepEqual(history.filter(v=>!["/api/tags","/api/version"].includes(v)),["verify","/api/show","generate","/api/show"]);
});

test("24 · untrusted config, duplicate keys and forbidden roles never reach model discovery",async()=>{
 const {service,history}=setup();
 for(const data of [{...run,endpoint:"none"},{...run,tools:[]},{...run,reserve:512},{...run,model:"x:cloud"},
   {...run,input:[...run.input,{role:"tool",content:"receipt"}]},
   {...run,input:[{role:"user",content:"文".repeat(2200)}]},
   '{"action":"catalog","action":"catalog"}']){
   assert.equal((await service(post(data))).status,400);
 }
 assert.deepEqual(history,[]);
});
test("24 · cancellation, stale identity, missing bytes, remote flag or hidden preset prevent generation",async()=>{
  for(const flag of ["cloud","changed","denyFile","hidden"] as const){
    const {service,history,state}=setup();
    state[flag]=true;
    assert.ok(!(await service(post(run))).ok);
    assert.ok(!history.includes("generate"));
  }
  const {service,history}=setup();
  assert.ok(!(await service(post(run,{},AbortSignal.abort()))).ok);
  assert.equal(history.length,0);
});
test("24 · interrupted, remote and postflight-changed results stop without retry or leaked data",async()=>{
  for(const flag of ["invalid","changedAfter","aborted"] as const){
    const {service,history,state}=setup();
    state[flag]=true;
    const res=await service(post(run));
    assert.equal(res.status,503);
    assert.deepEqual(await res.json(),{enabled:false});
    assert.equal(history.filter(x=>x==="generate").length,1);
  }
});
test("24 · explicit length completion, hidden reasoning, tool calls and misbound replies",()=>{
 assert.equal(localAnswer({...response,done_reason:"length"},target.name).truncated,true);
 for(const wrong of [{model:"elsewhere"},{done:false},{prompt_eval_count:4100},{message:{...response.message,tool_calls:[{}]}},
   {message:{...response.message,thinking:"internal"}}]){
   assert.throws(()=>localAnswer({...response,...wrong},target.name));
 }
});
