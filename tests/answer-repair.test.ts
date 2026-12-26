import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { scoreChoice } from "@/lib/agent/benchmark-choice";
import { repairStep, replayAnswer, requestOrdinal, savedTask, retryScope } from "@/features/benchmark/answer-repair";
import { diagnosticSummary, indexInsights, taskLanguages } from "@/features/benchmark/decision-insights";
import { publicShards, publicSource } from "@/features/benchmark/public-catalog";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("a missing key can be graded again without changing the score, history or request count", () => {
  const input = upgradeReportFixture(1);
  const sample = input.log.results[1].samples[0];
  const rule = input.log.personalCaseSnapshot![0].jsonRule!;
  const answer = '{"other":42}';
  Object.assign(sample, { outputText: answer }, evaluatePersonalJson(answer, rule, sample.itemId!));
  const [pair] = buildUpgradePairs(input);
  const before = structuredClone(input);
  assert.equal(repairStep(pair, "candidate", true), "replay");
  const replay = replayAnswer(input, pair, "candidate");
  assert.equal(replay?.passed, false);
  assert.equal(replay?.checks?.[0].key, "n");
  assert.equal(replay?.sameVersion, true);
  assert.equal(replay?.sameGrade, true);
  assert.deepEqual(input, before);
  sample.evaluation!.evaluatorVersion = "earlier";
  sample.passed = true;
  const changed = replayAnswer(input, pair, "candidate");
  assert.equal(changed?.sameGrade, false);
  assert.equal(changed?.sameVersion, false);
  assert.equal(sample.passed, true);
  Object.assign(rule, {version: 2});
  assert.equal(replayAnswer(input, pair, "candidate"), undefined);
  Object.assign(rule, {version: 1});
  sample.itemId = "other-item";
  assert.equal(replayAnswer(input, pair, "candidate"), undefined);
});

test("clipped answers, timeouts, disconnected services, missing evidence and blind votes have distinct actions", () => {
  const input = upgradeReportFixture(8);
  const [clipped, timeout, failed, missing, unfinished, uncertain, long, archived] = input.log.results[1].samples;
  clipped.finishReason = "length";
  Object.assign(timeout, { ok: false, dispatched: true, warning: "deadline exceeded" });
  Object.assign(failed, { ok: false, dispatched: true, warning: "ECONNREFUSED" });
  delete missing.runtimeEvidence!.actualModel;
  Object.assign(unfinished, { ok: false, dispatched: false });
  Object.assign(uncertain, { ok: false, latencyMs: 0 });
  long.evaluation!.status = "manual-review";
  archived.outputTruncated = true;
  const pairs = buildUpgradePairs(input);
  assert.deepEqual(pairs.map(pair => repairStep(pair, "candidate", false)),
    ["incomplete", "retry", "reconnect", "evidence", "resume", "inspect", "manual", "incomplete"]);
  for (const index of [0,1,2,4,5,7]) assert.equal(replayAnswer(input, pairs[index], "candidate"), undefined);
  assert.equal(repairStep(pairs[0], "baseline", true), "criteria");
  const human = upgradeReportFixture(1, true);
  const [blind] = buildUpgradePairs(human);
  assert.equal(repairStep(blind, "candidate", false), "review");
  assert.equal(replayAnswer(human, blind, "candidate"), undefined);
  human.log.personalCaseSnapshot![0].prompt += "changed";
  assert.equal(repairStep(buildUpgradePairs(human)[0], "candidate", false), "evidence");
});

test("public selection failure binds the original revision and choice key before local replay", () => {
  const input = upgradeReportFixture(1);
  const shard = publicShards[0];
  const snapshot = input.log.personalCaseSnapshot![0];
  const item = {
    source: publicSource(shard), caseId: shard.id + ":42", holdout: false,
    choiceRule: { version: "choice-v1", answer: "C", locale: shard.locale, itemKey: "42", shardId: shard.id } as const,
  };
  delete snapshot.jsonRule;
  Object.assign(snapshot, item);
  Object.assign(input.cases[0], item);
  for (const group of input.log.results) {
    const sample = group.samples[0];
    Object.assign(sample, {outputText:"D"}, scoreChoice("D", item.choiceRule, sample.itemId!));
  }
  const [pair] = buildUpgradePairs(input);
  assert.equal(savedTask(input, pair)?.shard?.revision, shard.revision);
  assert.equal(replayAnswer(input, pair, "candidate")?.passed, false);
  snapshot.source = "different revision";
  const [changed] = buildUpgradePairs(input);
  assert.equal(savedTask(input, changed), undefined);
  assert.equal(replayAnswer(input, changed, "candidate"), undefined);
});

test("attempt index excludes checkpoint reads and unknown dispatches, recovery counts only failed requests", () => {
  const input = upgradeReportFixture(3);
  const [retry, skipped, unknown] = input.log.results[1].samples;
  assert.equal(requestOrdinal(retry), 1);
  retry.priorAttempts = [{ state:"timeout", elapsedMs:12000 }];
  assert.equal(requestOrdinal(retry), 2);
  retry.resumedFromCheckpoint = true;
  assert.equal(requestOrdinal(retry), null);
  retry.priorAttempts.push({state:"completed", elapsedMs:500});
  assert.equal(requestOrdinal(retry), 2);
  Object.assign(skipped, { ok:false, dispatched:false });
  Object.assign(unknown, { ok:false, latencyMs:0 });
  assert.equal(requestOrdinal(skipped), null);
  assert.equal(requestOrdinal(unknown), null);
  Object.assign(input.log.results[0].samples[0], { ok:false, dispatched:true, warning:"timeout" });
  const detail = {
    evaluation:input.log, session:{
      jobs:{evaluation:{status:"completed", retryable:true, runId:"frozen"}},
      recovery:{ targets:input.log.results.map(g => ({ targetId:g.targetId, canReuse:true })) },
    },
  } as UpgradeDetail;
  assert.deepEqual(retryScope(detail), { count:1, blocked:false, runId:"frozen" });
  input.log.runId = "newer";
  assert.equal(retryScope(detail), undefined);
  input.log.runId = "frozen";
  detail.session.recovery!.targets[0].canReuse = false;
  assert.equal(retryScope(detail)?.blocked, true);
  detail.session.jobs.evaluation!.status = "running";
  assert.equal(retryScope(detail), undefined);
});

test("per-answer tracing adds no private identifiers, user content or error strings to public diagnostics", () => {
  const input = upgradeReportFixture(1);
  const value = "private-sentinel";
  const snapshot = input.log.personalCaseSnapshot![0];
  snapshot.source = "file:///Users/" + value;
  snapshot.prompt = input.cases[0].prompt = value;
  input.log.id = value;
  const sample = input.log.results[1].samples[0];
  sample.outputText = value;
  sample.warning = "Authorization: Bearer " + value;
  const pairs = buildUpgradePairs(input);
  replayAnswer(input, pairs[0], "candidate");
  const scene = buildUpgradeReport(input, defaultUpgradePolicy(), []).scenarios[0];
  const summary = diagnosticSummary(indexInsights(scene, new Map(pairs.map(p=>[p.id,p])), taskLanguages(input)),false);
  assert.doesNotMatch(JSON.stringify(summary), /private-sentinel|file:|Users|Bearer|item-0|case-0/);
});
