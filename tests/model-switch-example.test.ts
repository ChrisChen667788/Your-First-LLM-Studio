import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readPersonalImport } from "@/features/benchmark/upgrade-import";
import { rebuildUpgradePlan, type UpgradePlanInput } from "@/features/benchmark/upgrade-planner";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";

const expected = {
  "zh-CN": ["周四", null, "周一", "周六"],
  en: ["Thursday", null, "Monday", "Saturday"],
};
const scope = { projectId: "meeting-notices", lineageId: "weekly" };
function worksheet(locale: keyof typeof expected): UpgradePlanInput {
  const text = readFileSync(`examples/model-switch/meeting-notices.${locale}.json`, "utf8");
  const pack = readPersonalImport(text, "json", locale === "en");
  return {
    pack: { ...pack, scope },
    baselineId: "local-qwen35-0.8b-4bit",
    candidateId: "local-qwen35-4b-4bit",
    mode: "stratified",
    seed: "reliability-80",
    rounds: 3,
    holdoutPercent: 0,
    subset: "all",
    budget: { kind: "calls", calls: 24 },
  };
}

for (const locale of ["zh-CN", "en"] as const) {
  test(`${locale} meeting notices import with strict rules and a reproducible 24-call plan`, () => {
    const input = worksheet(locale);
    const plan = rebuildUpgradePlan({ input });
    assert.equal(plan.totalCalls, 24);
    assert.equal(plan.sourceCount, 4);
    assert.deepEqual(plan.selected.map(row => row.caseId).sort(), ["time-1", "time-2", "time-3", "time-4"]);
    assert.deepEqual(rebuildUpgradePlan(plan), plan);
    for (const task of plan.selected) {
      const n = Number(task.caseId.slice(5));
      assert.equal(task.partition, "development");
      assert.equal(task.sourceGroupId, `note-${n}`);
      const rule = task.jsonRule;
      assert.ok(rule);
      const day = expected[locale][n - 1];
      const grade = (output: string) => evaluatePersonalJson(output, rule, task.caseId).passed;
      assert.equal(grade(JSON.stringify({ day })), true);
      assert.equal(grade(JSON.stringify({ day, other: 1 })), false);
      assert.equal(grade(JSON.stringify({ day: day === null ? "null" : null })), false);
      assert.equal(grade(JSON.stringify({ day: locale === "en" ? "Tuesday" : "周二" })), false);
    }
  });
}

test("an imported example remains seen, and retesting one saved failure schedules only that task", () => {
  const input = worksheet("zh-CN");
  // Mirror the file importer's default, with the unused-material checkbox left off.
  const cases = input.pack.cases.map(row => ({ ...row, previousRun: { holdout: false } }));
  const seen = { ...input, pack: { ...input.pack, cases }, holdoutPercent: 100 };
  assert.ok(rebuildUpgradePlan({ input: seen }).selected.every(task => task.partition === "development"));
  const saved = { id: "saved-notice", item: input.pack.cases[0], scope, active: true };
  const reuseOf = { id: "original-notices", runId: "original-evaluation" };
  const retest = rebuildUpgradePlan(
    { input: { ...seen, subset: "regression", rounds: 1, reuseOf } },
    [saved],
  );
  assert.equal(retest.totalCalls, 2);
  assert.deepEqual(retest.selected.map(t => [t.caseId, t.regressionId, t.partition]),
    [["time-1", saved.id, "development"]]);
});

test("the two paste examples import as single manual-review tasks", () => {
  const guide = readFileSync("examples/model-switch/README.md", "utf8");
  const prompts = Array.from(guide.matchAll(/^> (.+)$/gm), match => match[1]);
  assert.equal(prompts.length, 2);
  for (const prompt of prompts) {
    const { cases } = readPersonalImport(prompt, "single");
    assert.equal(cases.length, 1);
    assert.equal(cases[0].prompt, prompt);
    assert.equal(cases[0].jsonRule, undefined);
  }
});
