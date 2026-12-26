import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { scoreChoice } from "@/lib/agent/benchmark-choice";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { inspectLoraQuality, loraAttributionGap } from "@/features/benchmark/lora-quality";
import { LoraQualityPanel } from "@/features/benchmark/LoraQualityPanel";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { publicShards, publicSource } from "@/features/benchmark/public-catalog";

function fixture(publicTask = true, rounds = 2) {
  const input = upgradeReportFixture(4,false,rounds);
  input.changeKind = "lora";
  const revision = "a".repeat(64);
  input.loraTemplates = { baseline:"c".repeat(64), candidate:"c".repeat(64) };
  for(const [i, group] of input.log.results.entries()) {
    const adapter = i===0 ? {} : {adapterId:"checkpoint",adapterDigest:"b".repeat(64)};
    Object.assign(group.modelIdentity!, {quantization:"4-bit",artifactRevision:revision,repository:"base",...adapter});
    for(const sample of group.samples) {
      Object.assign(sample.runtimeEvidence!, { actualArtifactRevision:revision, actualAdapterId:adapter.adapterId ?? null,
        actualAdapterDigest:adapter.adapterDigest ?? null, actualQuantization:"4bit",runtimeFingerprint:"v1",templateSha256:"c".repeat(64) });
    }
  }
  for(const [i, snapshot] of input.log.personalCaseSnapshot!.entries()) {
    const locale = i%2 === 0 ? "ja" : "en";
    const itemKey = i<2?"first":"second";
    if (publicTask) {
      const shard = publicShards.find(s=>s.id==="belebele-"+locale)!;
      const properties = { caseId:shard.id+":"+itemKey, sourceGroupId:"one-passage", critical:false, holdout:false };
      Object.assign(input.cases[i],properties);
      Object.assign(snapshot,properties,{source:publicSource(shard)});
      delete snapshot.jsonRule;
      snapshot.choiceRule = {version:"choice-v1",answer:"A",locale,itemKey,shardId:shard.id};
    }
    Object.assign(input.cases[i],{source:snapshot.source,choiceRule:snapshot.choiceRule});
    for(const [j, group] of input.log.results.entries()) {
      for(const sample of group.samples.filter(s=>s.itemId===snapshot.itemId)) {
        const answer = publicTask ? ((j===0)===(locale==="ja") ? "A" : "B") : (j===1 ? '{"n":42}' : '{"n":43}');
        const grade = snapshot.choiceRule ? scoreChoice(answer,snapshot.choiceRule,snapshot.itemId) :
          evaluatePersonalJson(answer,snapshot.jsonRule!,snapshot.itemId);
        Object.assign(sample,{outputText:answer},grade);
      }
    }
  }
  return input;
}

test("LoRA choice outcomes separate locale regressions and share a passage across variants and rounds", () => {
  const x = fixture();
  const pairs = buildUpgradePairs(x);
  const diagnostics = inspectLoraQuality(x,pairs);
  assert.deepEqual(diagnostics.problems,[]);
  assert.equal(diagnostics.rows.length,0);
  assert.equal(diagnostics.holdoutSources,0);
  assert.equal(diagnostics.choices.planned,8);
  assert.equal(diagnostics.choices.sources,1);
  assert.deepEqual(diagnostics.choices.languages.map(g=>[g.shardId,g.improved,g.regressed]), [
    ["belebele-ja",0,4],["belebele-en",4,0],
  ]);
  const policy = {...defaultUpgradePolicy(),minSources:1,requireHoldout:false};
  assert.match(loraAttributionGap(x,pairs,policy)!,/公开选择题/);
  assert.equal(buildUpgradeReport(x,policy,[]).scenarios[0].verdict,"insufficient");
  const html = renderToStaticMarkup(createElement(LoraQualityPanel, {input:x,pairs,isEnglish:true}));
  assert.match(html,/Regressed 4/);
  assert.doesNotMatch(html,/Valid JSON|Only subjective tasks/);
});

test("wrong saved choice grades, missing originals, clipped responses and prior failures cannot inflate LoRA gains", () => {
  const x = fixture();
  x.log.results[1].samples[2].outputText = "B";
  delete x.log.results[0].samples[3].outputText;
  x.log.results[1].samples[6].outputTruncated = true;
  x.cases[0].regressionId="old";
  const result = inspectLoraQuality(x,buildUpgradePairs(x));
  assert.equal(result.choices.languages.find(g=>g.shardId==="belebele-en")?.unknown,3);
  assert.equal(result.choices.languages.find(g=>g.shardId==="belebele-en")?.improved,1);
  assert.equal(result.choices.regressions,2);
  assert.equal(result.choices.sources,1);
});

test("LoRA attribution rejects a moving base reference, template drift and asymmetric runtime output limits", () => {
  for(const kind of ["base","template","drift","output"]) {
    const x = fixture(false,1);
    const policy = defaultUpgradePolicy();
    assert.equal(buildUpgradeReport(x,policy,[]).scenarios[0].verdict,"replace");
    for(const [j,g] of x.log.results.entries()) {
      if(kind==="base") g.modelIdentity!.artifactRevision = "main";
      for(const [i,s] of g.samples.entries()) {
        const evidence = s.runtimeEvidence!;
        if(kind==="base") evidence.actualArtifactRevision="main";
        if(kind==="template" && j) evidence.templateSha256 = "d".repeat(64);
        if(kind==="drift" && i) evidence.templateSha256 = "e".repeat(64);
        if(kind==="output" && j) evidence.actualOutputBudget = s.outputBudgetTokens;
      }
    }
    assert.notEqual(buildUpgradeReport(x,policy,[]).scenarios[0].verdict,"replace",kind);
    assert.ok(inspectLoraQuality(x,buildUpgradePairs(x)).problems.length>0,kind);
  }
});
