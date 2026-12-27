import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildUpgradePairs } from "@/features/benchmark/upgrade-report";
import { reportInput } from "@/features/benchmark/upgrade-session";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { retestMatches, retestCommand } from "@/features/benchmark/stability-retest";
import {
  stabilityTasks,
  stabilityCounts,
  filterStability,
  readStabilityCounts,
} from "@/features/benchmark/stability-review";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { retestFixture } from "./fixtures/retest-history";

function example(rounds = 2, n = 1) {
  const pairs = buildUpgradePairs(upgradeReportFixture(n, false, rounds));
  return pairs.map((pair, i) => ({ pair, number: i + 1 }));
}
test("4.25 · only final fresh answers count, split retries, non-dispatch, failures, missing and invalid outputs", () => {
  const items = example(7);
  items[0].pair.candidate!.resumedFromCheckpoint = true;
  items[1].pair.candidate!.priorAttempts = [
    { state: "failed", elapsedMs: 2 },
    { state: "completed", elapsedMs: 3 },
  ];
  items[2].pair.candidate!.dispatched = false;
  items[3].pair.candidate!.ok = false;
  items[4].pair.candidate!.outputText = "";
  items[5].pair.candidate!.outputText = undefined;
  items[6].pair.candidate!.outputTruncated = true;
  const counts = stabilityCounts(stabilityTasks(items)).candidate;
  assert.deepEqual(
    [
      counts.fresh,
      counts.reused,
      counts.priorAttempts,
      counts.unsent,
      counts.failed,
      counts.invalid,
      counts.missing,
      counts.insufficient,
    ],
    [1, 1, 2, 1, 1, 1, 2, 1],
  );
});
test("4.25 · separate prompts and sources, no blind votes or duplicate rounds", () => {
  const items = example(6);
  items[1].pair.prompt = "changed";
  items[2].pair.sourceGroupId = "changed";
  items[3].pair.preference = true;
  items[4].pair.sameCase = false;
  items[5].pair.round = 1;
  const tasks = stabilityTasks(items);
  assert.equal(tasks.length, 3);
  assert.equal(tasks[0].candidate.change, "paused");
  assert.equal(stabilityCounts(tasks).rounds, 4);
  assert.equal(filterStability(tasks, "insufficient").length, 2);
});
test("4.26 · text, verified grade flips and JSON member order are independent observations", () => {
  const items = example();
  const [a, b] = items.map((x) => x.pair.candidate!);
  a.outputText = '{"k":[{"x":2,"y":1}],"n":42}';
  b.outputText = '{"n":42,"k":[{"y":1,"x":2}]}';
  const result = () => stabilityTasks(items)[0].candidate;
  assert.equal(result().change, "keyOrder");
  assert.equal(result().flip, false);
  b.passed = false;
  b.outputText = a.outputText;
  assert.equal(result().change, "same");
  assert.equal(result().flip, true);
  for (const changed of [
    '{"n":42,"k":[{"y":1,"x":2.0}]}',
    '{"n":42,"n":42}',
    '{"n":42,"k":[{"x":1,"y":2}]}',
    '{"k":[{"x":2,"y":1}], "n":42}',
  ]) {
    b.outputText = changed;
    assert.equal(result().change, "text");
  }
  b.resumedFromCheckpoint = true;
  assert.equal(result().flip, false);
  b.resumedFromCheckpoint = false;
  b.outputText = undefined;
  assert.equal(result().change, "insufficient");
  assert.equal(filterStability(stabilityTasks(items), "missing").length, 1);
});
test("4.26 · changed task rules, grading protocols or settings pause the relevant comparison", () => {
  const items = example();
  const b = items[1].pair.candidate!;
  b.passed = false;
  b.evaluation!.evaluatorVersion = "v2";
  let task = stabilityTasks(items)[0];
  assert.equal(task.candidate.ruleChanged, true);
  assert.equal(task.candidate.flip, false);
  assert.equal(task.baseline.ruleChanged, false);
  b.evaluation!.evaluatorVersion = "1";
  b.runtimeEvidence!.effectiveContextWindow = 2048;
  task = stabilityTasks(items)[0];
  assert.equal(task.candidate.conditionsChanged, true);
  assert.equal(task.candidate.flip, false);
  items[0].pair.jsonRule = { version: 1, fields: [{ key: "n", type: "number", equals: 1 }] };
  assert.equal(stabilityTasks(items)[0].baseline.change, "paused");
});
test("4.28 · old failures first, scoped save goes into an independent attempt, deactivation keeps the observation", async () => {
  const original = process.env.LOCAL_AGENT_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(), "stability-retest-"));
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  try {
    const { readRegressions, storeRegression, regressionCatalog, changeRegression } =
      await import("@/features/benchmark/upgrade-regression-store");
    const { session, log } = retestFixture(7, false, 2).next;
    const items = buildUpgradePairs(reportInput(session, log)).map((pair, i) => ({ pair, number: i + 1 }));
    const tasks = stabilityTasks(items);
    const flip = tasks.find((x) => x.flip)!;
    assert.ok(flip);
    assert.equal(tasks[0].again, true);
    const command = retestCommand(session, flip, [], "flip");
    assert.ok(command?.action === "benchmark");
    const sample = items.find((item) => item.pair.id === command.pairId)!.pair;
    assert.equal(sample[command.side]!.passed, false);
    const item = session.plan.input.pack.cases.find((x) => x.caseId === flip.caseId)!;
    const scope = session.plan.input.pack.scope;
    const saved = storeRegression(
      item,
      {
        origin: "benchmark",
        round: sample.round,
        reason: command.reason,
        targetId: "new",
        runId: log.id,
        output: sample[command.side]!.outputText!,
      },
      scope,
    );
    assert.equal(saved.active, true);
    const records = regressionCatalog();
    const nextInput = { ...session.plan.input, candidateId: "different-artifact" };
    assert.ok(rebuildUpgradePlan({ input: nextInput }, records).selected.some((x) => x.regressionId === saved.id));
    assert.notEqual(nextInput.candidateId, session.plan.candidateId);
    const other = { ...records[0], scope: { projectId: "other", lineageId: "monthly" } };
    assert.equal(retestMatches(session, item.scenario, [other]).map.size, 0);
    const missing = { ...records[0], item: { ...item, prompt: "not in pack" } };
    assert.equal(retestMatches(session, item.scenario, [missing]).missing, 1);
    const toggle = retestCommand(session, flip, records, "flip");
    assert.ok(toggle?.action === "active" && !toggle.active);
    changeRegression(toggle.id, toggle.active);
    assert.equal(readRegressions()[0].observations.length, 1);
    assert.equal(
      rebuildUpgradePlan({ input: nextInput }, regressionCatalog()).selected.some((x) => x.regressionId === saved.id),
      false,
    );
  } finally {
    if (original === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = original;
    rmSync(dir, { recursive: true, force: true });
  }
});
test("4.29 · stable anonymous counts reject contradictory totals, duplicate keys, hidden identifiers and non-counts", () => {
  const items = example();
  items[1].pair.candidate!.passed = false;
  const totals = stabilityCounts(stabilityTasks(items));
  const text = JSON.stringify(totals);
  assert.deepEqual(readStabilityCounts(text), totals);
  assert.doesNotMatch(text, /case-|source-|old|new|题目|回答|prompt/);
  for (const payload of [
    { ...totals, device: "private" },
    { ...totals, tasks: 0 },
    { ...totals, rounds: 1 },
    { ...totals, candidate: { ...totals.candidate, flips: 2 } },
    { ...totals, baseline: { ...totals.baseline, wrong: -1 } },
    { ...totals, flippedTasks: 0.5 },
  ]) {
    assert.equal(readStabilityCounts(JSON.stringify(payload)), null);
  }
  assert.equal(readStabilityCounts(text.replace('"tasks":1', '"tasks":1,"tasks":1')), null);
  assert.equal(readStabilityCounts(" ".repeat(8193) + text), null);
});
