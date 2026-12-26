import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { explanation } from "@/features/benchmark/decision-copy";
import { scoreChoice } from "@/lib/agent/benchmark-choice";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { publicShards, publicSource } from "@/features/benchmark/public-catalog";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy,
  type UpgradeReportInput, type UpgradeVote } from "@/features/benchmark/upgrade-report";
import {
  diagnosticSummary, filterInsights, hasCompletedReview, indexInsights, languageInsights, taskLanguages,
} from "@/features/benchmark/decision-insights";
import { LanguageComparison } from "@/features/benchmark/DecisionInsights";
import { UpgradeAnswerRows } from "@/features/benchmark/UpgradeAnswerRows";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function inspect(x: UpgradeReportInput, votes: UpgradeVote[] = []) {
  const pairs = buildUpgradePairs(x);
  const byPair = new Map(pairs.map(p => [p.id, p]));
  const report = buildUpgradeReport(x, defaultUpgradePolicy(), votes);
  const languages = taskLanguages(x);
  const scene = report.scenarios[0];
  const rows = indexInsights(scene, byPair, languages);
  return { pairs, byPair, scene, rows, report, languages };
}

test("diagnoses use failed prerequisites once and keep the original checks for inspection", () => {
  const x = upgradeReportFixture(5);
  const answers = ["bad", '{"wrong":42}', '{"n":"42"}', '{"n":0}', '{"n":42}'];
  for (const [i, sample] of x.log.results[1].samples.entries()) {
    const rule = x.log.personalCaseSnapshot![i].jsonRule!;
    const original = '{"n":42}';
    Object.assign(x.log.results[0].samples[i], {outputText:original}, evaluatePersonalJson(original, {...rule, exactKeys:true}, sample.itemId!));
    Object.assign(sample, {outputText: answers[i]}, evaluatePersonalJson(answers[i], {...rule, exactKeys:true}, sample.itemId!));
  }
  const { rows } = inspect(x);
  assert.deepEqual(diagnosticSummary(rows,false).candidate.primary, {parse:1, keys:1, type:1, value:1, pass:1});
  assert.equal(filterInsights(rows, {side:"baseline",reason:"keys"}).length, 0);
  assert.equal(filterInsights(rows, {reason:"keys",outcome:"regressed", search:"CASE-1"})[0].number, 2);
  assert.equal(filterInsights(rows, {search:"unknown"}).length, 0);
  assert.equal(rows[1].pair.candidate?.evaluation?.checks?.filter(c=>c.status==="fail").length, 2);
});

test("diagnostic downloads report retries, missing measurements and clipping without any identifiers or content", () => {
  const x = upgradeReportFixture(4);
  const secret = "private-value";
  const [retry, timeout, clipped] = x.log.results[1].samples;
  x.log.results[1].samples.pop();
  x.log.id = secret;
  x.log.results[1].modelIdentity!.requestedModel = secret;
  for (const item of x.log.results[1].samples) item.runtimeEvidence!.actualModel = secret;
  retry.outputText = secret;
  retry.priorAttempts = [{state:"timeout",elapsedMs:700}];
  Object.assign(timeout, {ok:false,dispatched:true,latencyMs:500,warning:"Timeout " + secret});
  clipped.finishReason = "length";
  x.log.personalCaseSnapshot![0].prompt = x.cases[0].prompt = secret;
  const { rows } = inspect(x);
  const summary = diagnosticSummary(rows, true);
  assert.equal(summary.adjusted, true);
  assert.equal(summary.candidate.requests.failedRequestMs, 1200);
  assert.equal(summary.candidate.requests.attemptedRequestMs, null);
  assert.deepEqual(summary.candidate.primary, { pass:1, timeout:1, clipped:1, missing:1 });
  assert.equal(filterInsights(rows, { subset:"retried" }).length,1);
  assert.doesNotMatch(JSON.stringify(summary), /private-value|case-|source-|题目|scenario|回答/);
});

test("prior failures separate recovered, regressed, failed, stable and unverified pairs", () => {
  const x = upgradeReportFixture(5);
  x.cases.forEach((item,i)=>item.regressionId = String(i));
  const [a,b] = x.log.results.map(g => g.samples);
  a[0].passed = false;
  b[1].passed = false;
  b[2].passed = a[2].passed = false;
  b[4].runtimeEvidence!.actualModel = "drift";
  const { rows } = inspect(x);
  assert.deepEqual(diagnosticSummary(rows,false).priorFailures,
    { improved:1, regressed:1, tied:1, "both-failed":1, unknown:1 });
  assert.equal(filterInsights(rows,{subset:"regression",outcome:"regressed"}).length,1);
  assert.equal(filterInsights(rows,{subset:"holdout"}).length,0);
});

test("changing grades across rounds flag a case once without counting missing calls as changes", () => {
  const x = upgradeReportFixture(3,false,2);
  x.log.results[0].samples[0].passed = false;
  x.log.results[0].samples.splice(2,1);
  const { rows } = inspect(x);
  assert.equal(diagnosticSummary(rows,false).unstableCases,1);
  assert.deepEqual(filterInsights(rows,{subset:"unstable"}).map(r=>r.pair.round),[1,2]);
});

test("decisive-source filter includes other verified rounds but excludes same-source development cases", () => {
  const x = upgradeReportFixture(5,false,2);
  for (const c of x.cases) c.critical = false;
  x.cases[4].holdout = false;
  x.log.personalCaseSnapshot![4].sourceGroupId = x.cases[4].sourceGroupId = x.cases[0].sourceGroupId;
  for (const i of [0,1]) {
    x.log.results[0].samples[i].passed = false;
    x.log.results[1].samples[6+i].passed = false;
  }
  const { scene, rows } = inspect(x);
  assert.equal(scene.influence,"pivotal");
  assert.equal(filterInsights(rows,{subset:"deciding"}).length,2);
  assert.ok(filterInsights(rows,{subset:"deciding"}).every(item => item.row.caseId==="case-0"));
});

function demo() {
  const x = upgradeReportFixture(4);
  for (const [i, snapshot] of x.log.personalCaseSnapshot!.entries()) {
    const locale = i<2?"en":"ja";
    const key = i===0 || i===3 ? "first" : "second";
    const shard = publicShards.find(v=>v.id==="belebele-"+locale)!;
    const id = shard.id+":"+key;
    const properties = {caseId:id, sourceGroupId:key, prompt:"question "+id, critical:false, holdout:false};
    Object.assign(x.cases[i],properties);
    Object.assign(snapshot,properties,{source:publicSource(shard)});
    delete snapshot.jsonRule;
    const rule = snapshot.choiceRule = {version:"choice-v1", shardId:shard.id, locale, itemKey:key,answer:"A"};
    Object.assign(x.cases[i],{source:snapshot.source,choiceRule:rule});
    for (const [j, group] of x.log.results.entries()) {
      const text = j===1 && i===3 ? "B" : i===2 ? "A and B" : "Ａ";
      Object.assign(group.samples[i], {outputText:text},scoreChoice(text,rule,snapshot.itemId));
    }
  }
  return x;
}

test("locale grades and translation differences use aligned item keys across shuffled rows", () => {
  const { report, pairs, languages, rows } = inspect(demo());
  const result = languageInsights(pairs, report, languages);
  assert.deepEqual(result.scores.map(r=>[r.shard.locale,r.baseline,r.candidate]),[["en",2,2],["ja",1,0]]);
  assert.deepEqual(result.comparison?.aligned.candidate, {both:0,neither:0,first:2,second:0});
  assert.equal(result.comparison?.aligned.baseline.first,1);
  assert.equal(result.comparison?.comparable,2);
  assert.equal(filterInsights(rows,{language:"ja", reason:"choice"}).length,1);
  assert.equal(filterInsights(rows,{language:"ja",reason:"label"}).length,1);
  const html = renderToStaticMarkup(createElement(LanguageComparison,{pairs,report,languages,en:true}));
  assert.match(html,/Matched translations/);
  assert.match(html,/question belebele-ja:first/);
});

test("unverified grades, altered originals and ambiguous keys never contribute to matched translations", () => {
  for (const scenario of ["source","answer","missing","duplicate","unverified","altered"]) {
    const x = demo();
    if (scenario==="source") x.log.personalCaseSnapshot![3].sourceGroupId = x.cases[3].sourceGroupId = "other";
    if (scenario==="answer") x.log.personalCaseSnapshot![3].choiceRule!.answer = "D";
    if (scenario==="missing") x.log.personalCaseSnapshot![3].source = "unverified";
    if (scenario==="unverified") x.log.results[1].samples[3].runtimeEvidence!.actualModel = "drift";
    if (scenario==="altered") x.log.results[1].samples[3].outputText = "A";
    const {pairs,report,languages} = inspect(x);
    if(scenario==="duplicate") pairs.push(pairs[3]);
    const result = languageInsights(pairs,report,languages);
    assert.equal(result.comparison?.comparable,1);
    const key = scenario==="altered" ? "unverified" : scenario;
    assert.equal(result.comparison?.excluded[key as keyof NonNullable<typeof result.comparison>["excluded"]],1,scenario);
  }
});

test("model-labelled preference answers stay hidden before review, after skip and without explicit reveal", () => {
  const x = upgradeReportFixture(1,true);
  const {scene,byPair,pairs,languages} = inspect(x);
  const pair = pairs[0];
  function markup(reveal: boolean, vote?: UpgradeVote) {
    return renderToStaticMarkup(createElement(UpgradeAnswerRows,{
      s:scene,input:x,byPair,languages,adjusted:false,en:true,reveal,requireHoldout:true,
      voteById:new Map(vote ? [[pair.id,vote]] : []),
    }));
  }
  const vote: UpgradeVote = {pairId:pair.id,choice:"baseline",reason:"private reason",
    check:{left:"candidate",baseline:"pass",candidate:"pass"}};
  assert.ok(hasCompletedReview(pair,vote));
  assert.equal(hasCompletedReview(pair,{...vote,check:undefined}),false);
  for(const html of [markup(false),markup(false,vote),markup(true,{...vote,choice:"skip"}),markup(true,{...vote,check:undefined})])
    assert.doesNotMatch(html,/回答old|回答new|private reason|Check configuration/);
  assert.match(markup(true,vote),/回答old/);
});

test("English report explanations preserve original text and user-defined strata", () => {
  const {scene} = inspect(demo());
  assert.equal(explanation(scene.reason,false), scene.reason);
  assert.equal(explanation(scene.reason,true),
    "Public tasks describe this sample only. Confirm with your own tasks before switching.");
  assert.equal(explanation("地域 · 文書 · 缺成对总耗时",true),"地域 · 文書 · Missing paired timing");
  assert.equal(explanation("Unknown historic status",true),"Unknown historic status");
});

test("failed requests, unavailable grades and frozen rule changes never count as verified choices", () => {
  for (const issue of ["unavailable", "error", "failed", "source", "missing-rule", "changed-key"] as const) {
    const x = demo();
    const sample = x.log.results[1].samples[3];
    if (issue === "error" || issue === "unavailable") sample.evaluation!.status = issue;
    if (issue === "failed") Object.assign(sample, {ok:false,dispatched:true});
    if (issue === "source") x.cases[3].source = "other";
    if (issue === "missing-rule") delete x.cases[3].choiceRule;
    if (issue === "changed-key") x.cases[3].choiceRule = {...x.cases[3].choiceRule!,answer:"C"};
    const {pairs,report,languages,rows} = inspect(x);
    assert.equal(rows.find(r=>r.number===4)?.candidate, issue === "failed" ? "failed" : "unknown", issue);
    const stats = languageInsights(pairs,report,languages);
    assert.equal(stats.comparison?.comparable,1,issue);
    assert.equal(stats.scores.find(s=>s.shard.locale==="ja")?.comparable,1,issue);
  }
});

test("saved choice mistakes retain their diagnosis but stay separate from fresh language checks",()=>{
  const x = demo();
  x.cases[3].regressionId = "a".repeat(64);
  x.cases[3].caseId = x.log.personalCaseSnapshot![3].caseId = "regression-a";
  const {pairs,report,languages,rows,scene,byPair} = inspect(x);
  assert.equal(filterInsights(rows,{subset:"regression",reason:"choice"}).length,1);
  assert.equal(languageInsights(pairs,report,languages).comparison?.comparable,1);
  const html = renderToStaticMarkup(createElement(UpgradeAnswerRows,{
    s:scene,input:x,byPair,languages,adjusted:false,en:true,reveal:false,requireHoldout:true,
    voteById:new Map(),sessionId:"archive",
  }));
  assert.match(html,/View the original failure/);
  assert.match(html,/Save this answer for retesting/);
});
