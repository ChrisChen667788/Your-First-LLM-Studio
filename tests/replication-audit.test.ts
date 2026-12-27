import test from "node:test";
import assert from "node:assert/strict";
import {fixtureLoad} from "./fixtures/device-insights";
import {auditReplicas,cohortSummary,compareRepeatTasks,environment,readCohortSummary} from "../features/benchmark/replication-audit";
import {cacheShape,modelBudget,type ModelBudget} from "../features/benchmark/device-memory";

const base=fixtureLoad();
function direct(n:number) {
  const run=fixtureLoad(n+1);
  run.repeat={originRunId:base.runId,restart:false};
  return {slot:n,run};
}
const one={operator:2,machine:2};
const group={1:one,2:one};

test("6.5.1–2 controller claims apply only to declared local hosts, unknown fields stay unknown",()=>{
  const b=direct(1).run;
  assert.equal(environment(base,b).chip,true);
  b.controller.chip="  UNKNOWN ";
  assert.equal(environment(base,b).chip,null);
  b.execution.source="user-declared-remote";
  const d=environment(base,b);
  assert.equal(d.memory,null);
  assert.equal(d.os,null);
  assert.equal(d.arch,null);
});
test("6.5.3–5 OS, architecture, warm-up and pressure are independent of chip identity",()=>{
  const b=direct(1).run;
  b.controller.platform="linux";
  b.controller.arch="x64";
  b.pressure!.sensor="available-ratio";
  b.residencyBeforeWarmup="not-resident";
  const d=environment({...base,residencyBeforeWarmup:"resident"},b);
  assert.deepEqual(d,{os:false,memory:true,chip:true,arch:false,sensor:false,warm:false,release:null});
  assert.equal(environment({...base,residencyBeforeWarmup:"unknown"},b).warm,null);
});
test("6.6.1–2 refuse stopped, unrelated and incomplete assignments",()=>{
  const b=direct(1),c=direct(2);
  c.run.repeat!.restart=true;
  assert.equal(auditReplicas(base,[b],{}).assessed[0].reason,"unassigned");
  assert.equal(auditReplicas(base,[b],{1:{...one,operator:10}}).reported,0);
  assert.equal(auditReplicas(base,[c],group).assessed[0].reason,"indirect");
  assert.equal(auditReplicas(base,[c],group,true).included,0);
  b.run.stopped="memory-pressure";
  assert.equal(auditReplicas(base,[b],group).reported,0);
});
test("6.6.3 same operator, same device, distinct operator and device do not count alike",()=>{
  const b=direct(1);
  assert.equal(auditReplicas(base,[b],{1:{operator:1,machine:2}}).assessed[0].reason,"sameOperator");
  assert.equal(auditReplicas(base,[b],{1:{operator:3,machine:1}}).assessed[0].reason,"sameDevice");
  const a=auditReplicas(base,[b,direct(2)],group);
  assert.deepEqual([a.operators,a.machines,a.reported],[1,1,2]);
});
test("6.6.4 conflicting device groups block both copies regardless of order",()=>{
  const b=direct(1),c=direct(2);
  c.run.controller.memoryGiB+=8;
  for(const rows of [[b,c],[c,b]]){
    const data=auditReplicas(base,rows,group);
    assert.equal(data.reported,0);assert.equal(data.conflict,true);
    assert.ok(data.assessed.every(r=>r.reason==="conflict"));
  }
  assert.equal(auditReplicas(base,[b,c],{...group,2:{...one,machine:3}}).reported,2);
});
test("6.6.5 count each operator, device and OS separately; copied timings add no observation",()=>{
  const b=direct(1),c=direct(2),copy=direct(3);
  copy.run.startedAt=b.run.startedAt;
  c.run.controller.platform="win32";
  const d=auditReplicas(base,[b,c,copy],{...group,2:{operator:3,machine:2},3:one});
  assert.deepEqual([d.operators,d.machines,d.reported,d.crossOS],[2,1,2,1]);
  assert.equal(d.platforms.size,2);
});
test("6.7.1–3 pair only eligible windows at one load and distinguish wrong versus late",()=>{
  const b=direct(1).run;
  const w=b.stages[0];
  w.outcomes="WLPPPPPP";
  w.correctTimely--;w.correct=7;w.timely=7;
  const d=compareRepeatTasks(base,b,1)!;
  assert.deepEqual(d.tasks!.map(r=>r.direction).slice(0,3),["loss","loss","gain"]);
  assert.equal(d.tasks![0].wrong,1);
  assert.equal(d.tasks![1].late,1);
  assert.equal(d.tasks![0].unstable,true);
  assert.equal(d.kept,-1);
  assert.equal(compareRepeatTasks(base,b,2)?.kept,0);
  assert.equal(compareRepeatTasks(base,b,3),null);
  b.recipeSha256="a".repeat(64);
  assert.equal(compareRepeatTasks(base,b,1),null);
});
test("6.7.4–5 repeated misses and missing per-task markers are not conflated",()=>{
  const b=direct(1).run;
  const data=compareRepeatTasks(base,b,2)!;
  assert.deepEqual(data.tasks?.filter(r=>r.missed).map(r=>r.task),[3,4]);
  b.stages[3].outcomes=undefined;
  assert.equal(compareRepeatTasks(base,b,2)?.tasks,null);
  assert.equal(compareRepeatTasks(base,b,2)?.kept,0);
  b.stages[3].maxInFlight=1;
  assert.equal(compareRepeatTasks(base,b,2),null);
});
const shape={layers:48,heads:4,width:128,maxTokens:40960};
const sample:ModelBudget={capacity:32,reserve:8,weights:{totalB:30.5,activeB:3.3,bits:4},shape,cacheBytes:2,parallel:1,context:4096};
const spec={model_type:"qwen3_moe",num_hidden_layers:48,num_attention_heads:32,
  num_key_value_heads:4,head_dim:128,max_position_embeddings:40960,hidden_size:2048};
test("6.8.1 use total MoE weights or an actual file total, never active experts",()=>{
  assert.equal(modelBudget(sample)?.weightGiB,30.5e9/2/2**30);
  assert.equal(modelBudget({...sample,weights:{gib:19}})?.weightGiB,19);
  assert.equal(modelBudget({...sample,weights:{totalB:3,activeB:4,bits:4}}),null);
  assert.equal(modelBudget({...sample,weights:{gib:24}})?.state,"weights");
});
test("6.8.2 config reader respects explicit head_dim, rejects mixed or ambiguous architecture",()=>{
  assert.deepEqual(cacheShape(JSON.stringify(spec)),shape);
  assert.equal(cacheShape(JSON.stringify({...spec,head_dim:undefined}))?.width,64);
  for(const extra of [{model_type:"unsupported"},{kv_lora_rank:512},{layer_types:["full_attention"]},
    {sliding_window:256},{use_sliding_window:true},{num_key_value_heads:3},{num_hidden_layers:51200}])
    assert.equal(cacheShape(JSON.stringify({...spec,...extra})),null);
  assert.equal(cacheShape('{"num_hidden_layers":42,'+JSON.stringify(spec).slice(1)),null);
  assert.equal(cacheShape(" ".repeat(131072)+JSON.stringify(spec)),null);
});
test("6.8.3–5 GQA sensitivity, budget exhaustion and missing geometry",()=>{
  const d=modelBudget(sample)!;
  assert.equal(d.cacheGiB,0.375);
  assert.equal(d.limit,40960);
  assert.deepEqual(d.sensitivity.map(r=>r.cache),[0.375,0.75,1.5,3]);
  assert.equal(modelBudget({...sample,context:40961})?.state,"context");
  assert.equal(modelBudget({...sample,parallel:8,context:32768})?.state,"cache");
  assert.equal(modelBudget({...sample,shape:undefined})?.remainder,null);
  assert.equal(modelBudget({...sample,reserve:32}),null);
  assert.equal(modelBudget({...sample,parallel:1.4}),null);
});
test("6.9.1–3 aggregate export has a fixed allowlist and only optional broad OS labels",()=>{
  const data=auditReplicas(base,[direct(1),direct(2)],group);
  const summary=cohortSummary(data,2,false);
  assert.deepEqual(Object.keys(summary),["schema","scope","submitted","comparable","reported","operators","machines"]);
  assert.deepEqual(readCohortSummary(JSON.stringify(summary)),summary);
  const plus=cohortSummary(data,2,true);
  assert.deepEqual(readCohortSummary(JSON.stringify(plus)),plus);
  assert.doesNotMatch(JSON.stringify(plus),/Fixture|recipe|model|startedAt|digest|runId|darwin/);
});
test("6.9.4–5 refuse unexpected fields, duplicate keys, wrong schemas and inflated counts",()=>{
  const summary=cohortSummary(auditReplicas(base,[direct(1)],group),1,true);
  for(const extra of [{operators:2},{reported:2},{systems:["unknown"]},{submitted:9},{otherOS:2},
    {filename:"do not leak"},{reported:0},{schema:"studio.other"},{systems:["mac","mac"]}]){
    assert.throws(()=>readCohortSummary(JSON.stringify({...summary,...extra})));
  }
  assert.throws(()=>readCohortSummary('{"submitted":1,'+JSON.stringify(summary).slice(1)));
});
