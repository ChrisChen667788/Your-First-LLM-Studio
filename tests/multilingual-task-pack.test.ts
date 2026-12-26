import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parallelDemoPacks } from "@/features/benchmark/upgrade-planner-presets";
import { readPersonalImport } from "@/features/benchmark/upgrade-import";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";

test("translated tasks share exposure groups and accept only the declared JSON shape", () => {
  const raw = readFileSync("public/benchmark-packs/multilingual-parallel-demo.json", "utf8");
  const pack = readPersonalImport(raw, "json", true);
  assert.deepEqual(pack, readPersonalImport(raw, "json"));
  assert.equal(new Set(pack.cases.map(c => c.scenario)).size, 7);
  const groups = new Map<string, Set<string>>();
  for (const row of pack.cases) {
    const rule = row.jsonRule!;
    const key = row.sourceGroupId;
    const scenarios = groups.get(key) ?? new Set<string>();
    const answer = [9, 12, 36][Number(key.split("-").at(-1)) - 1];
    assert.ok(!scenarios.has(row.scenario));
    scenarios.add(row.scenario);
    groups.set(key, scenarios);
    assert.equal(evaluatePersonalJson(JSON.stringify({ value: answer }), rule, row.caseId).passed, true);
    assert.equal(evaluatePersonalJson(JSON.stringify({ result: answer }), rule, row.caseId).passed, false);
    assert.equal(evaluatePersonalJson(JSON.stringify({ value: String(answer) }), rule, row.caseId).passed, false);
  }
  assert.equal(groups.size, 3);
  for (const scenarios of groups.values()) assert.equal(scenarios.size, 7);
  const plan = rebuildUpgradePlan({input: {
    pack, baselineId: "a", candidateId: "b", seed: "parallel-test", rounds: 1,
    mode: "stratified", holdoutPercent: 50, subset: "all", budget: {kind: "calls", calls: 42},
  }});
  assert.equal(plan.selected.length, 21);
  assert.equal(plan.sourceCount, 3);
  assert.equal(plan.selected.some(row => row.partition === "holdout"), false);
  assert.equal(parallelDemoPacks.length, 7);
  for (const { pack: sample } of parallelDemoPacks) {
    const preview = rebuildUpgradePlan({input: {
      ...plan.input, pack: sample, mode: "quick", subset: "development", budget: {kind: "calls", calls: 10},
    }});
    assert.equal(preview.totalCalls, 6);
    assert.equal(preview.selected.filter(c => c.critical).length, 1);
    assert.deepEqual(new Set(preview.input.reviewedSources), new Set(groups.keys()));
  }
  for (const key of groups.keys()) {
    const partitions = plan.selected.filter(row => row.sourceGroupId === key).map(row => row.partition);
    assert.equal(new Set(partitions).size, 1);
  }
});
