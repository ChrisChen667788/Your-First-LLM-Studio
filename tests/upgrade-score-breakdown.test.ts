import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { scoreChoice } from "@/lib/agent/benchmark-choice";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { exportUpgradePackage, inspectPackage, replayPrivate } from "@/features/benchmark/upgrade-portable";
import { summarySchema } from "@/features/benchmark/upgrade-portable-schema";
import { reportInput, type UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { missingEvidence } from "@/features/benchmark/upgrade-score-breakdown";
import { UpgradeScoreBreakdown } from "@/features/benchmark/UpgradeScoreBreakdown";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function mixed() {
  const { log, cases, baselineId, candidateId } = upgradeReportFixture(6, false, 2);
  const entries = log.personalCaseSnapshot!;
  for (const [i, locale] of [[2, "ja"], [3, "fr"]] as const) {
    const task = entries[i];
    delete task.jsonRule;
    task.choiceRule = { version: "choice-v1", shardId: "mmmlu-" + locale, locale,
      itemKey: "mmmlu.marketing.158", answer: "B" };
    task.sourceGroupId = "shared-public";
  }
  entries[4].sourceGroupId = entries[5].sourceGroupId = "shared-private";
  for (const [j, group] of log.results.entries()) {
    group.samples.forEach((sample, i) => {
      const task = entries[Math.floor(i / log.runs)];
      const text = task.choiceRule ? j ? "A" : "B" : i < 2 && !j ? '{"n":13}' : '{"n":42}';
      Object.assign(sample, { outputText: text }, task.choiceRule ? scoreChoice(text, task.choiceRule, task.itemId)
        : evaluatePersonalJson(text, task.jsonRule!, task.itemId));
    });
  }
  const plan = rebuildUpgradePlan({input: {
    pack: { label: "private-name", cases: entries.map((task, i) => ({...cases[i], ...task,
      ...(i === 0 && {previousRun: {holdout:false, regressionId:"prior-failure"}}) })) },
    seed: "example", baselineId, candidateId, mode: "stratified", holdoutPercent: 100, subset: "all",
    rounds: log.runs, budget:{kind:"calls",calls:24},
  }}, [], ["source-1"]);
  plan.manifestDigest = "fixture";
  const detail: UpgradeDetail = {
    pilot:null, progress:null, evaluation:log,
    session: { id:"unit", createdAt:"now", settings:{maxTokens:128, contextWindow:4096,
      changeKind:"model", thinkingMode:"standard"},
      plan, votes:[], jobs:{}, revisions:[], policy:{...defaultUpgradePolicy(), requireHoldout:false},
      identities:[log.results[0].modelIdentity!,log.results[1].modelIdentity!] },
  };
  return {detail, input:reportInput(detail.session, log), policy:detail.session.policy};
}

test("paired passes distinguish prior errors, seen private, new private and public translations in every view", () => {
  const {detail,input,policy} = mixed();
  const scene = buildUpgradeReport(input,policy,[]).scenarios[0];
  const scores = scene.breakdown!;
  assert.deepEqual(scores.regression,{planned:2,sources:1,rules:2,comparable:2,baseline:0,candidate:2,reviewed:0});
  assert.equal(scores.seen.planned,2);
  assert.deepEqual(scores.fresh,{planned:4,sources:1,rules:4,comparable:4,baseline:4,candidate:4,reviewed:0});
  assert.deepEqual(scores.public,{planned:4,sources:1,rules:4,comparable:4,baseline:4,candidate:0,reviewed:0});
  assert.equal(scene.sources,1);
  assert.equal(scene.verdict,"insufficient");
  const html = renderToStaticMarkup(createElement(UpgradeScoreBreakdown,{value:scores}));
  for (const label of ["旧错复测","已见私题","新私题","公开参考"]) assert.ok(html.includes(label));
  const summary = inspectPackage(exportUpgradePackage(detail,"summary"));
  if (summary.kind !== "summary") assert.fail();
  assert.deepEqual(summary.data.scenarios[0].breakdown,scores);
  assert.doesNotMatch(JSON.stringify(summary),/case-|private-name|shared-|prior-failure|题目|发票/);
  const bad = structuredClone(summary.data);
  bad.scenarios[0].breakdown!.fresh.candidate++;
  assert.throws(()=>summarySchema.parse(bad));
  const archive = inspectPackage(exportUpgradePackage(detail,"private"));
  if (archive.kind !== "private") assert.fail();
  const replay = replayPrivate(archive.data);
  assert.equal(replay.inferenceCalls,0);
  assert.deepEqual(replay.report.scenarios[0].breakdown,scores);
  assert.equal(replay.report.scenarios[0].verdict,scene.verdict);
  assert.equal(archive.data.frozenVerdicts[0].verdict,scene.verdict);
});

test("a reference score can neither veto a private switch nor conceal a private critical failure", () => {
  const {input,policy} = mixed();
  policy.minSources = 1;
  assert.equal(buildUpgradeReport(input,policy,[]).scenarios[0].verdict,"replace");
  // A changed pass bit alone is an invalid receipt, not a wrong answer.
  // Produce a genuine failed grade under the original rule and item identity.
  const sample = input.log.results[1].samples[8];
  const item = input.log.personalCaseSnapshot!.find(task => task.itemId === sample.itemId)!;
  const outputText = '{"n":13}';
  Object.assign(sample, {outputText}, evaluatePersonalJson(outputText, item.jsonRule!, item.itemId));
  const scene = buildUpgradeReport(input,policy,[]).scenarios[0];
  assert.equal(scene.verdict,"both-fail");
  assert.ok(scene.decidingIds.every(id => !scene.rows.find(row => row.pairId===id)?.caseId.match(/case-[23]/)));
});

test("new material estimates keep both sides and all rounds; a partial pair is pending, never a paired pass", () => {
  const {input,policy} = mixed();
  input.log.results[1].samples.pop();
  const scene = buildUpgradeReport(input,policy,[]).scenarios[0];
  assert.deepEqual(scene.breakdown!.fresh,{planned:4,sources:1,rules:4,comparable:3,baseline:3,candidate:3,reviewed:0});
  const missing = missingEvidence(scene,new Map(buildUpgradePairs(input).map(p=>[p.id,p])),policy.minSources,input.runs);
  assert.equal(missing.required.length,1);
  assert.equal(missing.required[0].caseId,"case-5");
  assert.equal(missing.required[0].round,2);
  assert.equal(missing.missingSides,1);
  assert.equal(missing.newSourceCalls,8);
  assert.equal(scene.verdict,"insufficient");
});

test("held-back critical tasks block a positive verdict and keep their keys private", () => {
  const {detail,policy} = mixed();
  const plan = detail.session.plan;
  plan.population.push({...plan.population[0], caseId:"private-omitted",critical:true});
  policy.minSources = 1;
  const input = reportInput(detail.session,detail.evaluation!);
  const scene = buildUpgradeReport(input,policy,[]).scenarios[0];
  assert.deepEqual(scene.excludedRequired,["private-omitted"]);
  assert.equal(scene.verdict,"insufficient");
  assert.equal(missingEvidence(scene,new Map(),policy.minSources,input.runs).excludedCalls,4);
  assert.doesNotMatch(JSON.stringify(exportUpgradePackage(detail,"summary")),/private-omitted/);
  const archive = inspectPackage(exportUpgradePackage(detail,"private"));
  if (archive.kind !== "private") assert.fail();
  assert.equal(replayPrivate(archive.data).report.scenarios[0].verdict,"insufficient");
});

test("development-only archives, prior failures and previous exposure cannot establish a fresh gain", () => {
  const input = upgradeReportFixture(4);
  input.cases.forEach((row,i) => {
    row.holdout = false;
    if (i === 0) row.regressionId = "prior";
    if (i === 1) row.seen = true;
    if (i === 3) row.seen = false;
  });
  const policy = {...defaultUpgradePolicy(),requireHoldout:false};
  const scene = buildUpgradeReport(input,policy,[]).scenarios[0];
  assert.equal(scene.verdict,"insufficient");
  assert.equal(scene.sources,1);
  assert.equal(scene.breakdown!.unknown.planned,1);
  for (const row of input.cases) row.regressionId = "prior-" + row.caseId;
  policy.minSources = 1;
  assert.equal(buildUpgradeReport(input,policy,[]).scenarios[0].verdict,"insufficient");
});

test("personal reviews are not counted as rule grades or billable generation", () => {
  const input = upgradeReportFixture(2,true);
  const pairs = buildUpgradePairs(input);
  const policy = defaultUpgradePolicy();
  const scene = buildUpgradeReport(input,policy,[{pairId:pairs[0].id,choice:"tie",reason:""}]).scenarios[0];
  assert.deepEqual(scene.breakdown!.fresh,{planned:2,sources:2,rules:0,comparable:0,baseline:0,candidate:0,reviewed:1});
  const gaps = missingEvidence(scene,new Map(pairs.map(pair=>[pair.id,pair])),3,1);
  assert.equal(gaps.missingSides,0);
  assert.equal(gaps.required.length,1);
});

test("an unconfirmed adapter cannot count as a comparable pass during a model switch", () => {
  const input = upgradeReportFixture(3);
  Object.assign(input.log.results[1].modelIdentity!,{adapterId:"choice",adapterDigest:"revision"});
  const scene = buildUpgradeReport(input,defaultUpgradePolicy(),[]).scenarios[0];
  assert.equal(scene.verdict,"insufficient");
  assert.equal(scene.breakdown!.fresh.comparable,0);
  assert.equal(scene.strictPasses!.candidate,0);
});

test("a required regression from a public question gates a switch; ordinary references never veto it", () => {
  const {input,policy}=mixed();
  policy.minSources=1;
  const candidate=input.log.results[1];
  const reference=input.cases.find(row=>row.choiceRule)!;
  const snapshot=input.log.personalCaseSnapshot!.find(row=>row.caseId===reference.caseId)!;
  const samples=candidate.samples;
  candidate.samples=samples.filter(s=>s.itemId!==snapshot.itemId);
  const ordinary=buildUpgradeReport(input,policy,[]).scenarios[0];
  assert.equal(ordinary.verdict,"replace");
  assert.equal(ordinary.breakdown!.public.comparable,2);
  reference.regressionId="explicit-retest";
  assert.equal(buildUpgradeReport(input,policy,[]).scenarios[0].verdict,"insufficient");
  candidate.samples=samples;
  const retained=buildUpgradeReport(input,policy,[]).scenarios[0];
  assert.notEqual(retained.verdict,"replace");
  assert.equal(retained.regressionFailed,2);
  assert.ok(retained.decidingIds.some(id=>retained.rows.find(row=>row.pairId===id)?.caseId===reference.caseId));
});
