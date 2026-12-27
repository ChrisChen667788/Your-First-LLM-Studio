import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { privateLoopback } from "@/features/runtime/private-loopback";
import { loadEnvironmentSchema, serviceProbeSchema, parseServiceProbe, parseLoadEnvironment, describeReadings } from "@/features/benchmark/load-environment";
import { parseLocalLoad } from "@/features/benchmark/local-load-import";
import { residence, probeService } from "../scripts/load-environment";
import { planLoad } from "../scripts/local-load-plan";
import { loadFixture } from "./fixtures/local-load";

const digest="c".repeat(64), model="private-label:mini";
const selected={service:"ollama",model} as const;
const native={name:model,model,digest,details:{context_length:32768}};
const loaded={resident:"loaded",version:null,catalogLimit:32768,loadedContext:4096,others:0} as const;
const source="\ufeff"+JSON.stringify(loadFixture())+"\n";
const parsed=parseLocalLoad(source);
const sidecar={schema:loadEnvironmentSchema,service:parsed.service,
  reportSha256:createHash("sha256").update(source).digest("hex"),readings:[loaded,loaded,loaded]};
async function listen(handler:RequestListener) {
  const s=createServer(handler).listen(0,"127.0.0.1");
  await once(s,"listening");
  return {port:(s.address() as AddressInfo).port, close:()=>{s.closeAllConnections();s.close();}};
}
function cli(...args:string[]) {
  return new Promise<{status:string|number;stdout:string;stderr:string}>(resolve=>{
    execFile(process.execPath,["--import","tsx","scripts/measure-local-load.ts",...args],
      {timeout:30_000},(error,stdout,stderr)=>resolve({status:error?.code ?? 0,stdout,stderr}));
  });
}

test("6.28.1 service version does not imply context or health and stays out of private probes",async()=>{
  assert.equal(describeReadings([loaded,loaded]).version,"unknown");
  for(const path of ["/api/version","/version"]) {
    await assert.rejects(privateLoopback("http://127.0.0.1:11434"+path,{}),/LOCAL_SCOPE_BLOCKED/);
  }
  assert.equal(describeReadings([{...loaded,version:"1.1.0"},null]).version,"partial");
});
test("6.28.2 detect a transient version, residency or window change even after recovery",()=>{
  const a={...loaded,version:"1.2.3"};
  const review=describeReadings([a,{...a,version:"1.2.4",resident:"absent",loadedContext:null},a]);
  assert.equal(review.version,"changed");
  assert.equal(review.resident,"changed");
  assert.equal(review.loadedContext,"partial");
  assert.equal(describeReadings([a,{...a,loadedContext:1024},a]).loadedContext,"changed");
});
test("6.28.3 a catalog limit is not a loaded window and cannot replace a missing observation",async()=>{
  assert.equal(residence([native],selected,digest).loadedContext,null);
  assert.equal(residence([{...native,context_length:4096}],selected,digest).loadedContext,4096);
  assert.equal(residence([native],selected,"b".repeat(64)).resident,"unknown");
  assert.equal(describeReadings([{...loaded,loadedContext:64000}]).exceeds,true);
  await assert.rejects(parseLoadEnvironment(JSON.stringify({...sidecar,readings:[loaded,{...loaded,catalogLimit:1024},loaded]}),parsed,source));
});
test("6.28.4 count other models without leaking names or confusing absent and unknown",()=>{
  const rows=[native,{model:"extra"}];
  assert.equal(residence(rows,selected,digest).others,1);
  assert.equal(residence([native,native],selected,digest).others,null);
  assert.equal(residence([],selected,digest).resident,"absent");
  assert.equal(residence(undefined,selected,digest).resident,"unknown");
  assert.equal(residence([{...native,remote_host:"private"}],selected,digest).resident,"unknown");
  const lm=residence([{key:model,loaded_instances:[{id:"instance",config:{context_length:3072}}]},
    {key:"unrelated",loaded_instances:[{id:"x"},{id:"y"}]}],{service:"lm-studio",model});
  assert.deepEqual(lm,{resident:"loaded",loadedContext:3072,others:1});
});
test("6.28.5 exact UTF-8 binding includes BOM, line endings and trailing newline",async()=>{
  const raw=JSON.stringify(sidecar);
  assert.equal((await parseLoadEnvironment(raw,parsed,source)).length,3);
  for (const other of [source.slice(1),source.slice(0,-1),source.replace("\n","\r\n")])
    await assert.rejects(parseLoadEnvironment(raw,parsed,other));
  for (const bad of [raw.replace('"others":0','"others":0,"others":0'),raw.replace('"others":0','"others":0,"text":"sensitive"'),
    raw.replace('"version":null','"version":"opaque"'),JSON.stringify({...sidecar,readings:[loaded]})])
    await assert.rejects(parseLoadEnvironment(bad,parsed,source));
});
test("6.33.1 reject mixed probe, inference, dry-run and legacy options",()=>{
  for(const flags of [["--probe-only","--warmups","0"],["--environment","x.json","--format","v1"],
    ["--probe-only","--dry-run"],["--environment","a.txt"],["--probe-only","--probe-only"]])
    assert.throws(()=>planLoad(["ollama",model,...flags]));
});
test("6.33.2 setup evidence and selected service must match before display",()=>{
  const probe={schema:serviceProbeSchema,nodeSupported:true,projectRoot:false,service:"ollama",port:11434,state:"setup",version:null};
  assert.equal(parseServiceProbe(JSON.stringify(probe),"ollama",11434).state,"setup");
  assert.throws(()=>parseServiceProbe(JSON.stringify({...probe,state:"loaded"}),"ollama",11434));
  assert.throws(()=>parseServiceProbe(JSON.stringify(probe),"ollama",1234));
  assert.throws(()=>parseServiceProbe(JSON.stringify(probe),"vllm",11434));
});
test("6.33.3 version evidence matches the probe stage and protocol without requiring residency",()=>{
  for (const service of ["ollama","lm-studio","vllm"]) {
    for (const state of ["setup","refused","protocol","missing","loaded","absent","unknown"]) {
      for (const version of [null,"9.8.7"]) {
        const probe={schema:serviceProbeSchema,nodeSupported:true,projectRoot:state!=="setup",service,port:1234,state,version};
        const read=()=>parseServiceProbe(JSON.stringify(probe),service,probe.port);
        const invalidResidency = service==="vllm" && (state==="loaded" || state==="absent");
        const noVersion = service==="lm-studio" || ["setup","refused","protocol","missing"].includes(state);
        if (invalidResidency || (version!==null && noVersion)) assert.throws(read,/mismatch/);
        else assert.deepEqual(read(),probe);
      }
    }
  }
});
test("6.33.3 refusal differs from missing model, bad catalog and absent residency",async t=>{
  let mode="missing";
  const {port,close}=await listen((req,res)=>{
    if (mode==="protocol") {res.writeHead(401);res.end();return;}
    if(req.url==="/v1/models") return res.end(JSON.stringify({data:mode==="missing"?[]:[{id:model}]}));
    if(req.url==="/api/tags") return res.end(JSON.stringify({models:[native]}));
    return res.end(JSON.stringify({models:[]}));
  });
  t.after(close);
  const opts=planLoad(["ollama",model,String(port),"--probe-only"]);
  for(const expected of ["missing","protocol","absent"]) {
    mode=expected;
    assert.equal((await probeService(opts)).state,expected);
  }
  close();
  assert.equal((await probeService(opts)).state,"refused");
});
test("6.33.4 CLI uses GET only and drops untrusted version text",async t=>{
  const calls:string[]=[];
  const {port,close}=await listen((req,res)=>{
    calls.push(req.method+" "+req.url);
    res.end(JSON.stringify(req.url==="/version"?{version:"sensitive-build"}:{data:[{id:model}]}));
  });
  t.after(close);
  const result=await cli("vllm",model,String(port),"--probe-only");
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(calls,["GET /v1/models","GET /version"]);
  const data=parseServiceProbe(result.stdout,"vllm",port);
  assert.equal(data.version,null);
  assert.equal(data.state,"unknown");
  assert.doesNotMatch(result.stdout,/private|sensitive/);
});
test("6.33.5 probe and measure independently, refuse overwrite and preserve a transient change",async t=>{
  let sent=0, polls=0;
  const {port,close}=await listen((req,res)=>{
    if(req.url==="/v1/models") return res.end(JSON.stringify({data:[{id:model}]}));
    if(req.url==="/api/tags") return res.end(JSON.stringify({models:[native]}));
    if(req.url==="/api/version") return res.end(JSON.stringify({version:"0.1.2"}));
    if(req.url==="/api/ps") return res.end(JSON.stringify({models:[{...native,context_length:++polls===2?1024:4096}]}));
    sent++;
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.end("data: "+JSON.stringify({model,choices:[{delta:{content:"3"},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n");
  });
  const dir=await mkdtemp(join(tmpdir(),"environment-"));
  t.after(async()=>{close();await rm(dir,{recursive:true,force:true});});
  const file=join(dir,"meta.json");
  const args=["ollama",model,String(port),"--environment",file];
  const run=await cli(...args);
  assert.equal(run.status,0,run.stderr);
  const report=parseLocalLoad(run.stdout);
  assert.equal(report.loadedContext,null);
  const raw=await readFile(file,"utf8");
  const data=await parseLoadEnvironment(raw,report,run.stdout);
  assert.equal(describeReadings(data).loadedContext,"changed");
  assert.equal(data[0]?.version,"0.1.2");
  assert.equal(data[0]?.catalogLimit,32768);
  assert.doesNotMatch(raw,/private|sensitive|127\.0\.0/);
  assert.equal((await cli(...args)).status,2);
  assert.equal(await readFile(file,"utf8"),raw);
  assert.deepEqual([sent,polls],[9,3]);
});
