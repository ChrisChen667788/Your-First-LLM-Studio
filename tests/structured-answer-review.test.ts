import test from "node:test";
import assert from "node:assert/strict";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { reviewFencedAnswer } from "@/features/benchmark/structured-answer-review";
import { ruleGrade } from "@/features/benchmark/upgrade-accounting";
import { citationOutcome, matchedCitationPack } from "@/features/benchmark/long-context";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { upgradeReportFixture, scoreFrozenFixture } from "./fixtures/upgrade-report";

function measured() {
  const input = upgradeReportFixture();
  input.frozen = {
    maxTokens: 128,
    identities: [input.log.results[0].modelIdentity!, input.log.results[1].modelIdentity!],
  };
  input.cases.forEach((item, i) => {
    item.jsonRule = input.log.personalCaseSnapshot![i].jsonRule;
  });
  scoreFrozenFixture(input);
  return input;
}

test("a contradictory JSON answer, revision or dispatch cannot authorize a replacement", () => {
  for (const kind of ["changed", "version", "dispatch", "config", "missing", "truncated", "manual"]) {
    const input = measured();
    const report = () => buildUpgradeReport(input, defaultUpgradePolicy(), []).scenarios[0];
    assert.equal(report().verdict, "replace");
    const sample = input.log.results[1].samples[0];
    if (kind === "changed") sample.outputText = '{"n":-1}';
    if (kind === "missing") delete sample.outputText;
    if (kind === "truncated") sample.outputTruncated = true;
    if (kind === "dispatch") sample.dispatchUnknown = true;
    if (kind === "version") sample.evaluation!.evaluatorVersion = "0";
    if (kind === "config") sample.evaluation!.configId = "another";
    if (kind === "manual") sample.outputText = '{"n":9007199254740999}';
    const before = JSON.stringify(input);
    assert.equal(report().verdict, "insufficient", kind);
    const pair = buildUpgradePairs(input)[0];
    assert.equal(ruleGrade(pair, "baseline"), "pass");
    assert.equal(ruleGrade(pair, "candidate"), "unverified");
    assert.equal(JSON.stringify(input), before);
  }
});

test("a fence cannot conceal unsupported fields or turn a strict failure into a pass", () => {
  const rule = matchedCitationPack(12).cases[3].jsonRule!;
  const sample = measured().log.results[0].samples[0];
  const check = (text: string) => {
    sample.outputText = "```json\r\n" + text + "\r\n```";
    Object.assign(sample, evaluatePersonalJson(sample.outputText, rule, sample.itemId!));
    const result = reviewFencedAnswer(sample, rule);
    assert.equal(sample.passed, false);
    assert.equal(sample.evaluation?.checks?.[0].actual, "Markdown fence");
    return result?.kind;
  };
  assert.equal(check('{"answer":null,"quote":null}'), "wrapper");
  assert.equal(check('{"answer":"青瓦七号","quote":"器材室"}'), "invented");
  assert.equal(check('{"quote":null}'), "fields");
  assert.equal(check('{"quote":null,"answer":null,"answ\\u0065r":"other"}'), undefined);
  sample.finishReason = "stop";
  Object.assign(sample.runtimeEvidence!, { submittedInputTokens: 30, inputTruncated: false });
  assert.equal(citationOutcome(sample, 4096, true), "format");
  sample.dispatchUnknown = true;
  assert.equal(check('{"answer":null,"quote":null}'), undefined);
  assert.equal(citationOutcome(sample, 4096, true), "unknown");
  sample.dispatchUnknown = false;
  sample.outputTruncated = true;
  assert.equal(check('{"answer":null,"quote":null}'), undefined);
});

test("a different wrong value cannot inherit a prior field-level explanation", () => {
  const input = measured(),
    sample = input.log.results[0].samples[0];
  sample.outputText = '{"n":13}';
  Object.assign(sample, evaluatePersonalJson(sample.outputText, input.cases[0].jsonRule!, sample.itemId!));
  assert.equal(ruleGrade(buildUpgradePairs(input)[0], "baseline"), "wrong");
  sample.outputText = '{"n":14}';
  assert.equal(buildUpgradePairs(input)[0].baseline?.evaluation, undefined);
  assert.equal(sample.evaluation?.checks?.at(-1)?.actual, "13");
  assert.equal(ruleGrade(buildUpgradePairs(input)[0], "baseline"), "unverified");
});
