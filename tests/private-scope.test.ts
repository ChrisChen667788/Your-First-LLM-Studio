import { test } from "node:test";
import assert from "node:assert/strict";
import { agentTargets } from "@/lib/agent/catalog";
import type { ResolvedTarget } from "@/lib/agent/types";
import { parseUpgradePack, rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { localBatch, permittedRoute, privateRoute, publicSelection, restrictedTask } from "@/features/benchmark/private-scope";
import { guardPrivateRoute, localBinding, verifyPrivateRuntime } from "@/features/benchmark/private-scope-server";
import type { TrialRead } from "@/features/benchmark/trial-catalog";
import type { UpgradeSession } from "@/features/benchmark/upgrade-session";

const digest = "a".repeat(64);
const base = "http://127.0.0.1:11434/v1";
const model = "small:latest";
const target = {
  ...agentTargets.find(t=>t.execution==="local")!, runtimeOwnership:"user-managed", catalogService:"ollama",
  artifactRevision:digest, modelDefault:model, resolvedBaseUrl:base, resolvedModel:model, baseUrlDefault:base,
} as ResolvedTarget;
function service(options: Record<string,unknown> = {}, onShow: Record<string,unknown> = {}): TrialRead {
  const row = {name:model,model,size:1000,digest,details:{format:"gguf",quantization_level:"Q4_0"}, ...options};
  return async path => path === "/api/version" ? {version:"1.2.3"} :
    path === "/api/tags" ? {models:[row]} : {...row,capabilities:["completion"],...onShow};
}
const task = {caseId:"1",prompt:"first",scenario:"test",source:"manual",sourceGroupId:"g1",localOnly:true};
const pack = {label:"fixture",cases:[task,{...task,localOnly:undefined,caseId:"2",prompt:"second",sourceGroupId:"g2"}]};
const input = {pack,baselineId:"a",candidateId:"b",mode:"quick",subset:"all",rounds:1,holdoutPercent:0,seed:"scope",budget:{kind:"calls",calls:4}};
test("5.19.1 individual restrictions survive parsing and malformed flags cannot downgrade",()=>{
  const clean = parseUpgradePack(JSON.parse(JSON.stringify(pack)));
  assert.deepEqual(clean.cases.map(restrictedTask),[true,false]);
  for(const value of [false,"true",0,null])assert.throws(()=>parseUpgradePack({...pack,cases:[{...task,localOnly:value}]}));
});
test("5.19.2 a restricted task binds the whole batch even outside the selected subset",()=>{
  const plan = rebuildUpgradePlan({input});
  assert.equal(localBatch({...plan,selected:plan.selected.filter(row=>!row.localOnly)}),true);
  assert.equal(localBatch(rebuildUpgradePlan({input:{...input,pack:{...pack,cases:pack.cases.slice(1)}}})),false);
});
test("5.19.3 loopback, network, and unverified forwarders are distinct",()=>{
  assert.equal(privateRoute(target,base,model),"ollama");
  assert.equal(privateRoute(target,"https://llm.example/v1",model),"network");
  assert.equal(privateRoute({...target,artifactRevision:undefined},base,model),"unknown");
  assert.equal(privateRoute({...target,runtimeOwnership:undefined,sourcePath:"local",runtimeFingerprint:"runtime"},"http://127.0.0.1:4000/v1",model),"mlx");
});
test("5.19.4 generic endpoints and lookalike addresses cannot authorize a send",async()=>{
  for (const url of [base+"/extra","http://localhost:11434/v1","http://127.0.0.1.example/v1",base+"?x=1"])
    assert.ok(!permittedRoute(privateRoute(target,url,model)));
  let requests=0;
  await assert.rejects(verifyPrivateRuntime({...target,resolvedBaseUrl:"http://127.0.0.1:11435/v1"},async()=>{requests++;}),/LOCAL_SCOPE/);
  assert.equal(requests,0);
});
test("5.19.5 splitting the draft leaves the private originals and their restrictions intact",()=>{
  const original=parseUpgradePack(pack);
  const publicRow={...original.cases[1],choiceRule:{version:"choice-v1" as const,answer:"B" as const,locale:"en",itemKey:"x",shardId:"fixture"}};
  const mixed={...original,cases:[original.cases[0],publicRow]};
  assert.deepEqual(publicSelection(mixed)?.cases,[publicRow]);
  assert.equal(publicSelection(original),null);
  assert.equal(restrictedTask(mixed.cases[0]),true);
});
test("5.20.1 running model digest must match the pinned revision",async()=>{
  await verifyPrivateRuntime(target,service());
  await assert.rejects(verifyPrivateRuntime(target,service({digest:"f".repeat(64)})),/LOCAL_SCOPE/);
});
test("5.20.2 remote tags, aliases and show responses are refused even on loopback",async()=>{
  for(const field of ["remote","remote_model","cloud","remoteHost","remote_host","remoteModel"]) {
    await assert.rejects(verifyPrivateRuntime(target,service({[field]:true})),/LOCAL_SCOPE/);
    await assert.rejects(verifyPrivateRuntime(target,service({},{[field]:"remote"})),/LOCAL_SCOPE/);
  }
});
test("5.20.3 verify each new dispatch and reject catalog changes between checks",async()=>{
  let reads=0;
  const live: TrialRead=async(p,s,m)=>service(p==="/api/tags" && ++reads>1?{remote:true}:{})(p,s,m);
  await assert.rejects(verifyPrivateRuntime(target,live),/LOCAL_SCOPE/);
  assert.equal(reads,2);
});
test("5.20.4 no provider fallback and no diagnostic echo on a failed runtime check",async()=>{
  const paths:string[]=[];
  await assert.rejects(verifyPrivateRuntime(target,async p=>{paths.push(p);throw Error("sensitive");}),/^Error: LOCAL_SCOPE_BLOCKED$/);
  assert.deepEqual(paths,["/api/tags","/api/version"]);
});
test("5.20.5 old chat tasks without scope cannot start until reconfirmed",async()=>{
  const plan = rebuildUpgradePlan({input:{...input,pack:{...pack,cases:[{...task,caseId:"chat-2-7",localOnly:undefined}]}}});
  assert.equal(localBatch(plan),true);
  const row={plan,settings:{}} as UpgradeSession;
  assert.throws(()=>localBinding(row,undefined),/LOCAL_SCOPE/);
  await assert.rejects(guardPrivateRoute(row),/LOCAL_SCOPE/);
});

test("5.20.2 top-level remote markers also invalidate otherwise local metadata",async()=>{
  for (const path of ["/api/tags","/api/version"]) {
    const read:TrialRead = async (p,s,m)=>{
      const value = await service()(p,s,m);
      return p===path ? {...value as object, remote_host:"hosted.example"} : value;
    };
    await assert.rejects(verifyPrivateRuntime(target,read),/LOCAL_SCOPE/);
  }
});

test("5.20.3 MLX must match the pinned revision or, when absent, the registered load reference", async t => {
  const { modelReferenceDigest } = await import("@/lib/agent/model-reference");
  const repo = "/models/fixture";
  const mlx = {
    ...target, runtimeOwnership: undefined, resolvedBaseUrl: "http://127.0.0.1:4000/v1",
    sourcePath: repo, runtimeFingerprint: "engine", artifactRevision: modelReferenceDigest(repo),
  };
  const record = { id: model, runtime_fingerprint: "engine" };
  let metadata: Record<string, unknown> = { repo };
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: [{ ...record, ...metadata }] }));

  await verifyPrivateRuntime(mlx,undefined,fetch);
  for (metadata of [
    {}, { repo: "/models/replacement" }, { repo: ["not a reference"] },
    { repo, artifact_revision: "different" }, { repo, runtime_fingerprint: "new-engine" },
  ]) {
    await assert.rejects(verifyPrivateRuntime(mlx,undefined,fetch), /^Error: LOCAL_SCOPE_BLOCKED$/);
  }
  metadata = { repo: "  " };
  await assert.rejects(verifyPrivateRuntime({ ...mlx, artifactRevision: modelReferenceDigest("  ") },undefined,fetch), /LOCAL_SCOPE/);
  for (metadata of [{ artifact_revision: "snapshot" },
    { source_path: "/models/other", repo, artifact_revision: "snapshot" },
    { source_path: repo, repo: "/models/other", artifact_revision: "snapshot" }]) {
    await assert.rejects(verifyPrivateRuntime({ ...mlx, artifactRevision: "snapshot" },undefined,fetch), /LOCAL_SCOPE/);
  }
  metadata = { source_path:repo, artifact_revision: "snapshot" };
  await verifyPrivateRuntime({ ...mlx, artifactRevision: "snapshot" },undefined,fetch);
});

test("a private sample cannot dispatch to a remote service or unverified local proxy", async t => {
  const { runBenchmarkSample } = await import("@/features/benchmark/run-sample-orchestration");
  const transport = t.mock.method(globalThis, "fetch", async () => { throw Error("unexpected request"); });
  for (const change of [{execution:"remote" as const}, {resolvedBaseUrl:"http://127.0.0.1:1234/v1"}]) {
    await assert.rejects(runBenchmarkSample({...target,...change},2048,32,"synthetic","balanced",
      {privateRun:true}), /LOCAL_SCOPE_BLOCKED/);
  }
  assert.equal(transport.mock.callCount(),0);
});
