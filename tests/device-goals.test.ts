import { strict as assert } from "node:assert";
import test from "node:test";
import { evalDeviceGoals, isDeviceGoals } from "../features/benchmark/device-goals";

function fixture(): Parameters<typeof evalDeviceGoals>[0] {
  const levels = [1, 2, 4];
  return {
    recipe: {
      api: "ollama", timing: "auto", levels, windows: 3, requests: 10,
      goals: { minGoodput: 90, maxMissPct: 10, firstP50Ms: 200 },
    },
    execution: { source: "user-declared-local" },
    artifact: { status: "catalog-match" },
    warmup: { status: "success" },
    stopped: null,
    stages: levels.flatMap(level => [1, 2, 3].map(window => ({
      level, window, mode: "closed", maxInFlight: level, incomplete: false,
      planned: 10, succeeded: 9, correctTimely: 9, durationMs: 6000,
      firstVisibleCount: 9, firstVisibleP50Ms: 200,
    }))),
  };
}

test("validates predeclared goals without coercing placeholders", () => {
  const goals = fixture().recipe.goals!;
  assert.ok(isDeviceGoals({ minGoodput: 1, maxMissPct: 0, firstP50Ms: null }));
  assert.ok(isDeviceGoals({ minGoodput: 60000, maxMissPct: 99, firstP50Ms: 300000 }));
  for (const g of [null, {}, { ...goals, minGoodput: 0 }, { ...goals, minGoodput: 0.5 },
    { ...goals, minGoodput: 60001 }, { ...goals, maxMissPct: 100 }, { ...goals, maxMissPct: -1 },
    { ...goals, firstP50Ms: "10" }, { ...goals, firstP50Ms: 0 }, { ...goals, firstP50Ms: 300001 }])
    assert.equal(isDeviceGoals(g), false);
});

test("accepts exact limits, excludes the rate stage and does not mutate the input", () => {
  const r = fixture();
  r.stages.push({ ...r.stages[0], mode: "rate", level: 4, correctTimely: 0 });
  const copy = structuredClone(r);
  const result = evalDeviceGoals(r);
  assert.equal(result.highestLevel, 4);
  assert.equal(result.levels[2].windows.length, 3);
  assert.deepEqual(result.levels[0].windows[0], {
    window: 1, status: "pass", reasons: [], goodput: 90, missPct: 10, firstP50Ms: 200,
  });
  assert.deepEqual(r, copy);
});

test("one failed window blocks the level even if average throughput is sufficient", () => {
  const r = fixture();
  r.stages[3].durationMs = 1000;
  Object.assign(r.stages[4], { durationMs: 6000.001, businessGoodputPerMin: 90 });
  const result = evalDeviceGoals(r);
  assert.equal(result.highestLevel, 1);
  assert.deepEqual(result.levels.map(l => l.status), ["pass", "fail", "unknown"]);
  assert.match(result.levels[1].windows[1].reasons.join(), /任务量/);
  assert.match(result.levels[2].reasons.join(), /前一档/);
});

test("miss rate counts every planned request and a missing window cannot be replaced", () => {
  const r = fixture();
  Object.assign(r.stages[6], { succeeded: 8, correctTimely: 8, firstVisibleCount: 8, durationMs: 1000 });
  const result = evalDeviceGoals(r);
  assert.equal(result.highestLevel, 2);
  assert.equal(result.levels[2].windows[0].missPct, 20);
  assert.match(result.levels[2].windows[0].reasons.join(), /比例/);
  r.stages[6] = { ...r.stages[7] };
  assert.equal(evalDeviceGoals(r).highestLevel, 2);
  r.stages.pop();
  assert.equal(evalDeviceGoals(r).highestLevel, 2);
});

test("all successes need observable first text if and only if a first-text bound was set", () => {
  const r = fixture();
  r.stages[8].firstVisibleP50Ms = 201;
  assert.equal(evalDeviceGoals(r).levels[2].status, "fail");
  r.stages[8].firstVisibleCount = 8;
  const result = evalDeviceGoals(r);
  assert.equal(result.levels[2].status, "unknown");
  assert.equal(result.levels[2].windows[2].firstP50Ms, null);
  r.recipe.timing = "buffered";
  assert.equal(evalDeviceGoals(r).highestLevel, null);
  r.recipe.goals!.firstP50Ms = null;
  assert.equal(evalDeviceGoals(r).highestLevel, 4);
});

test("without local execution, a predeclared goal, stable catalog and three windows, no level qualifies", () => {
  const changes: Array<(r: ReturnType<typeof fixture>) => void> = [
    r => { delete r.recipe.goals; },
    r => { delete r.artifact; },
    r => { r.artifact!.status = "changed"; },
    r => { r.warmup.status = "timeout"; },
    r => { r.execution.source = "unknown"; },
    r => { r.recipe.api = "openai"; },
    r => { r.recipe.windows = 1; r.stages = r.stages.filter(s => s.window === 1); },
  ];
  for (const change of changes) {
    const r = fixture();
    change(r);
    const result = evalDeviceGoals(r);
    assert.equal(result.highestLevel, null);
    assert.ok(result.reasons.length);
    assert.ok(result.levels.every(l => l.status === "unknown"));
  }
});

test("never bridges a skipped or unobserved concurrency level", () => {
  const r = fixture();
  r.recipe.levels = [1, 4];
  r.stages = r.stages.filter(s => s.level !== 2);
  assert.equal(evalDeviceGoals(r).highestLevel, 1);
  r.recipe.levels = [4];
  r.stages = r.stages.filter(s => s.level === 4);
  assert.equal(evalDeviceGoals(r).highestLevel, null);
  const short = fixture();
  short.stages[6].maxInFlight = 2;
  assert.equal(evalDeviceGoals(short).highestLevel, 2);
});

test("an interrupted stage cannot extend a verified prefix or infer stability without a final catalog", () => {
  const r = fixture();
  r.stages = r.stages.slice(0, 7);
  r.stages[6].incomplete = true;
  r.stopped = "stage-failed";
  const result = evalDeviceGoals(r);
  assert.equal(result.highestLevel, 2);
  assert.equal(result.levels[2].windows[0].goodput, null);
  assert.equal(result.levels[2].status, "unknown");
  r.artifact!.status = "unknown";
  assert.equal(evalDeviceGoals(r).highestLevel, null);
});
