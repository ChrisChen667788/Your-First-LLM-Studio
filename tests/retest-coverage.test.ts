import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PreviousSample, RetestResults } from "@/features/benchmark/RetestCoverage";
import { retestBreakdown, retestCoverage } from "@/features/benchmark/retest-coverage";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function sample() {
  const {log} = upgradeReportFixture(5);
  return rebuildUpgradePlan({input: {
    pack: {label: "series", scope: {projectId: "work", lineageId: "days"}, cases: log.personalCaseSnapshot},
    baselineId: "old", candidateId: "new", rounds: 1, seed: "days", mode: "quick",
    holdoutPercent: 0, subset: "all", budget: {kind:"calls", calls:10},
  }});
}

test("sample coverage compares the same source, question and key even after renaming or resampling", () => {
  const prior = sample();
  const a = prior.selected;
  a[0].regressionId = "retired";
  a[1].regressionId = "still-active";
  const current = structuredClone(prior);
  const b = current.selected;
  b[0].caseId = "different-id";
  delete b[0].regressionId;
  b[2].jsonRule!.fields[0].equals = 14;
  current.population = b.slice(0, 4);
  current.selected = b.slice(0, 3);
  const result = retestCoverage(prior, current)!;
  assert.deepEqual([result.previous, result.retained, result.priorFailures, result.retainedFailures], [5, 2, 2, 1]);
  assert.deepEqual(result.changes.map(change => change.reason), ["ordinary", "changed", "outside", "removed"]);
  current.input.pack.scope!.lineageId = "elsewhere";
  assert.equal(retestCoverage(prior,current),null);
  current.input.pack.scope = undefined;
  prior.input.pack.scope = undefined;
  assert.equal(retestCoverage(prior,current),null);
});

function outcomes() {
  const input = upgradeReportFixture(6, false, 2);
  // Equal legacy IDs in offline worksheets must not group unrelated questions.
  for (const task of input.cases) task.regressionId = "legacy";
  const [a,b] = input.log.results;
  a.samples[0].passed = false;
  a.samples[2].passed = b.samples[2].passed = false;
  a.samples[4].passed = a.samples[5].passed = b.samples[4].passed = b.samples[5].passed = false;
  b.samples[6].passed = false;
  b.samples[9].dispatchUnknown = true;
  const scene = buildUpgradeReport(input,defaultUpgradePolicy(),[]).scenarios[0];
  const pairs = new Map(buildUpgradePairs(input).map(pair => [pair.id,pair]));
  return {scene,pairs};
}

test("prior failures count once per task and do not turn a missing round or conflicting results into a fix", () => {
  const {scene,pairs} = outcomes();
  const {items, counts} = retestBreakdown(scene.rows,pairs,2);
  assert.equal(items.length,6);
  assert.deepEqual(counts, {gain:1, mixed:1, miss:1, worse:1, unknown:1, both:1, human:0});
  assert.equal(items[0].caseId, "case-3");
  assert.equal(items.find(i => i.caseId === "case-0")!.passed, 2);
  assert.deepEqual(items.find(i=>i.caseId === "case-4")!.rounds.map(r=>r.state), ["both","unknown"]);
  assert.equal(retestBreakdown(scene.rows.slice(0,1),pairs,2).items[0].state,"unknown");
  assert.equal(retestBreakdown([scene.rows[0],scene.rows[0]],pairs,2).items[0].state,"unknown");
  assert.equal(scene.verdict,"both-fail");
});

test("blind, clipped and incomplete original answers cannot be presented as factual passes", () => {
  const {scene,pairs} = outcomes();
  const rows = scene.rows.filter(row=>row.caseId === "case-0");
  const pair = pairs.get(rows[0].pairId)!;
  pair.preference = true;
  assert.equal(retestBreakdown(rows,pairs,2).items[0].state,"human");
  pair.preference = false;
  pair.baseline!.outputTruncated = true;
  assert.equal(retestBreakdown(rows,pairs,2).items[0].state,"unknown");
  pair.baseline!.outputTruncated = false;
  pair.candidate!.outputText = "";
  assert.equal(retestBreakdown(rows,pairs,2).items[0].state,"unknown");
  pair.candidate!.outputText = "ok";
  pair.sameCase = false;
  assert.equal(retestBreakdown(rows,pairs,2).items[0].state,"unknown");
});

test("all five locales render sample changes and per-round controls without embedding raw answers", () => {
  const prior = sample();
  const current = {...prior, selected: prior.selected.slice(0,4)};
  const {scene,pairs} = outcomes();
  for (const [locale, title] of [["zh-CN","旧错复测"],["zh-TW","舊錯複測"],["en","Retested failures"],["ja","過去の誤答の再評価"],["ko","이전 오답 재평가"]] as const) {
    const html = renderToStaticMarkup(createElement(RetestResults, { locale, rows:scene.rows,pairs,runs:2,inspect:()=>{} }));
    assert.ok(html.includes(title));
    assert.doesNotMatch(html,/回答old|回答new/);
    assert.equal(html.match(/<button/g)?.length,12);
    const diff = renderToStaticMarkup(createElement(PreviousSample, {locale,prior,current}));
    assert.match(diff,/4\/5/);
    assert.ok(diff.includes(prior.selected[4].caseId));
  }
});

test("duplicate rows and stale summaries cannot turn matching completed grades into a pass", () => {
  const { scene, pairs } = outcomes();
  const rows = scene.rows.filter(row => row.caseId === "case-0");
  const duplicate = retestBreakdown([...rows, rows[0]], pairs, 2).items[0];
  assert.equal(duplicate.state, "unknown");
  assert.equal(duplicate.checked, 1);
  assert.equal(duplicate.rounds.length, 2);
  for (const stale of [
    { caseId: "renamed" }, { sourceGroupId: "different" }, { round: 2 }, { prompt: "changed" },
    { outcome: "tied" as const },
  ]) {
    const item = retestBreakdown([{ ...rows[0], ...stale }, rows[1]], pairs, 2).items[0];
    assert.equal(item.state, "unknown");
    assert.equal(item.passed, 1);
  }
  const pair = pairs.get(rows[0].pairId)!;
  pair.preference = true;
  const blind = retestBreakdown(rows, pairs, 2).items[0];
  assert.equal(blind.checked, 0);
  assert.deepEqual(blind.rounds.map(r => r.state), ["human", "human"]);
});
