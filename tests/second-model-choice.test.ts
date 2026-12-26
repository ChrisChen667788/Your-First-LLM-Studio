import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { previousChoice } from "@/features/benchmark/personal-decision";
import { changedBaseline, returnDraft } from "@/features/benchmark/reuse-upgrade";
import { fullRevision, reviseWorksheet, revisionSummary } from "@/features/benchmark/worksheet-revision";
import { readPersonalImport } from "@/features/benchmark/upgrade-import";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeSession } from "@/features/benchmark/upgrade-session";

const scope = { projectId: "Project A", lineageId: "calendar" };
function fixture() {
  const { log } = upgradeReportFixture(2);
  const createdAt = new Date().toISOString();
  log.runId = randomUUID();
  const session: UpgradeSession = {
    id: randomUUID(), createdAt,
    settings: { changeKind: "model", contextWindow: 4096, thinkingMode: "standard", maxTokens: 128 },
    policy: defaultUpgradePolicy(), votes: [], revisions: [],
    jobs: { evaluation: { status: "completed", runId: log.runId, pid: 1, startedAt: createdAt } },
    identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
    plan: rebuildUpgradePlan({input: {
      pack: { label: "Meeting", scope, cases: log.personalCaseSnapshot },
      baselineId: "A", candidateId: "B", rounds: 1, mode: "quick", subset: "all",
      seed: "seed", holdoutPercent: 25, budget: { kind: "calls", calls: 4 },
    }}),
  };
  session.plan.manifestDigest = "d".repeat(64);
  return { session, log };
}
const choices = (...ids: number[]) => ({
  getItem: (key: string) => {
    const index = ids.findIndex((_, i) => key === "personal-decision.v1.log:" + i);
    return index < 0 ? null : JSON.stringify({choice: [ids[index], 0], recommendation: "Insufficient evidence"});
  },
});

test("return uses a unanimous personal decision and never guesses a baseline for unavailable local storage or the wrong retry", () => {
  const { session, log } = fixture();
  assert.equal(returnDraft(session, log, choices(1))?.baselineId, "B");
  assert.equal(returnDraft(session, log, choices(2))?.baselineId, "A");
  for (const choice of [0,3,4,8]) assert.equal(returnDraft(session, log, choices(choice))?.baselineId, "");
  assert.equal(returnDraft(session, log)?.baselineId, "");
  assert.equal(returnDraft(session, { ...log, runId: randomUUID() }, choices(1)), null);
  assert.equal(previousChoice(choices(1,2),"log",2),null);
  assert.equal(previousChoice(choices(1),"log",2),null);
  assert.equal(previousChoice(choices(1,1),"log",2),1);
  assert.equal(previousChoice({getItem(){throw Error();}},"log",1),null);
  session.jobs.evaluation!.status = "running";
  assert.equal(returnDraft(session, log, choices(1)),null);
});

test("matching task IDs alone do not establish common material and editing never promotes seen sources", () => {
  const { session, log } = fixture();
  const before = structuredClone(session);
  const draft = returnDraft(session,log,choices(1))!;
  const [first, second] = draft.pack.cases;
  const added = { ...first, caseId:"fresh", prompt:"new notice", sourceGroupId:"new" };
  const pack = reviseWorksheet(draft.pack, added, true, false);
  assert.equal(pack.cases[2].previousRun, undefined);
  const changed = reviseWorksheet(pack, { ...second, jsonRule:{version:1,fields:[{key:"n",type:"number",equals:43}]} }, true,false);
  changed.cases.reverse();
  const result = rebuildUpgradePlan({ input: { ...session.plan.input, pack:changed, reuseOf:draft.reuseOf,
    baselineId:"B",candidateId:"C",budget:{kind:"calls",calls:6},holdoutPercent:100 } });
  assert.deepEqual(result.selected.filter(row => row.partition === "holdout").map(row=>row.caseId), ["fresh"]);
  assert.deepEqual(revisionSummary(session.plan,changed,result.selected),{
    added:["fresh"],changed:[second.caseId],removed:[],skipped:[],common:1,
  });
  assert.deepEqual(session,before);
  assert.throws(()=>reviseWorksheet(pack,{ ...added,caseId:"twice" },false,false), /重复/);
  assert.throws(()=>reviseWorksheet(pack,{ ...added,prompt:"password: example" },true,true), /credentials/);
  assert.equal(readPersonalImport("question","single",true,"material").cases[0].sourceGroupId,"material");
  assert.throws(()=>readPersonalImport("question","single",true,"name@example.com"), /credentials/);
});

test("two regressions plus a new task cost six calls, retired and unrelated failures never enter a retest", () => {
  const { session, log } = fixture();
  const draft = returnDraft(session,log,choices(1))!;
  const catalog = draft.pack.cases.map((item,index)=>({item,id:"old-"+index,active:true,scope}));
  const fresh = { ...draft.pack.cases[0],caseId:"add", prompt:"new notice",sourceGroupId:"new",critical:true };
  const pack = reviseWorksheet(draft.pack,fresh,true,true);
  const input = { ...session.plan.input, pack, reuseOf:draft.reuseOf, baselineId:"B", candidateId:"C" };
  assert.deepEqual(fullRevision(draft,pack,catalog,1),{count:3,calls:6,failures:2});
  assert.throws(()=>rebuildUpgradePlan({input},catalog),/预算/);
  const plan = rebuildUpgradePlan({input:{ ...input, subset:"regression" }},catalog);
  assert.equal(plan.totalCalls,4);
  assert.deepEqual(plan.selected.map(row=>row.regressionId),["old-0","old-1"]);
  assert.deepEqual(rebuildUpgradePlan(plan,catalog),plan);
  assert.throws(()=>rebuildUpgradePlan({input:{...plan.input,reuseOf:undefined}},catalog),/范围/);
  assert.throws(()=>rebuildUpgradePlan({input:{...plan.input,supplementOf:randomUUID()}},catalog),/补测/);
  catalog[0].active=false;
  assert.equal(rebuildUpgradePlan(plan,catalog).totalCalls,2);
  catalog[1].scope={...scope,projectId:"Project B"};
  assert.throws(()=>rebuildUpgradePlan(plan,catalog),/没有适用/);
});

test("same-name local file changes require acknowledgement even when the catalog ID and variant match", () => {
  const {session}=fixture();
  session.recovery = { fingerprint:"original",volumes:[],requiredBytes:1,targets:[{targetId:"B",files:"one",canReuse:true}] };
  const next = structuredClone(session);
  next.plan.baselineId="B";
  next.identities.reverse();
  assert.equal(changedBaseline(session,next),false);
  next.recovery!.targets[0].files="two";
  assert.equal(changedBaseline(session,next),true);
});

test("recent history is opt-in, isolated by series and project, and never includes prompt, answer, or file paths", async t=>{
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(),"recent-"));
  process.env.LOCAL_AGENT_DATA_DIR=dir;
  t.after(()=>{
    if(previous) process.env.LOCAL_AGENT_DATA_DIR=previous;
    else delete process.env.LOCAL_AGENT_DATA_DIR;
    rmSync(dir,{recursive:true,force:true});
  });
  const {withHistory}=await import("@/features/benchmark/upgrade-history");
  const {freezeUpgrade,upgradeHistoryPage}=await import("@/features/benchmark/upgrade-store");
  const items = Array.from({length:5},()=>fixture().session);
  items[1].plan.input.pack.scope = {...scope,lineageId:"other"};
  items[2].plan.input.pack.scope = {...scope,projectId:"Project B"};
  items[4].jobs={};
  withHistory("write", h=>items.forEach(item=>h.put(item)));
  assert.equal(upgradeHistoryPage(new URLSearchParams()).recent,undefined);
  const recent=upgradeHistoryPage(new URLSearchParams({recent:"1"})).recent!;
  assert.deepEqual(recent.map(row=>row.id),[items[3].id,items[2].id,items[1].id]);
  assert.doesNotMatch(JSON.stringify(recent),/题目|sourceGroupId|outputText|files|recovery/);
  const source=items[3];
  const reuseOf={id:source.id,runId:source.jobs.evaluation!.runId};
  const input={...source.plan.input,reuseOf};
  const freeze=(data:unknown)=>freezeUpgrade(randomUUID(),{input:data},source.settings,source.policy);
  assert.throws(()=>freeze({...input,pack:items[1].plan.input.pack}),/系列/);
  assert.throws(()=>freeze({...input,pack:items[2].plan.input.pack}),/系列/);
  assert.throws(()=>freeze({...input,reuseOf:{...reuseOf,runId:"replaced"}}),/运行|原评测/);
});

test("a verified old failure takes priority over a generic request for new sources", async () => {
  const { nextComparisonStep } = await import("@/features/benchmark/UpgradePairEvidence");
  const { buildUpgradeReport } = await import("@/features/benchmark/upgrade-report");
  const base = buildUpgradeReport(upgradeReportFixture(1),defaultUpgradePolicy(),[]).scenarios[0];
  const scene = {...base, gaps:["supplement"], regressionPairs:1, regressionFailed:1};
  assert.match(nextComparisonStep(scene), /1 条旧错未通过/);
  assert.match(nextComparisonStep(scene,true), /fails 1 prior test/);
  assert.match(nextComparisonStep({...scene,regressionFailed:0,regressionPassed:1,verdict:"insufficient",sources:0,missing:0}), /旧错均已通过/);
});
