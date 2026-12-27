import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildUpgradePairs, type UpgradeChoice, type UpgradeVote } from "@/features/benchmark/upgrade-report";
import { canonicalChoice, peerAgreement, peerGroups } from "@/features/benchmark/peer-review";
import { calibrationReport } from "@/features/benchmark/review-calibration";
import { loraCases, sameRollbackValue } from "@/features/finetune/lora-retest";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function study() {
  const input = upgradeReportFixture(8,true);
  input.cases.forEach((c,i)=>{
    c.language={input:"ja",answer:"en",rubric:"translation",format:"plain",weight:1};
    c.holdout=i>=4;
  });
  const pairs = buildUpgradePairs(input);
  const votes:UpgradeVote[]=pairs.map((p,i)=>({
    pairId:p.id,choice:"candidate",reason:"private",
    check:{baseline:"pass",candidate:"pass",left:"baseline",
      judge: i===0 ? "baseline" : i===4 ? "tie" : i===5 ? "both-bad" : "candidate",
      evidence:{reviewerLanguage:"ja",quote:p.prompt,unavailable:""},
      binding:{digest:"d".repeat(64),modelRevision:"reviewer",promptVersion:"1"}},
  }));
  return {pairs,votes};
}

test("6.10 separate review queues preserve direction, format, region and holdout without using prior votes",()=>{
  const {pairs} = study();
  assert.deepEqual(peerGroups(pairs).map(x=>x.items.length),[4,4]);
  pairs[0].language!.input="fr";
  pairs[1].language!.format="regional";
  pairs[2].language!.locale="ja-JP";
  pairs[4].language!.rubric="grounded";
  pairs[5].language!.answer="zh";
  assert.equal(peerGroups(pairs).length,7);
});

test("6.10 skip repeat sources, leaked aliases, old failures and unverified model identity",()=>{
  const {pairs} = study();
  pairs[0].sourceGroupId=pairs[1].sourceGroupId;
  pairs[2].prompt=pairs[4].prompt;
  pairs[3].seen=true;
  pairs[5].candidateVerified=false;
  pairs[6].baseline!.outputTruncated=true;
  pairs[7].regressionId="old";
  const [dev,holdout]=peerGroups(pairs);
  assert.deepEqual([dev.items[0].number,dev.duplicateSources,dev.ineligible],[1,1,2]);
  assert.equal(holdout.items.length,0);
  assert.equal(holdout.ineligible,4);
});

test("6.10 canonicalize each independent order, never turn a tie, rejection or skip into an answer",()=>{
  for(const left of [false,true]) for(const right of [false,true]) {
    assert.equal(canonicalChoice(left?"b":"a",left),canonicalChoice(right?"b":"a",right));
    assert.equal(canonicalChoice(left?"a":"b",left),"candidate");
    for(const outcome of ["tie","skip","both-bad"] as const) assert.equal(canonicalChoice(outcome,right),outcome);
  }
});

test("6.11 results require two full ballots, exclude abstentions and never disclose any raw labels",()=>{
  const [row] = peerGroups(study().pairs);
  const first:UpgradeChoice[]=["candidate","baseline","tie","both-bad"];
  assert.equal(peerAgreement(row,first,first.slice(1)),null);
  assert.equal(peerAgreement(row,[],first),null);
  const agreed = peerAgreement(row,first,first)!;
  assert.deepEqual([agreed.summary.matched,agreed.summary.tied,agreed.summary.bothBad],[4,1,1]);
  assert.ok(agreed.summary.interval && agreed.summary.interval.low<60);
  const diff=peerAgreement(row,first,["baseline","skip","both-bad","both-bad"])!;
  assert.deepEqual(diff.disagreements,[1,3]);
  assert.deepEqual(diff.skipped,[2]);
  assert.equal(diff.summary.opposed,1);
  assert.equal(diff.summary.interval,null);
  assert.deepEqual([diff.summary.comparable,diff.summary.matched],[3,1]);
  assert.doesNotMatch(JSON.stringify(diff.summary),/candidate|baseline|source-|case-|private|回答|ja|old/);
  const none = peerAgreement(row,first,first.map(()=>"skip"))!;
  assert.equal(none.summary.comparable,0);
  assert.equal(none.summary.interval,null);
});

test("6.12 distinguish disagreement choices, holdout drift and one-source influence",()=>{
  const {pairs,votes} = study();
  const report=()=>calibrationReport(pairs,votes)!.groups[0];
  const {calibration, independent, agreementChange}=report();
  assert.deepEqual(calibration.directional,{baseline:1,candidate:0,bothBad:0,tie:0});
  assert.deepEqual(independent.directional,{baseline:0,candidate:0,bothBad:1,tie:1});
  assert.equal(agreementChange,-0.25);
  assert.ok(calibration.agreementRange);
  assert.ok(Math.abs(calibration.agreementRange.low - 2/3)<1e-6);
  assert.equal(calibration.agreementRange.high,1);
  votes[0].check!.candidate="fail";
  assert.equal(report().calibration.unverifiedFacts,1);
  assert.equal(report().calibration.agreementRange,null);
  assert.equal(report().agreementChange,null);
  votes[0].check!.candidate="pass";
  votes[0].check!.binding!.promptVersion="2";
  assert.equal(report().independent.agreementRange,null);
  assert.equal(report().agreementChange,null);
});

test("6.12 missing judge and repeated sources suppress unstable ranges",()=>{
  const {pairs,votes} = study();
  pairs[0].sourceGroupId=pairs[1].sourceGroupId;
  pairs[2].sourceGroupId=pairs[3].sourceGroupId;
  const calibration = calibrationReport(pairs,votes)!.groups[0].calibration;
  assert.equal(calibration.sources,2);
  assert.equal(calibration.agreementRange,null);
  assert.equal(calibrationReport(pairs,votes.slice(0,-1))!.groups[0].agreementChange,null);
});

test("6.13 multilingual holdout tags are explicit, optional and bounded",()=>{
  const sample=JSON.parse(readFileSync("docs/examples/lora-multilingual.json","utf8"));
  const cases=loraCases.parse(sample);
  assert.equal(new Set(cases.map(c=>c.language)).size,5);
  assert.equal(new Set(cases.map(c=>c.originalSourceGroupId ?? c.source)).size,5);
  for (const language of ["en","zh-Hant","zh-Hans-CN","es-419",undefined])
    assert(loraCases.safeParse([{...cases[0],language}]).success);
  for (const language of ["en_US","EN","fr-FR-u-foo","und","zxx","mul","ja\n","",null])
    assert(!loraCases.safeParse([{...cases[0],language}]).success);
});

test("6.14 rollback distinguishes changed wrong values from harmless spacing and key order",()=>{
  assert(sameRollbackValue('{"a":true,"b":1}','{ "b":1, "a":true }'));
  assert(!sameRollbackValue('{"a":7}','{"a":8}'));
  assert(!sameRollbackValue('{"a":7}', '{"a":8,"a":7}'));
  assert(!sameRollbackValue("not JSON", "not JSON!"));
  assert(!sameRollbackValue('{"a":"7"}','{"a":7}'));
});

test("6.11 disputed and skipped numbers use the same filtered positions as the existing reviewer queue",()=>{
  const {pairs}=study();
  pairs[0].canVote=false;
  pairs[3].canVote=false;
  const [dev, holdout]=peerGroups(pairs);
  assert.deepEqual(dev.items.map(r=>r.number),[1,2]);
  assert.deepEqual(holdout.items.map(r=>r.number),[3,4,5,6]);
  const review = peerAgreement(holdout,["baseline","tie","skip","candidate"],["candidate","tie","tie","candidate"])!;
  assert.deepEqual(review.disagreements,[3]);
  assert.deepEqual(review.skipped,[5]);
});

test("6.10–6.12 five localized independent review panels keep model-specific disagreements hidden until reveal",async()=>{
  const { createElement }=await import("react");
  const { renderToStaticMarkup }=await import("react-dom/server");
  const { JudgeAudit }=await import("@/features/benchmark/LanguageReview");
  const {pairs,votes}=study();
  for(const [locale,header,delta,bias] of [
    ["en","Two-person blind review","Holdout agreement change","Prefers baseline / candidate"],
    ["zh-CN","双人盲评","留出一致率变化","偏好当前 / 候选"],
    ["zh-TW","雙人盲評","留出一致率變化","偏好目前 / 候選"],
    ["ja","2人で匿名評価","検証一致率の変化","現行 / 候補を優先"],
    ["ko","2인 익명 평가","검증 일치율 변화","기존 / 후보 선호"],
  ] as const){
    const view=(revealed:boolean)=>renderToStaticMarkup(createElement(JudgeAudit,{pairs,votes,locale,en:locale==="en",revealed}));
    const hidden=view(false);
    assert(hidden.includes(header));
    assert(hidden.includes(delta));
    assert(!hidden.includes(bias));
    assert(!hidden.includes(pairs[0].baseline!.outputText!));
    assert(view(true).includes(bias));
  }
});
