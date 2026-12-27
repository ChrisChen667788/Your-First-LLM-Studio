import assert from "node:assert/strict";
import test from "node:test";
import {
  canTrace,checkDecisionReturn,difference,filterReturnRows,nextReturnRows,policyGroups,
} from "@/features/benchmark/decision-return";
import { buildUpgradePairs } from "@/features/benchmark/upgrade-report";
import { returnFixture,sealDecision,visibleScene } from "./fixtures/decision-return";
import { scoreFrozenFixture } from "./fixtures/upgrade-report";

type Detail=ReturnType<typeof returnFixture>;
function pair() {
  const prior=returnFixture();
  return [prior,returnFixture(prior)] as const;
}
async function replay(prior:Detail,now:Detail,allow=false) {
  const result=await checkDecisionReturn(visibleScene(now),prior,allow);
  if("issue" in result) assert.fail(result.issue);
  return result.result;
}

test("8.5 · original and exact linked evaluation are distinct and local",async()=>{
  const [a,b]=pair();
  assert.equal(canTrace(a.session,a.evaluation!),false);
  assert.equal(canTrace(b.session,b.evaluation!),true);
  const active=visibleScene(b);
  for(const prev of [b,returnFixture(),{...a,evaluation:null}])
    assert.deepEqual(await checkDecisionReturn(active,prev),{issue:"link"});
  a.evaluation!.runId="other-run";
  assert.deepEqual(await checkDecisionReturn(active,a),{issue:"link"});
});
test("8.5 · no cross-project or cross-lineage replay",async()=>{
  const [a,b]=pair();
  for(const key of ["projectId","lineageId"] as const) {
    const unrelated=structuredClone(a);
    unrelated.session.plan.input.pack.scope![key]="elsewhere";
    sealDecision(unrelated);
    assert.deepEqual(await checkDecisionReturn(visibleScene(b),unrelated),{issue:"scope"});
  }
});
test("8.5 · stale settings or votes cannot be compared to a mismatched on-screen verdict",async()=>{
  const [a,b]=pair();
  const active=visibleScene(b);
  a.session.policy.minGain=.6;
  assert.deepEqual(await checkDecisionReturn(active,a),{issue:"manifest"});
  sealDecision(a);
  active.scene.verdict="replace";
  assert.deepEqual(await checkDecisionReturn(active,a),{issue:"anchor"});
});
test("8.5 · block retryable reports, supplements and partial versions",async()=>{
  const [a,b]=pair();
  a.session.jobs.evaluation!.retryable=true;
  assert.deepEqual(await checkDecisionReturn(visibleScene(b),a),{issue:"unfinished"});
  b.session.plan.input.supplementOf=a.session.id;
  assert.equal(canTrace(b.session,b.evaluation!),false);
  a.session.jobs.evaluation!.retryable=false;
  a.session.plan.totalCalls--;
  assert.deepEqual(await checkDecisionReturn(visibleScene(b),a),{issue:"unfinished"});
});
test("8.5 · skipped blind reviews are not consent, complete accounts require a separate reveal",async()=>{
  const a=returnFixture(undefined,true),b=returnFixture(a),active=visibleScene(b);
  assert.deepEqual(await checkDecisionReturn(active,a,true),{issue:"blind"});
  a.session.votes=buildUpgradePairs(visibleScene(a).input).map(({id})=>({
    pairId:id,choice:"tie",reason:"",check:{left:"baseline",baseline:"pass",candidate:"pass"},
  }));
  assert.deepEqual(await checkDecisionReturn(active,a),{issue:"consent"});
  await replay(a,b,true);
  a.session.votes[0].choice="skip";
  assert.deepEqual(await checkDecisionReturn(active,a,true),{issue:"blind"});
});

test("8.6 · swapping thresholds on equal frozen answer sets explains the category change without writes",async()=>{
  const [a,b]=JSON.parse(JSON.stringify(pair())) as [Detail,Detail];
  const snapshot=structuredClone([a,b]);
  const r=await replay(a,b);
  assert.equal(r.pattern,"policy");
  assert.deepEqual([r.before.verdict,r.previousUnderNew?.verdict,r.currentUnderOld?.verdict,r.now.verdict],
    ["replace","retain","replace","retain"]);
  assert.deepEqual([a,b],snapshot);
});
test("8.6 · when criteria are identical and waits increase, the record changes the decision",async()=>{
  const [a,b]=pair();
  b.session.policy.minGain=.1;
  for(const s of b.evaluation!.results[1].samples) s.latencyMs=4200;
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(r.pattern,"run");
  assert.deepEqual(r.trials,[]);
});
test("8.6 · interaction, masked and unchanged outcomes use all four cells",()=>{
  assert.equal(difference("replace","both-fail","replace","retain"),"mixed");
  assert.equal(difference("replace","replace","retain","replace"),"masked");
  assert.equal(difference("retain","retain","retain","retain"),"unchanged");
  assert.equal(difference("replace","insufficient","replace","retain"),"unproven");
});
test("8.6 · seen sources reduce the minimum, repeat generations never fill this gap",async()=>{
  const [a,b]=pair();
  b.session.plan.input.reviewedSources=["source-0","source-1","source-2","source-3"];
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(r.pattern,"unproven");
  assert.equal(r.now.sources,2);
  assert.equal(r.needed,1);
  assert.equal(filterReturnRows(r.tasks.rows,"coverage").length,4);
});
test("8.6 · independent confirmation disables post-hoc replays and trials",async()=>{
  const [a,b]=pair();
  a.session.policy.decisionScope="confirmation";
  a.session.policy.latencyWeight=0;
  sealDecision(a);
  const r=await replay(a,b);
  assert.equal(r.pattern,"locked");
  assert.equal(r.previousUnderNew,null);
  assert.equal(r.currentUnderOld,null);
  assert.deepEqual(r.trials,[]);
});

test("8.7 · case ids can change but the question text cannot",async()=>{
  const [a,b]=pair();
  b.session.plan.selected[0].caseId=b.evaluation!.personalCaseSnapshot![0].caseId="renamed";
  b.session.plan.selected[1].prompt=b.evaluation!.personalCaseSnapshot![1].prompt="different";
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(r.tasks.rows[0].kind,"common");
  assert.equal(r.tasks.rows[1].kind,"added");
  assert.equal(r.tasks.unmatched,1);
});
test("8.7 · changing only the rubric flags a regrade rather than a different question",async()=>{
  const [a,b]=pair();
  b.session.plan.selected[0].jsonRule!.exactKeys=true;
  scoreFrozenFixture(visibleScene(b).input);
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(filterReturnRows(r.tasks.rows,"rule").length,1);
  assert.equal(r.tasks.rows[0].action,"rubric");
  assert.equal(r.tasks.unmatched,0);
});
test("8.7 · ambiguous duplicates cannot manufacture matches",async()=>{
  const [a,b]=pair();
  for(const rows of [b.session.plan.selected,b.evaluation!.personalCaseSnapshot!]) {
    rows[1].sourceGroupId=rows[0].sourceGroupId;
    rows[1].prompt=rows[0].prompt;
  }
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(r.tasks.rows[0].kind,"uncertain");
  assert.equal(r.tasks.rows[1].kind,"uncertain");
  assert.equal(r.tasks.unmatched,2);
});
test("8.7 · task status and run settings are separate changes",async()=>{
  const [a,b]=pair();
  b.session.settings.maxTokens=256;
  b.session.plan.selected[0].critical=true;
  sealDecision(b);
  const r=await replay(a,b);
  assert.deepEqual(r.config.changed,["maxTokens"]);
  assert.equal(r.tasks.rows[0].criticalChanged,true);
});
test("8.7 · promoting an earlier candidate changes the meaning of retain",async()=>{
  const [a,b]=pair();
  const plan=b.session.plan;
  [plan.baselineId,plan.candidateId]=[plan.candidateId,plan.baselineId];
  plan.input.baselineId=plan.baselineId;plan.input.candidateId=plan.candidateId;
  b.session.identities.reverse();
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(r.config.baseline,"promoted");
  assert.equal(r.config.candidate,true);
});
test("8.8 · evidence-only rollback flags formerly excluded tasks",async()=>{
  const [a,b]=pair();
  b.session.plan.selected[0].partition="development";
  b.session.policy.requireHoldout=false;
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(r.tasks.rows[0].excluded,true);
  assert.equal(r.trials.find(t=>t.key==="evidence")?.result.sources,5);
});
test("8.8 · gate changes produce both a grouped trial and per-task failure signal",async()=>{
  const [a,b]=pair();
  b.session.policy.maxLatencyMs=300;
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(r.now.hard,12);
  assert.equal(r.trials.find(t=>t.key==="gates")?.result.hard,0);
  assert.equal(filterReturnRows(r.tasks.rows,"hard").length,6);
});
test("8.8 · conflicting criteria are restored one group at a time",async()=>{
  const [a,b]=pair();
  Object.assign(b.session.policy,{maxQualityLoss:.1,minimumQuality:.8,minSources:5,
    maxLatencyMs:8000,qualityWeight:90,latencyWeight:10});
  sealDecision(b);
  const r=await replay(a,b);
  assert.deepEqual(r.trials.map(t=>t.key),Object.keys(policyGroups));
  assert.equal(r.trials.find(t=>t.key==="quality")?.result.score,.1);
  assert.equal(r.trials.find(t=>t.key==="weighting")?.result.score,.2);
  assert.equal(r.trials.find(t=>t.key==="weighting")?.result.verdict,"retain");
  assert.equal(r.currentUnderOld?.verdict,"replace");
});
test("8.8 · weight changes explain score differences for the same output",async()=>{
  const [a,b]=pair();
  b.session.policy.latencyStepMs=4000;
  sealDecision(b);
  const r=await replay(a,b);
  assert.equal(filterReturnRows(r.tasks.rows,"score").length,6);
  assert.equal(r.trials.find(t=>t.key==="weighting")?.result.score,r.before.score);
});
test("8.8 · a changed minimum alone reverses the trial",async()=>{
  const r=await replay(...pair());
  assert.deepEqual(r.differences,[{key:"minGain",from:.1,to:.5}]);
  assert.equal(r.trials.length,1);
  assert.equal(r.trials[0].altered,true);
});
test("8.9 · repeated runs are grouped and only current rows can be inspected",async()=>{
  const [a,b]=pair();
  const r=await replay(a,b);
  assert.equal(r.tasks.rows.length,6);
  assert.equal(filterReturnRows(r.tasks.rows,"common").length,6);
  assert.ok(r.tasks.rows.every(t=>t.pairId.includes(b.evaluation!.id)));
  assert.equal(JSON.stringify(r).includes("private-test-canary"),false);
});
test("8.9 · uncertain dispatch is reviewed first and targets the relevant generation",async()=>{
  const [a,b]=pair();
  b.evaluation!.results[1].samples[3].dispatchUnknown=true;
  const r=await replay(a,b);
  const queue=nextReturnRows(r.tasks.rows);
  assert.equal(queue[0].action,"dispatch");
  assert.equal(queue[0].ordinal,2);
  assert.equal(queue[0].round,2);
  assert.equal(filterReturnRows(queue,"uncertain").length,1);
  assert.equal(r.tasks.rows[0].ordinal,1);
});
