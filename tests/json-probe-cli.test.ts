import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, renameSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { parseSumFile } from "../features/benchmark/structured-report";
import { parseProbe as readLegacy, summarizeProbe } from "../features/benchmark/json-probe";
import { outputLimit } from "../features/benchmark/load-observations";
import { taskAt } from "../scripts/local-load-plan";

const parseProbe=(raw:string)=>parseSumFile(raw).report;

// An isolated loopback SSE fixture for the wire contract. It neither runs nor
// measures vLLM. Keep the prompt, reply and service identity out of CLI output.
const model="synthetic-private-identifier";
const revision="a".repeat(64);
const replacement="b".repeat(64);
type Scenario="ok"|"missing"|"omit"|"rejected"|"unsupported"|"unprocessable"|"busy"|"memory"|"redirect"|
  "timeout"|"budget"|"cancelled"|"catalog"|"revision"|"response"|"quantization"|"raw"|
  "reportedRevision"|"reportedQuantization"|"normalized"|"streamConflict"|"moved"|"edited";
type RequestBody={
  model:string;
  messages:{role:string;content:string}[];
  response_format?:unknown;
  stream:boolean;
  max_tokens:number;
};
type Exit={code:number|string;stdout:string;stderr:string};

async function fixture(t:TestContext) {
  const cwd=mkdtempSync(join(tmpdir(),"studio-totals-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const calls:RequestBody[]=[];
  const paths:string[]=[];
  let sensitiveHeaders=0,active=0,peak=0,sinkCalls=0;
  let scenario:Scenario="ok";
  let interrupt=()=>{};
  const sink=createServer((_req,res)=>{sinkCalls++;res.end();});
  sink.listen(0,"127.0.0.1");
  await once(sink,"listening");
  const proxy="http://127.0.0.1:"+(sink.address() as AddressInfo).port;
  const server=createServer(async(req,res)=>{
    paths.push(req.url??"");
    if(req.headers.authorization || req.headers.cookie || req.headers["x-api-key"]) sensitiveHeaders++;
    if(req.url==="/v1/models") {
      const id=scenario==="missing" || (scenario==="catalog" && calls.length>0) ? "other-private-id" : model;
      if(scenario==="reportedRevision" || scenario==="reportedQuantization" || scenario==="normalized")
        return res.end(JSON.stringify({data:[{id}]}));
      const artifact_revision=scenario==="revision" && calls.length>0 ? replacement : revision;
      return res.end(JSON.stringify({data:[{id,artifact_revision,quantization:"Q4_0"}]}));
    }
    if(req.url!=="/v1/chat/completions" || req.method!=="POST") {
      res.writeHead(404);return res.end();
    }
    const index=calls.length;
    let body="";
    for await(const chunk of req) body+=chunk;
    const payload:RequestBody=JSON.parse(body);
    calls.push(payload);
    active++;
    peak=Math.max(peak,active);
    res.once("close",()=>{active--;});
    if(index===0 && (scenario==="moved" || scenario==="edited")) {
      const path=join(cwd,"total-pairs-a.json");
      if(scenario==="moved") renameSync(path,path+".moved");
      writeFileSync(path,"preserve");
    }
    if(index===1){
      if(scenario==="cancelled") { interrupt();return; }
      if(scenario==="timeout" || scenario==="budget") return;
      if(scenario==="redirect") {res.writeHead(307,{Location:proxy});return res.end();}
      const status={rejected:400,unsupported:415,unprocessable:422,busy:429,memory:500};
      const code=status[scenario as keyof typeof status];
      if(code) {
        res.writeHead(code,{"Content-Type":"application/json"});
        const message="private-service-error"+(scenario==="memory"?" out of memory":"");
        return res.end(JSON.stringify({error:{message}}));
      }
    }
    const answer=JSON.stringify({total:taskAt(Math.floor(index/2)%4,"json").expected});
    const content=scenario==="raw" && index===0 ? "private-answer" :
      payload.response_format ? answer : "```json\n"+answer+"\n```";
    const actual=scenario==="response" && index===1 ? "other-private-id" : model;
    const equivalent=scenario==="normalized" && index%2===1;
    const artifact_revision=scenario==="reportedRevision" && index===1 ? replacement :
      equivalent ? "sha256:"+revision.toUpperCase() : revision;
    const quantization=(scenario==="quantization" || scenario==="reportedQuantization") && index===1
      ? "Q8_0" : equivalent ? "q4_0" : "Q4_0";
    const frame=(part:string,finish:string|null)=>"data: "+JSON.stringify({
      ...(scenario!=="omit" && {model:actual}),quantization,
      artifact_revision:scenario==="streamConflict" && index===3 && finish?replacement:artifact_revision,
      choices:[{delta:{content:part},finish_reason:finish}],
    })+"\n\n";
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.write(frame(content.slice(0,3),null));
    res.end(frame(content.slice(3),"stop")+"data: [DONE]\n\n");
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{for(const s of [server,sink]){s.closeAllConnections();s.close();}});
  const port=String((server.address() as AddressInfo).port);
  async function run(mode:Scenario,...options:string[]) {
    scenario=mode; calls.length=0;paths.length=0;peak=0;
    const result=await new Promise<Exit>(done=>{
      const child=execFile(process.execPath,[
        "--import",require.resolve("tsx"),resolve("scripts/compare-json-output.ts"),"vllm",model,port,...options,
      ],{
        cwd,timeout:60000,killSignal:"SIGKILL",
        env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json"),HTTP_PROXY:proxy,http_proxy:proxy,ALL_PROXY:proxy,NO_PROXY:"",no_proxy:"",
          NODE_USE_ENV_PROXY:"1",OPENAI_API_KEY:"fixture-not-a-credential"},
      },(error,stdout,stderr)=>done({code:error?.code ?? (error ? "killed" : 0),stdout,stderr}));
      interrupt=()=>{child.kill("SIGINT");};
    });
    assert.equal(sensitiveHeaders,0);
    assert.equal(sinkCalls,0);
    assert.doesNotMatch(result.stdout+"\n"+result.stderr,
      /private-|fixture-not-a-credential|127\.0\.0\.1|Return only|no_think|a{64}|b{64}|Q[48]_0|response_format|"total"|\x60\x60\x60/i);
    return result;
  }
  return {calls,paths,run,cwd,peak:()=>peak};
}

test("7.16 preview and invalid options never discover a service or dispatch requests",async t=>{
  const {run,paths}=await fixture(t);
  const preview=await run("ok");
  assert.equal(preview.code,0,preview.stderr);
  const p=JSON.parse(preview.stdout);
  assert.deepEqual([p.preview,p.pairs,p.requests,p.peak,p.rounds,p.outputLimit],[true,8,16,1,2,outputLimit]);
  assert.deepEqual(paths,[]);
  const explicit=JSON.parse((await run("ok","--rounds","4","--timeout-ms","450","--budget-ms","2000")).stdout);
  assert.deepEqual([explicit.pairs,explicit.requests,explicit.timeoutMs,explicit.budgetMs],[16,32,450,2000]);
  assert.deepEqual(paths,[]);
  for(const flags of [
    ["--rounds","0"],["--rounds","5"],["--rounds","2","--rounds","2"],["--run"],
    ["--timeout-ms","99"],["--budget-ms","999"],["--prompt","private-prompt"],["--widths","2"],
  ]) {
    const bad=await run("ok","--run",...flags);
    assert.equal(bad.code,2,flags.join(" "));
    assert.equal(bad.stdout,"");
    assert.match(bad.stderr,/compare-json-output/);
    assert.deepEqual(paths,[]);
  }
});

test("7.25 exclusive reports reject invalid destinations before catalog lookup or file creation",async t=>{
  const {run,paths,cwd}=await fixture(t);
  for (const args of [
    ["--out","total-pairs-preview.json"],["--run","--out"],
    ["--run","--out","total-pairs-a.json","--out","total-pairs-b.json"],
    ...["extraction-held.json","../total-pairs-a.json","total-pairs-.json","total-pairs-a.json.bak",
      "total-pairs-"+"x".repeat(71)+".json"].map(name=>["--run","--out",name]),
  ]) {
    const exit=await run("ok",...args);
    assert.equal(exit.code,2,args.join(" "));
    assert.match(exit.stderr,/compare-json-output/);
    assert.equal(exit.stdout,"");
    assert.deepEqual(paths,[]);
    assert.deepEqual(readdirSync(cwd),[]);
  }
});

test("7.25 existing output or symlink aborts before any HTTP request and preserves the original",async t=>{
  const {run,paths,cwd}=await fixture(t);
  const held="total-pairs-held.json", link="total-pairs-alias.json";
  writeFileSync(join(cwd,held),"untouched");
  const names=[held];
  if(process.platform!=="win32") {
    symlinkSync(held,join(cwd,link));
    names.push(link);
  }
  for(const name of names) {
    const exit=await run("ok","--run","--out",name);
    assert.equal(exit.code,2,exit.stderr);
    assert.equal(exit.stdout,"");
    assert.match(exit.stderr,/No requests sent/);
    assert.deepEqual(paths,[]);
    assert.equal(readFileSync(join(cwd,held),"utf8"),"untouched");
  }
});

test("7.25 explicit output validates complete and interrupted reports without copying them to stdout",async t=>{
  const {run,paths,cwd}=await fixture(t);
  for (const scenario of ["ok","rejected"] as const) {
    const name="total-pairs-"+scenario+".json", path=join(cwd,name);
    const exit=await run(scenario,"--out",name,"--rounds","1","--run");
    assert.equal(exit.code,scenario==="ok"?0:1,exit.stderr);
    assert.equal(exit.stdout,"");
    const text=readFileSync(path,"utf8");
    const parsed=parseProbe(text);
    assert.equal(parsed.stopped,scenario==="ok"?null:"rejected");
    assert.equal(parsed.service,"vllm");
    assert.equal(parsed.rows.length,scenario==="ok"?8:2);
    assert.doesNotMatch(text,/private-|127\.0\.0\.1|Return only|no_think|a{64}|Q[48]_0|response_format|"total"/i);
    if(process.platform!=="win32") assert.equal(statSync(path).mode&0o077,0);
    const retry=await run("ok","--run","--out",name);
    assert.equal(retry.code,2);
    assert.deepEqual(paths,[]);
    assert.equal(readFileSync(path,"utf8"),text);
  }
});

test("7.16–17 send each task twice, reversing order each round and changing only response_format",async t=>{
  const {calls,paths,run,peak}=await fixture(t);
  const result=await run("ok","--run");
  assert.equal(result.code,0,result.stderr);
  const report=parseProbe(result.stdout);
  assert.equal(report.stopped,null);
  assert.equal(report.rows.length,16);
  assert.equal(calls.length,16);
  assert.equal(peak(),1);
  assert.equal(paths.filter(p=>p==="/v1/models").length,17);
  for(let pair=0;pair<8;pair++){
    const [a,b]=calls.slice(pair*2,pair*2+2);
    const plainFirst=pair<4 ? pair%2===0 : pair%2===1;
    const [plain,structured]=plainFirst?[a,b]:[b,a];
    assert.equal(plain.model,model);
    assert.equal(plain.stream,true);
    assert.equal(plain.max_tokens,outputLimit);
    assert.equal(plain.messages.length,2);
    assert.equal(plain.messages[0].role,"system");
    assert.deepEqual(plain.messages[1],{role:"user",content:taskAt(pair%4,"json").prompt});
    assert.ok(!Object.hasOwn(plain,"response_format"));
    const {response_format,...rest}=structured;
    assert.deepEqual(rest,plain);
    assert.deepEqual(response_format,{type:"json_schema",json_schema:{
      name:"total",strict:true,schema:{type:"object",properties:{total:{type:"integer"}},required:["total"],additionalProperties:false},
    }});
    const rows=report.rows.slice(pair*2,pair*2+2);
    assert.deepEqual(rows.map(r=>r.arm),plainFirst ? ["prompt","schema"] : ["schema","prompt"]);
    assert.ok(rows.every(r=>r.task===pair%4+1 && r.round===Math.floor(pair/4)+1 && r.detail?.echoed));
  }
  const review=summarizeProbe(report);
  assert.deepEqual([review.paired,review.fixed,review.lost,review.missing,review.comparable],[8,8,0,0,true]);
  assert.deepEqual([review.prompt.fenced,review.prompt.correct,review.schema.correct],[8,0,8]);
});

test("7.17 raw malformed replies stay private and missing model echoes preclude comparison",async t=>{
  const {run}=await fixture(t);
  const raw=await run("raw","--rounds","1","--run");
  assert.equal(raw.code,0,raw.stderr);
  const one=parseProbe(raw.stdout);
  assert.equal(one.rows[0].detail?.shape,"syntax");
  assert.equal(summarizeProbe(one).comparable,false);
  const silent=await run("omit","--run");
  assert.equal(silent.code,0,silent.stderr);
  const missing=parseProbe(silent.stdout);
  assert.ok(missing.rows.every(r=>r.detail && !r.detail.echoed));
  assert.equal(summarizeProbe(missing).comparable,false);
});

test("7.17 schema rejection, congestion, OOM and redirects never fall back to plain mode",async t=>{
  const {run,calls}=await fixture(t);
  for(const [scenario,reason] of [
    ["rejected","rejected"],["unsupported","rejected"],["unprocessable","rejected"],
    ["busy","busy"],["memory","memory"],["redirect","transport"],
  ] as const){
    const exit=await run(scenario,"--run");
    assert.equal(exit.code,1,scenario+exit.stderr);
    const report=parseProbe(exit.stdout);
    assert.equal(report.stopped,reason,scenario);
    assert.equal(calls.length,2);
    assert.ok(calls[1].response_format);
    assert.deepEqual(report.rows.map(r=>r.outcome),["format",reason]);
    assert.equal(report.rows[1].detail,null);
    const review=summarizeProbe(report);
    assert.deepEqual([review.paired,review.fixed,review.lost,review.missing,review.comparable],[0,0,0,8,false]);
  }
});

test("7.17 catalog, artifact, response ID and quantization drift stop the comparison",async t=>{
  const {run,calls}=await fixture(t);
  for(const [scenario,dispatched,retained] of [
    ["missing",0,0],["catalog",1,2],["revision",1,2],["response",2,2],["quantization",2,2],
  ] as const){
    const exit=await run(scenario,"--run");
    assert.equal(exit.code,1,scenario+exit.stderr);
    const report=parseProbe(exit.stdout);
    assert.equal(report.stopped,"identity",scenario);
    assert.equal(calls.length,dispatched,scenario);
    assert.equal(report.rows.length,retained,scenario);
    assert.equal(summarizeProbe(report).comparable,false);
  }
});

for(const scenario of ["reportedRevision","reportedQuantization"] as const) {
  test("7.17 a stable model ID cannot override SSE-only drift in "+scenario,async t=>{
    const {run,calls}=await fixture(t);
    const result=await run(scenario,"--run");
    assert.equal(result.code,1,result.stderr);
    assert.equal(calls.length,2);
    const report=parseProbe(result.stdout);
    assert.equal(report.stopped,"identity");
    assert.deepEqual(report.rows.map(r=>r.outcome),["format","identity"]);
    assert.equal(summarizeProbe(report).comparable,false);
  });
}

test("7.17 case and optional SHA-256 prefixes do not imply artifact changes",async t=>{
  const {run,calls}=await fixture(t);
  const result=await run("normalized","--run");
  assert.equal(result.code,0,result.stderr);
  assert.equal(calls.length,16);
  assert.equal(summarizeProbe(parseProbe(result.stdout)).comparable,true);
});

test("7.17 timeout and run budget retain the completed first response and the interrupted slot",async t=>{
  const {run,calls}=await fixture(t);
  for(const [scenario,key,ms] of [["timeout","--timeout-ms","500"],["budget","--budget-ms","1300"]] as const){
    const exit=await run(scenario,"--run",key,ms);
    assert.equal(exit.code,1,exit.stderr);
    const report=parseProbe(exit.stdout);
    assert.equal(calls.length,2);
    assert.equal(report.stopped,scenario);
    assert.deepEqual(report.rows.map(r=>r.outcome),["format",scenario]);
    assert.equal(report.rows[0].detail?.shape,"fence");
    assert.equal(report.rows[1].detail,null);
  }
});

test("7.17 cancelling a live schema call preserves the previous row and stops immediately",
  {skip:process.platform==="win32"},async t=>{
    const {run,calls}=await fixture(t);
    const exit=await run("cancelled","--run");
    assert.notEqual(exit.code,0);
    assert.equal(calls.length,2);
    const report=parseProbe(exit.stdout);
    assert.equal(report.stopped,"cancelled");
    assert.deepEqual(report.rows.map(r=>r.outcome),["format","cancelled"]);
  });

test("8.0 · v2 by default and the explicit v1 migration path both retain the original verdicts",async t=>{
  const {run,paths}=await fixture(t);
  for(const args of [["--format","v3"],["--format","v1","--format","v1"],["--format"]]){
    assert.equal((await run("ok","--run",...args)).code,2);
    assert.deepEqual(paths,[]);
  }
  const raw=(await run("ok","--run","--rounds","1")).stdout;
  const {meta,report}=parseSumFile(raw);
  assert.equal(meta?.observations.length,8);
  assert.equal(meta?.catalog?.revision,true);
  assert.equal(meta?.batch,null);
  assert.throws(()=>readLegacy(raw));
  const legacy=(await run("ok","--run","--rounds","1","--format","v1")).stdout;
  assert.equal(parseSumFile(legacy).meta,null);
  assert.deepEqual(readLegacy(legacy).rows.map(r=>r.outcome),report.rows.map(r=>r.outcome));
});
test("8.2 · linked runs reserve two names first and do not consume another budget after an interruption",async t=>{
  const {run,paths,cwd,calls}=await fixture(t);
  const first="total-pairs-a.json",second="total-pairs-b.json";
  const args=["--run","--out",first,"--pair-out",second,"--rounds","1"];
  for(const flags of [args.concat("--format","v1"),["--run","--pair-out",second],args.concat("--pair-out",second),
    ["--run","--out",first,"--pair-out",first],["--run","--out",first,"--pair-out","../"+second]]){
    assert.equal((await run("ok",...flags)).code,2);
    assert.equal(paths.length,0);
  }
  writeFileSync(join(cwd,second),"old");
  assert.equal((await run("ok",...args)).code,2);
  assert.equal(paths.length,0);
  assert.ok(!readdirSync(cwd).includes(first));
  assert.equal(readFileSync(join(cwd,second),"utf8"),"old");
  rmSync(join(cwd,second));
  assert.equal((await run("rejected",...args)).code,1);
  assert.equal(calls.length,2);
  assert.equal(parseSumFile(readFileSync(join(cwd,first),"utf8")).report.stopped,"rejected");
  assert.ok(!readdirSync(cwd).includes(second));
  rmSync(join(cwd,first));
  assert.equal((await run("ok",...args)).code,0);
  assert.equal(calls.length,16);
  const [a,b]=[first,second].map(file=>parseSumFile(readFileSync(join(cwd,file),"utf8")));
  assert.ok(a.meta?.batch?.id);
  assert.equal(a.meta.batch.id,b.meta?.batch?.id);
  assert.deepEqual([a.meta.batch.side,b.meta?.batch?.side],["A","B"]);
});

test("8.18 · explicit progress stays off stdout and ends on cancellation or handoff",async t=>{
  const {run,paths}=await fixture(t);
  const events=(result:Exit)=>result.stderr.split("\n").filter(s=>s.startsWith("{")).map(s=>JSON.parse(s));
  assert.equal((await run("ok","--progress")).code,2);
  assert.equal((await run("ok","--run","--progress","--progress")).code,2);
  assert.deepEqual(paths,[]);
  const flags=["--rounds","1","--run","--progress"];
  const ok=await run("ok",...flags);
  assert.equal(ok.code,0,ok.stderr);
  assert.equal(parseProbe(ok.stdout).rows.length,8);
  const stream=events(ok);
  assert.deepEqual([stream[0].stage,stream.at(-1).stage],["catalog","done"]);
  assert.deepEqual([...new Set(stream.filter(e=>e.stage==="answer").map(e=>e.index))],[1,2,3,4,5,6,7,8]);
  const pair=["--out","total-pairs-first.json","--pair-out","total-pairs-second.json"];
  const paired=await run("ok",...flags,...pair);
  assert.deepEqual(events(paired).filter(e=>e.stage==="done").map(e=>e.run),["A","B"]);
  const cancelled=await run("cancelled",...flags,"--out","total-pairs-c.json","--pair-out","total-pairs-d.json");
  const stopped=events(cancelled);
  assert.ok(stopped.every(e=>e.run==="A"));
  assert.equal(stopped.at(-1).stage,"stopped");
  assert.equal(stopped.at(-1).reason,"cancelled");
});

test("8.19 · contradictory runtime evidence in one stream blocks prefix comparison",async t=>{
  const {run,calls}=await fixture(t);
  const failed=await run("streamConflict","--run","--rounds","1");
  assert.equal(failed.code,1);
  assert.equal(parseProbe(failed.stdout).stopped,"identity");
  assert.equal(calls.length,4);
});

for(const change of ["moved","edited"] as const){
  test("8.19 · "+change+" output is preserved, recovered separately, and stops the second run",async t=>{
    const {run,cwd,calls}=await fixture(t);
    const result=await run(change,"--run","--progress","--rounds","1",
      "--out","total-pairs-a.json","--pair-out","total-pairs-b.json");
    assert.equal(result.code,1);
    assert.equal(calls.length,8);
    assert.doesNotMatch(result.stderr,/"stage":"done"/);
    assert.match(result.stderr,/"reason":"save"/);
    assert.equal(readFileSync(join(cwd,"total-pairs-a.json"),"utf8"),"preserve");
    assert.ok(!readdirSync(cwd).includes("total-pairs-b.json"));
    const target=result.stderr.match(/total-pairs-recovered-[a-f0-9]{24}\.json/)?.[0];
    assert.ok(target);
    assert.equal(parseProbe(readFileSync(join(cwd,target),"utf8")).rows.length,8);
  });
}
