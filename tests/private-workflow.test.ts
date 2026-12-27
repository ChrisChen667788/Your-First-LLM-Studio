import { installModelFixture } from "./fixtures/ollama-files";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Exercise both native metadata checks and the OpenAI-compatible generation
// path against one local fixture. Never connect to a user's running Ollama.
test("private follow-up: both lanes receive the exact same material, pilot and retest use fresh calls, changed service stops both", async t => {
  const old = process.env.LOCAL_AGENT_DATA_DIR;
  const dir = mkdtempSync(path.join(tmpdir(),"private-workflow-"));
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  const names = ["baseline:tiny","candidate:tiny"];
  const previousModels = process.env.OLLAMA_MODELS;
  process.env.OLLAMA_MODELS=dir;
  const fixtures=names.map(name=>installModelFixture(dir,name.split(":")[0]));
  const tags = names.map((model,i)=>({model,name:model,size:3000,digest:fixtures[i].digest,
    details:{format:"gguf",quantization_level:"Q4_0"},capabilities:["completion"],remote:false}));
  const sent:{model:string;messages:{content:string}[];reasoning_effort?:string}[]=[];
  const server = http.createServer(async (req,res)=>{
    const body = [];
    for await(const chunk of req)body.push(chunk);
    const raw = Buffer.concat(body).toString();
    const input = raw ? JSON.parse(raw) : {};
    const json = (value:unknown)=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify(value));};
    if(req.url==="/api/tags")return json({models:tags});
    if(req.url==="/api/show")return json(tags.find(m=>m.name===input.model));
    if(req.url==="/api/version")return json({version:"0.31.1"});
    if(req.url==="/v1/models")return json({data:names.map(id=>({id}))});
    if(req.url==="/v1/chat/completions"){
      sent.push(input);
      const frame = {model:input.model,choices:[{delta:{content:JSON.stringify({answer:"星期四",quote:"[2] 周会改到星期四。"})},finish_reason:"stop"}]};
      res.setHeader("Content-Type","text/event-stream");
      res.end("data: "+JSON.stringify(frame)+"\n\ndata: [DONE]\n\n");
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const addr=server.address();
  assert.ok(addr && typeof addr==="object");
  const request=http.request, original=globalThis.fetch;
  const masked=t.mock.method(http,"request",(options:http.RequestOptions,fn:Parameters<typeof http.request>[1])=>{
    assert.equal(options.hostname,"127.0.0.1");
    assert.equal(options.port,11434);
    return request({...options,port:addr.port},fn as (response:http.IncomingMessage)=>void);
  });
  syncBuiltinESMExports();
  t.mock.method(globalThis,"fetch",async (value:string|URL,init?:RequestInit)=>{
    // Private completions must bypass global fetch, including its proxy settings.
    const url=new URL(value);
    assert.notEqual(url.pathname,"/v1/chat/completions");
    assert.equal(url.origin,"http://127.0.0.1:11434");
    url.port=String(addr.port);
    return original(url,init);
  });
  t.after(()=>{
    if(previousModels===undefined) delete process.env.OLLAMA_MODELS;
    else process.env.OLLAMA_MODELS=previousModels;
    masked.mock.restore();
    syncBuiltinESMExports();
    server.closeAllConnections();
    server.close();
    if (old===undefined)delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR=old;
    rmSync(dir,{recursive:true,force:true});
  });
  const {discoverUserManagedEndpoint,listUserManagedTargets}=await import("@/features/runtime/user-managed-endpoints");
  const {rebuildUpgradePlan,dispatchManifest}=await import("@/features/benchmark/upgrade-planner");
  const {defaultUpgradePolicy}=await import("@/features/benchmark/upgrade-report");
  const {freezeUpgrade,previewVariants}=await import("@/features/benchmark/upgrade-store");
  const {runUpgrade}=await import("@/features/benchmark/upgrade-execution");
  const {composeQuestion}=await import("@/features/benchmark/conversation-context");
  const {judgementPairs}=await import("@/features/benchmark/private-judgement");
  await discoverUserManagedEndpoint("http://127.0.0.1:11434/v1","ollama");
  const [a,b]=listUserManagedTargets();
  const item=composeQuestion({prompt:"改哪天了？",dependent:true},"改哪天了？",{
    mode:"premise",premise:"只看本次周会通知。",material:"support",
    excerpts:"会议室不变。\n周会改到星期四。",citation:"2",answer:"星期四",
  });
  assert.ok(item.ok);
  const row={caseId:"chat-1-2",source:"chat",sourceGroupId:"meeting",scenario:"日期",prompt:item.prompt,jsonRule:item.jsonRule,
    localOnly:true,stratum:"tested",critical:false};
  const policy=defaultUpgradePolicy();
  const recipe = {changeKind:"model",thinkingMode:"standard",contextWindow:4096,maxTokens:256};
  function freeze(approve:boolean) {
    const plan=rebuildUpgradePlan({input:{
      pack:{label:"fixture",scope:{projectId:randomUUID(),lineageId:"draft"},cases:[row]},
      judgement:{version:1,rules:[{caseId:row.caseId,criterion:"not-for-dispatch",required:"",forbidden:""}]},
      baselineId:a.id,candidateId:b.id,mode:"quick",rounds:1,subset:"all",seed:"pilot",holdoutPercent:100,budget:{kind:"calls",calls:2},
    }});
    const variants=previewVariants();
    const content=dispatchManifest(plan,recipe,policy,[a,b].map(v=>variants[JSON.stringify([v.id,"standard"])]));
    plan.manifestDigest=createHash("sha256").update(content).digest("hex");
    return freezeUpgrade(randomUUID(),plan,recipe,policy,approve);
  }
  assert.throws(()=>freeze(false),/LOCAL_SCOPE/);
  const frozen=freeze(true);
  assert.equal(frozen.plan.selected[0].partition,"development");
  // Restore a historical plan saved before explicit destination bindings.
  const {withHistory}=await import("@/features/benchmark/upgrade-history");
  const {approveLegacyLocal}=await import("@/features/benchmark/upgrade-store");
  withHistory("write", history=>{
    const previous=history.get(frozen.id);
    delete previous.localBinding;
    history.put(previous);
  });
  await assert.rejects(runUpgrade(frozen.id,"pilot"),/LOCAL_SCOPE/);
  assert.throws(()=>approveLegacyLocal(frozen.id,"wrong-digest",true),/LOCAL_SCOPE/);
  assert.throws(()=>approveLegacyLocal(frozen.id,frozen.plan.manifestDigest,false),/LOCAL_SCOPE/);
  assert.equal(sent.length,0);
  approveLegacyLocal(frozen.id,frozen.plan.manifestDigest,true);
  const trial=await runUpgrade(frozen.id,"pilot");
  assert.equal(trial.session.jobs.pilot?.status,"completed",trial.session.jobs.pilot?.message);
  assert.equal(judgementPairs(trial.session,trial.pilot)[0]?.answers.filter(Boolean).length,2);
  await runUpgrade(frozen.id,"pilot");
  assert.equal(sent.length,2);
  const final=await runUpgrade(frozen.id,"evaluation");
  assert.equal(final.session.jobs.evaluation?.status,"completed",final.session.jobs.evaluation?.message);
  assert.equal(sent.length,4);
  assert.deepEqual(sent.map(v=>v.model),[a,b,a,b].map(t=>t.modelDefault));
  assert.ok(sent.every(v=>v.messages.length===2 && v.messages[1].content===item.prompt && v.reasoning_effort==="none"));
  assert.ok(!JSON.stringify(sent).includes("not-for-dispatch"));
  assert.ok(final.evaluation?.personalCaseSnapshot?.[0].localOnly);
  const { executeBenchmarkRunRequest } = await import("@/features/benchmark/run-execution");
  const { createBenchmarkRunLifecycleRuntime } = await import("@/features/benchmark/run-lifecycle");
  for (const executionBudget of [{beforeDispatch:async()=>{}}, {privateRun:true}]) {
    const runId=randomUUID(), lifecycle=createBenchmarkRunLifecycleRuntime(runId);
    try {
      const { payload } = await executeBenchmarkRunRequest({
        lifecycle, executionBudget,
        body:{runId,benchmarkMode:"prompt",promptSetId:final.evaluation.promptSetId,runs:1,
          targetIds:[a.id,b.id],maxTokens:64,contextWindow:4096},
      });
      assert.ok("error" in payload && payload.error==="LOCAL_SCOPE_BLOCKED");
      assert.equal(sent.length,4);
    } finally { lifecycle.cleanup(); }
  }
  const another=freeze(true);
  const {writeFileSync}=await import("node:fs");
  writeFileSync(fixtures[1].weights,"GGUFcandidatX");
  await assert.rejects(runUpgrade(another.id,"pilot"),/ARTIFACT/);
  assert.equal(sent.length,4);
  writeFileSync(fixtures[1].weights,"GGUFcandidate");
  tags[1].remote=true;
  await assert.rejects(runUpgrade(another.id,"pilot"),/LOCAL_SCOPE/);
  assert.equal(sent.length,4);
});
