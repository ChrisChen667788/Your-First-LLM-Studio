import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, {type TestContext} from "node:test";
import { deviceLauncher } from "@/features/benchmark/device-launch";
import type { DiagnosticDependencies } from "@/features/benchmark/stock-diagnostic-launch";
import { choiceLifetime } from "@/features/benchmark/trial-profile";
import type { CatalogObservation } from "@/features/runtime/user-managed-catalog";
import { InventoryConflict } from "@/scripts/inventory-conflict";
import { diagnosticSchema } from "@/features/benchmark/stock-diagnostic";
import { modelRow, selection, testRead, trialRequest } from "./fixtures/trial-api";

type Pair = {A:{id:string;label:string}[];B:{id:string;label:string}[];ttlMs:number};
const normal=()=>({level:"normal",sensor:"darwin-vm"}) as const;
const catalog=(a="lm-studio",b="ollama")=>trialRequest("diagnose-catalog","",{"x-diagnose-a":a,"x-diagnose-b":b});
const start=(pair:Pair,id=randomUUID(),extra:Record<string,string>={})=>trialRequest("diagnose-start",id,{
  "x-device-confirm":"local-diagnostic","x-diagnose-a":pair.A[0].id,"x-diagnose-b":pair.B[0].id,
  "x-diagnose-slot":"3","x-diagnose-mode":"schema","x-diagnose-order":"BA","x-diagnose-template":"compact",
  "x-diagnose-budget":"180000","x-diagnose-timeout":"60000",...extra,
});
const ollama=modelRow();
const studio={type:"llm",key:"private-family",loaded_instances:[
  {id:"private-loaded",config:{context_length:4096}}, {id:"private-not-routable"}]};
function samples(service:string):CatalogObservation{
  const native=service==="lm-studio"?[studio]:service==="ollama"?[ollama,modelRow("private:cloud"),{...modelRow("hidden:chat"),remote:true}]:[];
  const available=service==="lm-studio"?["private-loaded","private-family"]:
    service==="ollama"?[ollama.model,"private:cloud","hidden:chat"]:["local/ready","/private/path","not-vllm"];
  return {native,compatible:available.map(id=>({id,owned_by:id==="not-vllm"?"other":"vllm"})),available,serviceVersion:null};
}
const read:NonNullable<DiagnosticDependencies["read"]>=async(url,service,signal,transport,inspect)=>{
  const port=service==="ollama"?11434:service==="lm-studio"?1234:8000;
  assert.equal(url,"http://127.0.0.1:"+port+"/v1");
  assert.equal(typeof transport,"function");
  assert.ok(!signal?.aborted);
  const snapshot=samples(service);
  inspect?.(snapshot);
  return {models:[...snapshot.available]};
};
function enable(t:TestContext){
  const names=["FIRST_LLM_DEVICE_CHECK","FIRST_LLM_WEB_HOST","FIRST_LLM_OPERATOR_TOKEN"];
  for(const key of names){
    const prev=process.env[key];
    t.after(()=>{if(prev===undefined)delete process.env[key];else process.env[key]=prev;});
  }
  process.env.FIRST_LLM_DEVICE_CHECK="1";
  process.env.FIRST_LLM_WEB_HOST="127.0.0.1";
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
}

test("only selected local inventory targets run, once and in original order, with a redacted result",async t=>{
  enable(t);
  let reads=0,runs=0;
  const handler=deviceLauncher(undefined,normal,testRead,Date.now,{
    read:async(...args)=>{reads++;return read(...args);},
    run:async(opts,report,queue,slots,signal,pin)=>{
      runs++;
      assert.deepEqual(queue,["B","A"]);
      assert.deepEqual(slots,[3]);
      assert.equal(report.schema,diagnosticSchema);
      assert.equal(report.order,"BA");
      assert.equal(opts.A.model,"private-family");
      assert.equal(opts.A.instance,"private-loaded");
      assert.equal(opts.B.model,ollama.name);
      assert.equal(opts.B.settings?.preset,"compact");
      assert.equal(opts.observe&&opts.explain&&opts.extended,true);
      assert.equal(opts.out,undefined);
      assert.ok(signal&&!signal.aborted&&pin);
      pin("A",samples("lm-studio"));pin("B",samples("ollama"));
      assert.throws(()=>pin("A",{...samples("lm-studio"),native:[{...studio,loaded_instances:[{id:"private-loaded",config:{context_length:8192}}]}]}),InventoryConflict);
      assert.throws(()=>pin("B",{...samples("ollama"),native:[{...ollama,digest:"b".repeat(64)}]}),InventoryConflict);
      report.A.rows.push({slot:3,status:"complete",ms:20,output:'{"sku":"private-value","units":21}'});
      report.B.rows.push({slot:3,status:"format",ms:15});
      const lane=(format:"json"|"incomplete")=>({maxContext:null,loadedContext:null,expectedContext:null,preflightMs:1,
        rows:[{slot:3,requestMs:1,beforeMs:0,afterMs:0,cachedTokens:null,cacheInvalid:false,promptTokens:null,
          inputTruncated:null,reply:{body:"text" as const,finish:"stop" as const,format}}]});
      return {observed:{A:lane("json"),B:lane("incomplete")}};
    }
  });
  for(const req of [catalog("https://example.invalid"),catalog("vllm","other")])assert.equal((await handler(req)).status,400);
  const remote=catalog();
  remote.headers.set("origin","http://example.invalid");
  assert.equal((await handler(remote)).status,403);
  assert.equal((await handler(trialRequest("diagnose-catalog","",{},"{}"))).status,403);
  assert.equal(reads,0);
  const response=await handler(catalog());
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  const pair:Pair=await response.json();
  assert.deepEqual(pair.A.map(x=>x.label),["private-loaded"]);
  assert.deepEqual(pair.B.map(x=>x.label),[ollama.name]);
  assert.equal(pair.ttlMs,choiceLifetime);
  assert.equal(reads,2);
  assert.equal(runs,0);
  for(const [key,value] of [["x-device-confirm",""],["x-diagnose-a","private-family"],["x-diagnose-port","1234"],
    ["x-diagnose-slot","2,3"],["x-diagnose-slot","03"],["x-diagnose-slot","7"],["x-diagnose-mode","unknown"],
    ["x-diagnose-budget","1800001"],["x-diagnose-order","AA"],["x-diagnose-timeout","0"],["x-diagnose-template","my private text"]]){
    assert.equal((await handler(start(pair,randomUUID(),{[key]:value}))).status,400,key);
  }
  const second:Pair=await (await handler(catalog("vllm","vllm"))).json();
  assert.equal(reads,3);
  assert.deepEqual(second.A.map(x=>x.label),["local/ready"]);
  assert.notEqual(second.A[0].id,second.B[0].id);
  assert.equal((await handler(start(second))).status,400);
  assert.equal((await handler(start(pair,randomUUID(),{"x-diagnose-b":second.B[0].id}))).status,409);
  assert.equal(runs,0);
  const id=randomUUID();
  const result=await handler(start(pair,id));
  assert.equal(result.status,200);
  const text=await result.text();
  assert.doesNotMatch(text,/private-|qwen|4096|127\.0\.0\.1|digest|output|1134/);
  const summary=JSON.parse(text).result;
  assert.equal(summary.slot,3);
  assert.equal(summary.A.fields.sku,"value");
  assert.equal(summary.B.reply.format,"incomplete");
  assert.equal((await handler(start(pair))).status,409);
  assert.equal((await handler(start(await (await handler(catalog())).json(),id))).status,409);
  assert.equal(runs,1);
});

test("stale choices, stops before dispatch and pressure cannot trigger generation",async t=>{
  enable(t);
  let now=0,runs=0;
  const handler=deviceLauncher(undefined,()=>({...normal(),level:"warning"}),testRead,()=>now,{
    read, run:async()=>{runs++;throw Error("not reached");}
  });
  const stale=await (await handler(catalog())).json();
  now+=choiceLifetime;
  assert.equal((await handler(start(stale))).status,409);
  const pair=await (await handler(catalog())).json();
  const id=randomUUID();
  await handler(trialRequest("stop",id));
  assert.equal((await handler(start(pair,id))).status,409);
  assert.equal((await handler(start(pair))).status,412);
  assert.equal((await handler(start(pair))).status,409);
  assert.equal(runs,0);
});

test("the shared lock spans cancellation and draining, in both directions",async t=>{
  enable(t);
  const started=Promise.withResolvers<void>(),cancelled=Promise.withResolvers<void>(),settle=Promise.withResolvers<void>();
  const legacyStarted=Promise.withResolvers<void>(),legacyEnd=Promise.withResolvers<void>();
  const handler=deviceLauncher(async()=>{
    legacyStarted.resolve();
    await legacyEnd.promise;
    throw Error("legacy test stopped");
  },normal,testRead,Date.now,{
    read, run:async(_opts,_report,_queue,_slots,signal)=>{
      started.resolve();
      signal!.addEventListener("abort",()=>cancelled.resolve(),{once:true});
      await settle.promise;
      return {observed:undefined};
    }
  });
  const pair:Pair=await (await handler(catalog())).json();
  const id=randomUUID();
  const active=handler(start(pair,id));
  await started.promise;
  assert.equal((await handler(trialRequest("catalog"))).status,409);
  assert.equal((await handler(catalog())).status,409);
  await handler(trialRequest("stop",id));
  await cancelled.promise;
  assert.equal((await handler(trialRequest("catalog"))).status,409);
  settle.resolve();
  assert.deepEqual(await (await active).json(),{reason:"cancelled"});
  const next:Pair=await (await handler(catalog())).json();
  const {options}=await (await handler(trialRequest("catalog"))).json();
  const {ticket}=await (await handler(trialRequest("prepare","",selection(options[0].id)))).json();
  const old=handler(trialRequest("start",ticket));
  await legacyStarted.promise;
  assert.deepEqual(await (await handler(start(next))).json(),{reason:"busy"});
  legacyEnd.resolve();
  assert.equal((await old).status,503);
});

test("a live interruption returns its phase as counts without the private failure detail",async t=>{
  enable(t);
  const handler=deviceLauncher(undefined,normal,testRead,Date.now,{read,
    run:async(_options,report)=>{
      report.stop="timeout";
      return {observed:undefined,failure:{
        side:"B",slot:3,stop:"timeout",phase:"transport",delivery:"unknown",reason:null,
      }};
    },
  });
  const pair:Pair=await (await handler(catalog())).json();
  const response=await handler(start(pair));
  assert.equal(response.status,200);
  const {result,counts}=await response.json();
  assert.equal(result.stop,"timeout");
  assert.equal(counts.planned,2);
  assert.equal(counts.stops.transport,1);
  assert.equal(counts.stops.unknown,0);
  assert.doesNotMatch(JSON.stringify(counts),/model|slot|service|source|private|reason|side|delivery/);
});
