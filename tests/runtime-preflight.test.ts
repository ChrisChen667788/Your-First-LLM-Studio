import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UpgradeFirstRun } from "@/features/benchmark/UpgradeFirstRun";
import type { UpgradePlan } from "@/features/benchmark/upgrade-planner";
import type { UpgradeDetail, UpgradeSettings } from "@/features/benchmark/upgrade-session";
import type { AgentTarget } from "@/lib/agent/types";

import { upgradeReportFixture, scoreFrozenFixture } from "./fixtures/upgrade-report";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { reportInput } from "@/features/benchmark/upgrade-session";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { RuntimePreflight } from "@/features/benchmark/RuntimePreflight";
import { exportUpgradePackage, inspectPackage, replayPrivate } from "@/features/benchmark/upgrade-portable";

test("first use shows a recorded example without a model, then guides a second configuration", () => {
  const view = (localCount: number, isEnglish: boolean) =>
    renderToStaticMarkup(createElement(UpgradeFirstRun, { localCount, isEnglish, onReplay: assert.fail }));
  assert.match(view(0, false), /周四上午十点/);
  assert.match(view(0, true), /Original Chinese tasks/);
  assert.match(view(1, true), /Add a second model/);
  assert.doesNotMatch(view(1, false), /周四上午十点/);
  assert.match(view(2, true), /Choose my models/);
});

const plan = { baselineId: "a", candidateId: "user-endpoint-b", totalCalls: 6 } as UpgradePlan;
const settings: UpgradeSettings = { changeKind: "model", contextWindow: 2048, maxTokens: 32, thinkingMode: "standard" };
const ids = [plan.baselineId, plan.candidateId];
function pilot() {
  const identities = ids.map(id => ({
    variantKey: id, requestedModel: id, requestedContextWindow: 2048, requestedThinkingMode: "standard",
  }));
  return {
    session: { identities, plan, settings, jobs: { pilot: { runId: "pilot", status: "completed" } } },
    pilot: { runId: "pilot", results: ids.map((id, i) => ({
      targetId: id, modelIdentity: identities[i], samples: [{
        itemId: "1", run: 1, outputText: "PRIVATE ANSWER", ok: true, outputBudgetTokens: 32,
        runtimeEvidence: { actualModel: id, effectiveContextWindow: 2048, effectiveThinkingMode: "standard", inputTokens: 13 },
      }],
    })) },
  } as unknown as UpgradeDetail;
}

test("catalog data does not imply a reply or a verified runtime", () => {
  const targets = ids.map((id, i) => ({
    id, label: id, runtimeOwnership: i ? "user-managed" : undefined, quantizationLabel: "Q4_K_M",
  })) as AgentTarget[];
  const view = (isEnglish: boolean) => renderToStaticMarkup(createElement(RuntimePreflight, { targets, plan, settings, isEnglish }));
  assert.match(view(true), /Catalog/);
  assert.match(view(true), /Q4_K_M/);
  assert.match(view(true), /2 extra calls/);
  assert.match(view(false), /待实测/);
  assert.match(view(false), /不提供/);
  assert.doesNotMatch(view(false), /已核实 2/);
});

test("only complete answers for the active run and matching configuration count", () => {
  const detail = pilot();
  const html = () => renderToStaticMarkup(createElement(RuntimePreflight, { detail, plan, settings, isEnglish: true }));
  assert.match(html(), /2 complete answers · 2 verified/);
  assert.doesNotMatch(html(), /PRIVATE ANSWER/);
  const result = detail.pilot!.results[1];
  const sample = result.samples[0];
  delete sample.runtimeEvidence!.effectiveThinkingMode;
  assert.match(html(), /2 complete answers · 1 verified/);
  assert.match(html(), /thinking mode/);
  sample.runtimeEvidence!.effectiveThinkingMode = "standard";
  result.modelIdentity = { ...result.modelIdentity!, variantKey: "stale" };
  assert.match(html(), /2 complete answers · 1 verified/);
  for (const change of [{ skipped: true }, { ok: false }, { outputTruncated: true }, { outputText: " " },
    { dispatched: false }, { finishReason: "length" }]) {
    result.samples = [{ ...sample, ...change }];
    assert.match(html(), /1 complete answer · 1 verified/);
  }
  result.samples = [sample, sample];
  assert.match(html(), /1 complete answer · 1 verified/);
  detail.session.jobs.evaluation = { ...detail.session.jobs.pilot!, runId: "live", status: "running" };
  detail.evaluation = detail.pilot;
  assert.doesNotMatch(html(), /1 verified|2 verified/);
});

function measured(): UpgradeDetail {
  const fixture = upgradeReportFixture(1);
  const log = fixture.log;
  log.runId = "evaluation";
  log.personalCaseSnapshot![0].jsonRule = { version: 1, exactKeys: true,
    fields: [{ key: "n", type: "number", equals: 42 }, { key: "codes", type: "array", equals: [1, 2] }] };
  scoreFrozenFixture(fixture, '{"n":42,"codes":[1,2]}');
  const selected = rebuildUpgradePlan({ input: {
    baselineId: fixture.baselineId, candidateId: fixture.candidateId, mode: "quick", subset: "all",
    seed: "first", rounds: 1, holdoutPercent: 100, budget: { kind: "calls", calls: 2 },
    pack: { label: "first", cases: log.personalCaseSnapshot },
  } });
  selected.manifestDigest = "f".repeat(64);
  return {
    session: {
      id: "first", createdAt: new Date().toISOString(),
      identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
      settings: { ...settings, maxTokens: 128, contextWindow: 4096 },
      jobs: { evaluation: { runId: log.runId, pid: 1, startedAt: "now", status: "completed" } },
      plan: selected, votes: [], revisions: [], policy: defaultUpgradePolicy(),
    },
    evaluation: log, pilot: null, progress: null,
  };
}

function evaluationView(detail: UpgradeDetail) {
  return renderToStaticMarkup(createElement(RuntimePreflight, {
    plan: detail.session.plan, settings: detail.session.settings, detail, isEnglish: true,
  }));
}

test("a complete answer with unknown settings stays readable and does not gain verified status", () => {
  const detail = measured();
  assert.match(evaluationView(detail), /2 complete answers · 2 verified/);
  const log = detail.evaluation!;
  const sample = log.results[0].samples[0];
  delete sample.runtimeEvidence!.effectiveContextWindow;
  assert.match(evaluationView(detail), /2 complete answers · 1 verified/);
  assert.match(evaluationView(detail), /context window/);
  assert.equal(buildUpgradePairs(reportInput(detail.session, log))[0].baselineVerified, false);
  log.runId = "superseded";
  assert.match(evaluationView(detail), /No matching run record/);
});

test("a changed grading rule blocks verification and exporting stale grades, while field order does not", () => {
  const detail = measured();
  const log = detail.evaluation!;
  const input = reportInput(detail.session, log);
  const original = log.personalCaseSnapshot![0].jsonRule!;
  original.fields.reverse();
  assert.equal(buildUpgradePairs(input)[0].baselineVerified, true);
  assert.match(evaluationView(detail), /2 complete answers · 2 verified/);
  const saved = inspectPackage(exportUpgradePackage(detail, "private"));
  if (saved.kind !== "private") assert.fail();
  assert.equal(replayPrivate(saved.data).inferenceCalls, 0);
  original.fields[0].equals = [2, 1];
  for (const rule of [original, undefined]) {
    log.personalCaseSnapshot![0].jsonRule = rule;
    const [pair] = buildUpgradePairs(input);
    assert.equal(pair.sameCase, false);
    assert.equal(pair.candidateVerified, false);
    assert.equal(pair.baselineVerified, false);
    assert.equal(pair.preference, false);
    assert.equal(pair.canVote, false);
    const scenario = buildUpgradeReport(input, detail.session.policy, []).scenarios[0];
    assert.equal(scenario.strictPasses?.plannedPerSide, 1);
    assert.equal(scenario.scoredPairs, 0);
    assert.match(evaluationView(detail), /2 complete answers · 0 verified/);
    for (const kind of ["receipt", "private", "summary"] as const)
      assert.throws(() => exportUpgradePackage(detail, kind), /判分规则/);
  }
});

test("a runtime snapshot cannot substitute a rule for a human preference task", () => {
  const detail = measured();
  delete detail.session.plan.selected[0].jsonRule;
  const [pair] = buildUpgradePairs(reportInput(detail.session, detail.evaluation!));
  assert.equal(pair.sameCase, false);
  assert.equal(pair.preference, true);
  assert.equal(pair.canVote, false);
});

test("a self-consistent answer cannot change the frozen model or output budget", () => {
  for (const change of ["model", "output", "input"] as const) {
    const detail = measured();
    const log = detail.evaluation!;
    const group = log.results[1];
    group.modelIdentity = { ...group.modelIdentity! };
    if (change === "model") {
      group.modelIdentity.requestedModel = "different";
      group.samples[0].runtimeEvidence!.actualModel = "different";
    }
    if (change === "input") {
      group.modelIdentity.requestedContextWindow = 8192;
      group.samples[0].runtimeEvidence!.effectiveContextWindow = 8192;
    }
    if (change === "output") group.samples[0].outputBudgetTokens = 32;
    const input = reportInput(detail.session, log);
    assert.equal(buildUpgradePairs(input)[0].candidateVerified, false);
    assert.equal(buildUpgradeReport(input, detail.session.policy, []).scenarios[0].scoredPairs, 0);
    assert.match(evaluationView(detail), /2 complete answers · 1 verified/);
    assert.match(evaluationView(detail), /Candidate · /);
    assert.throws(() => exportUpgradePackage(detail, "private"), /运行配置/);
  }
});

test("a recovered answer is counted once and distinguished from new inference", () => {
  const detail = measured();
  detail.evaluation!.results[1].samples[0].resumedFromCheckpoint = true;
  assert.match(evaluationView(detail), /2 complete answers · 2 verified/);
  assert.match(evaluationView(detail), /1 reused/);
});

test("LoRA and quantization require their own runtime fields, even after a successful pilot", () => {
  for (const kind of ["lora", "quantization"] as const) {
    const detail = pilot();
    detail.session.settings = { ...detail.session.settings, changeKind: kind };
    const html = evaluationView(detail);
    assert.match(html, /2 complete answers · 0 verified/);
    assert.match(html, kind === "lora" ? /LoRA status and checksum/ : /quantization/);
    assert.match(html, /artifact revision/);
  }
});
