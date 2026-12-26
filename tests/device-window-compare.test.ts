import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compareWindow, deadlineReplay, goalReserve, indexDeadlines, outcomeChanges, pressurePoints } from "../features/benchmark/device-window-compare";
import { recipeDifferences, type Receipt, type Stage } from "../features/benchmark/device-receipt";
import type { DeviceRow } from "../features/benchmark/device-breakdown";

const report = (name = "a"): Receipt =>
  JSON.parse(readFileSync("docs/assets/verified-goals-2026-12-13/load-" + name + ".json", "utf8"));
const stage = (changes: Partial<Stage> = {}): Stage => ({ ...report().stages[0], ...changes });

test("recipe differences expose both values for repair while hiding unrelated fields and hashes", () => {
  const a = report().recipe, b = structuredClone(a);
  assert.deepEqual(recipeDifferences(a, b), []);
  b.goals!.firstP50Ms = null;
  b.timeoutMs = 400;
  b.levels = [1,2];
  b.tasksSha256 = "f".repeat(64);
  b.inputLanguage = "ja";
  b.pressureLimit = "warning";
  const list = recipeDifferences(a, b);
  assert.deepEqual(list.map(v => v.label), ["输入语言", "在途档位", "请求超时", "停测条件", "首字 P50 上限"]);
  assert.deepEqual(list.map(v => v.right), ["ja", "1 / 2", 400, "warning", null]);
  assert.equal(list.at(-1)?.unit, "ms");
  assert.ok(!JSON.stringify(list).includes(b.tasksSha256));
});

test("pairing follows task position, detects offsetting changes and never infers pairs from totals", () => {
  const a = stage({ outcomes: "PPWLX-PW" }), b = stage({ outcomes: "LWPPX--W" });
  const gains = [{ task: 3, cause: "W" }, { task: 4, cause: "L" }];
  const losses = [{ task: 1, cause: "L" }, { task: 2, cause: "W" }, { task: 7, cause: "-" }];
  assert.deepEqual(outcomeChanges(a, b), { gained: gains, lost: losses });
  assert.deepEqual(outcomeChanges(b, a), { gained: losses, lost: gains });
  assert.equal(outcomeChanges(a, stage()), null);
  assert.equal(outcomeChanges(a, stage({ outcomes: "P" })), null);
});

test("loss buckets are mutually exclusive and account for all planned requests", () => {
  const a = stage(), b = stage({ succeeded: 5, dispatched: 6, unsent: 2, queueFull: 1, correct: 3, timely: 3,
    correctTimely: 2, firstVisibleCount: 4, durationMs: 3000 });
  const view = compareWindow(a, b);
  const keys = ["wrong","late","both","failed","full","unsent"] as const;
  assert.deepEqual(keys.map(k => view.values(k)[1]), [1,1,1,1,1,1]);
  assert.equal(keys.reduce((sum, k) => sum + view.values(k)[2]!, 0), -view.values("correctTimely")[2]!);
  assert.equal(view.values("perMinute")[1], 40);
  assert.equal(view.values("first")[1], null);
  const reversed = compareWindow(b, a);
  assert.equal(reversed.values("perMinute")[2], -view.values("perMinute")[2]!);
});

test("first visible timing compares only complete, single, matching sources, preserving zero", () => {
  const a = stage({ sources: { observed: 8, upstream: 0, replay: 0, "non-stream": 0 }, firstVisibleP50Ms: 0 });
  const b = stage({ ...a, firstVisibleP50Ms: 207.25 });
  assert.deepEqual(compareWindow(a,b).values("first"), [0,207.25,207.25]);
  b.sources = { observed: 0, upstream: 8, replay: 0, "non-stream": 0 };
  assert.deepEqual(compareWindow(a,b).values("first"), [0,207.25,null]);
  b.sources = { ...b.sources, observed: 1, upstream: 7 };
  assert.equal(compareWindow(b,b).sameClock, false);
  assert.equal(compareWindow(stage(),stage()).sameClock, false);
  assert.equal(compareWindow(a,b,report().recipe.goals).values("firstReserve")[2], null);
});

test("margin checks throughput before rounding, excludes unachieved concurrency and incomplete windows", () => {
  const goals = { minGoodput: 60, firstP50Ms: 200, maxMissPct: 25 };
  const a = stage({ durationMs: 6000, correctTimely: 7, firstVisibleP50Ms: 200 });
  assert.deepEqual(goalReserve(a, goals), { needed: 6, count: 1, firstMs: 0 });
  const b = stage({ ...a, durationMs: 6000.001, firstVisibleP50Ms: 250 });
  assert.deepEqual(goalReserve(b, goals), { needed: 7, count: 0, firstMs: -50 });
  assert.equal(goalReserve({ ...a, durationMs: 8000.001 }, goals)?.needed, null);
  assert.equal(goalReserve({ ...a, maxInFlight: 0 }, goals), null);
  assert.equal(goalReserve({ ...a, incomplete: true }, goals), null);
  assert.equal(goalReserve(a), null);
  assert.deepEqual(pressurePoints([a,b],goals), { leastTasks: 1, slowestFirst: 1 });
  assert.equal(pressurePoints(report("b").stages, report("b").recipe.goals).slowestFirst, 8);
});

test("rate windows include drain time and are never promoted to sustained fixed levels", () => {
  const a = stage({ mode: "rate", rate: 2, durationMs: 5000, scheduleMs: 4000, drainMs: 1000, queued: 3 });
  const b = { ...a, durationMs: 4000, drainMs: 0, queued: 0 };
  const view = compareWindow(a,b,report().recipe.goals);
  assert.deepEqual(view.values("drainPercent"), [20,0,-20]);
  assert.deepEqual(view.values("queued"), [3,0,-3]);
  assert.deepEqual(view.values("perMinute"), [96,120,24]);
  assert.deepEqual(view.values("countReserve"), [null,null,null]);
  assert.deepEqual(pressurePoints([a,b],report().recipe.goals), { leastTasks: null, slowestFirst: null });
});

test("deadline replay uses scheduled arrival, includes equal times, and never upgrades wrong or unsent work", () => {
  const rows: DeviceRow[] = [2100,1100,1100,1100.001,1000,1500].map((endedMs, index) => ({
    index, plannedMs: 1000, dispatchedMs: 1000, firstDeltaMs:null, firstVisibleMs:null, endedMs,
    status: "success", correct:index < 4, timely:endedMs <= 1100, promptTokens:null,
  }));
  rows.push({ ...rows[0], correct:false, status:"unsent", endedMs:null, dispatchedMs:null, index:6 });
  const s = stage({ planned:7, correct:4, correctTimely:2 });
  const snapshot = structuredClone(rows);
  const times = indexDeadlines(rows);
  assert.deepEqual(times, [100,100,100.001,1100]);
  const result = deadlineReplay(times,s,100,42);
  assert.deepEqual(result, { original:2, within:2, remaining:5, tooLate:2, unavailable:3, required:3, minimumMs:101 });
  assert.equal(deadlineReplay(times,s,101,60)?.minimumMs, null);
  assert.equal(deadlineReplay(times,s,1100,57)?.within, 4);
  assert.equal(deadlineReplay(times,s,99,1)?.within, 0);
  assert.deepEqual(rows, snapshot);
  for (const invalid of [0,-1,300001,0.5,NaN,Infinity]) assert.equal(deadlineReplay(times,s,invalid,50), null);
  assert.equal(deadlineReplay(times,{...s,incomplete:true},100,10), null);
  assert.equal(deadlineReplay([],s,100,50), null);
});

test("indexed deadlines agree with full scans at every percentage for a 120-request window", () => {
  const times = Array.from({length: 100}, (_,i) => Math.floor(i/5) * 7);
  const s = stage({ planned:120,correct:times.length,correctTimely:17 });
  for (let pct = 1; pct <= 100; pct++) {
    for (let ms = 1; ms < 150; ms++) {
      const result = deadlineReplay(times,s,ms,pct)!;
      assert.equal(result.within, times.filter(t => t <= ms).length);
      assert.equal(result.minimumMs === null, times.length * 100 < pct * s.planned);
      if (result.minimumMs !== null) assert.equal(result.minimumMs <= ms, result.within * 100 >= s.planned * pct);
    }
  }
});
