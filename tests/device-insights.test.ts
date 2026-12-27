import test from "node:test";
import assert from "node:assert/strict";
import { options } from "../scripts/local-device-check.mjs";
import { standardLoad, sizeLoad } from "../features/benchmark/device-sizing";
import {
  loadCurve,
  recoveryProbe,
  replayTargets,
  runCoverage,
  scheduledLoad,
  taskDrift,
} from "../features/benchmark/device-insights";
import { readRepeats, replicate, shareObservation, repeatLimit } from "../features/benchmark/device-replication";
import { parseDeviceReceipt } from "../features/benchmark/device-receipt";
import { fixtureLoad, legacyLoad } from "./fixtures/device-insights";

const upload = (input: unknown) => new File([JSON.stringify(input)], "private-input.json");

test("custom sizing preserves CLI semantics for each ceiling and four-way control", () => {
  const custom = {
    ...standardLoad,
    requests: 100,
    windows: 4,
    rate: 0.5,
    queue: 0,
    ceiling: true,
    control: true,
    timingOnly: true,
  };
  for (const single of [true, false]) {
    const plan = sizeLoad(custom, single, true, 1000, 2, 90);
    assert.equal(plan.required, 98);
    assert.equal(plan.maxWindowMs, 66666);
    assert.equal(plan.percentile, 99);
    assert.equal(plan.fixed, single ? 400 : 800);
    assert.equal(plan.timed, 400);
    assert.equal(plan.schedule, 800);
    const parsed = options([
      "--model",
      "fixture",
      "--requests",
      "100",
      "--windows",
      "4",
      "--levels",
      plan.levels.join(","),
      ...plan.extras.trim().split(" "),
    ])!;
    assert.deepEqual(parsed.recipe.levels, single ? [1] : [1, 2]);
    assert.equal(parsed.recipe.queue, 0);
    assert.equal(parsed.recipe.rate, 0.5);
    assert.equal(parsed.recipe.id, "zh-receipt-control.v1");
    assert.equal(parsed.details, "timing.json");
    assert.equal(parsed.keepAnswers, false);
  }
});
test("budget guards include warmup, percentile floors and a rate schedule that cannot fit", () => {
  const quick = sizeLoad(standardLoad, true, false, 65000, 1, 1);
  assert.equal(quick.budgetSeconds, 1625);
  assert.equal(quick.required, 8);
  assert.equal(quick.percentile, 50);
  assert.equal(quick.count, 24);
  assert.equal(sizeLoad({ ...standardLoad, requests: 20 }, false, false, 100, 5, 60000).percentile, 95);
  const long = sizeLoad({ ...standardLoad, requests: 120, windows: 5, rate: 0.1 }, false, true, 400, 5, 600);
  assert.ok(long.scheduleCannotFit);
  assert.equal(long.schedule, 6000);
  assert.equal(long.budgetSeconds, 1800);
});
test("planned requests partition into disjoint buckets including unopened and interrupted windows", () => {
  const a = fixtureLoad();
  const s = runCoverage(a);
  assert.equal(s.timed, 96);
  assert.equal(s.restart, 97);
  assert.deepEqual([s.passed, s.unsent, s.failed, s.late, s.wrong], [71, 3, 0, 3, 19]);
  a.stopped = "cancelled";
  a.stages.length = 2;
  Object.assign(a.stages[1], { incomplete: true, succeeded: 0, dispatched: 2, correctTimely: 0, correct: 0 });
  const row = runCoverage(a);
  assert.equal(row.completed, 1);
  assert.equal(row.unstarted, 80);
  assert.equal(row.timed, row.unstarted + row.unsent + row.failed + row.wrong + row.late + row.passed);
});
test("small recovery probe keeps the language and timing, never copies IDs, never escalates", () => {
  const r = fixtureLoad();
  for (const [id, n] of [
    ["en-receipt-amount.v1", 2],
    ["en-receipt-amount-mixed.v1", 3],
    ["en-receipt-control.v1", 5],
  ] as const) {
    r.recipe.id = id;
    r.recipe.inputLanguage = "en";
    r.recipe.api = "openai";
    const probe = recoveryProbe(r)!;
    assert.equal(probe.calls, n);
    const args = options(probe.command.split(" ").slice(2))!;
    assert.equal(args.recipe.id, id);
    assert.equal(args.recipe.deadlineMs, r.recipe.deadlineMs);
    assert.equal(args.recipe.api, "openai");
    assert.deepEqual(args.recipe.levels, [1]);
    assert.equal(args.local, false);
    assert.equal(args.recipe.requests + 1, n);
    assert.equal(args.recipe.pressureLimit, "warning");
    assert.ok(!probe.command.includes(r.modelHash));
  }
  r.pressure!.missing = true;
  assert.equal(recoveryProbe(r), null);
  r.pressure!.missing = false;
  r.stopped = "artifact-mismatch";
  assert.equal(recoveryProbe(r), null);
});
test("scaling uses total elapsed time and full matched windows, omitting missing clocks and tails", () => {
  const r = fixtureLoad(),
    [a, b, c] = loadCurve(r);
  assert.equal(a.rate, 87.5);
  assert.equal(b.rate, 150);
  assert.equal(b.relative, 150 / 87.5);
  assert.equal(b.efficiency, (150 / 87.5) * 50);
  assert.equal(c.incremental!, (17 * 60000) / (1200 * 3) - 150);
  assert.equal(c.low, 250);
  assert.equal(c.firstRatio, 2.6);
  assert.equal(c.slowdown, 1);
  assert.equal(c.p95, null);
  assert.equal(c.p99, null);
  const before = loadCurve(legacyLoad());
  assert.equal(before[0].firstRatio, null);
  r.stages[6].sources = { observed: 0, upstream: 8, replay: 0, "non-stream": 0 };
  assert.equal(loadCurve(r)[2].firstRatio, null);
  r.stages[3].maxInFlight = 1;
  assert.equal(loadCurve(r)[1].rate, null);
  assert.equal(loadCurve(r)[2].incremental, null);
  r.stages.length = 2;
  assert.equal(loadCurve(r)[0].rate, null);
});
test("zero goodput stays zero and cannot be a ratio denominator", () => {
  const r = fixtureLoad();
  for (const s of r.stages) s.correctTimely = 0;
  const [a, b] = loadCurve(r);
  assert.equal(a.rate, 0);
  assert.equal(b.relative, null);
  assert.equal(b.efficiency, null);
  assert.equal(b.low, 0);
});
test("same task order exposes persistent failure, pass swings and changes from serial", () => {
  const r = fixtureLoad();
  const data = taskDrift(r, 4)!;
  assert.equal(data[2].passed, 0);
  assert.equal(data[2].wrong, 3);
  assert.equal(data[2].changed, 0);
  assert.equal(data[3].changed, -3);
  assert.equal(data[7].changed, -1);
  assert.equal(data[7].stable, false);
  assert.deepEqual(data[7].codes, ["P", "W", "P"]);
  assert.equal(taskDrift(legacyLoad(), 1), null);
  r.stages[0].outcomes = undefined;
  assert.equal(taskDrift(r, 4)![7].changed, null);
  r.stages[7].incomplete = true;
  assert.equal(taskDrift(r, 4), null);
});
test("independent target replay keeps original goals and explains thresholds separately", () => {
  const r = fixtureLoad();
  const snapshot = JSON.stringify(r);
  const target = { minGoodput: 87, maxMissPct: 38, firstP50Ms: 260 };
  const [a, b, c] = replayTargets(r, target)!;
  assert.equal(a.maximumMinRate, 87);
  assert.equal(a.minimumMissPct, 13);
  assert.equal(b.minimumMissPct, 25);
  assert.equal(c.minimumMissPct, 38);
  assert.equal(c.minimumFirstMs, 260);
  assert.deepEqual(c.changes, [{ window: 2, now: "pass" }]);
  assert.deepEqual(replayTargets(r, { ...target, minGoodput: 88 })![0].missed, [1, 2, 3]);
  assert.equal(replayTargets(r, { ...target, maxMissPct: 100 }), null);
  assert.equal(JSON.stringify(r), snapshot);
  r.stages[6].firstVisibleCount = 0;
  const partial = replayTargets(r, target)![2];
  assert.equal(partial.minimumFirstMs, null);
  assert.equal(partial.counted, 2);
  assert.equal(replayTargets(r, { ...target, firstP50Ms: null })![2].counted, 3);
  r.stages[6].maxInFlight = 1;
  assert.equal(replayTargets(r, target)![2].counted, 0);
});
test("arrival accounting separates queue rejection, observed service and the schedule-only ceiling", () => {
  const r = fixtureLoad(),
    result = scheduledLoad(r)!;
  assert.deepEqual([result.admitted, result.planned, result.full, result.queued, result.useful], [21, 24, 3, 6, 15]);
  assert.equal(result.drain, 1500);
  assert.equal(result.worstQueue, 12);
  assert.equal(result.drainPct, 100 / 9);
  assert.equal(result.onSchedule, 75);
  assert.equal(result.actual, (15 * 60000) / 13500);
  r.stages[9].drainMs = undefined;
  assert.equal(scheduledLoad(r)!.onSchedule, null);
  assert.equal(scheduledLoad(r)!.drain, null);
  r.stages.pop();
  assert.equal(scheduledLoad(r), null);
  assert.equal(scheduledLoad(legacyLoad()), null);
});
test("batch import validates in order and quarantines corrupt, redundant and conflicting observations", async () => {
  const base = fixtureLoad(),
    b = fixtureLoad(2),
    c = fixtureLoad(3);
  const result = await readRepeats(base, [
    upload(b),
    upload(c),
    upload(b),
    upload({ ...b, elapsedMs: 44000 }),
    upload({}),
    upload(base),
    new File(["x".repeat(262145)], "name"),
  ]);
  assert.deepEqual(
    result?.map((row) => ("issue" in row ? row.issue : row.run.runId)),
    ["conflict", c.runId, "duplicate", "conflict", "invalid", "duplicate", "size"],
  );
  assert.ok(!JSON.stringify(result).includes("private-input"));
  assert.equal(replicate(base, result!).count, 2);
  assert.equal(await readRepeats(base, [upload(c)], () => false), null);
  let active = true;
  const file = upload(b);
  const original = file.text.bind(file);
  file.text = async () => {
    active = false;
    return original();
  };
  assert.equal(await readRepeats(base, [file], () => active), null);
  assert.equal(await readRepeats(base, Array(repeatLimit + 1).fill(file)), null);
});
test("multi-run verification excludes hardware ambiguity, origin mismatch and clock drift", () => {
  const base = fixtureLoad(),
    r = fixtureLoad(2);
  const blocked = () => replicate(base, [{ slot: 1, run: r }]).status[0].reason;
  assert.equal(blocked(), null);
  assert.equal(replicate(base, [{ slot: 1, run: r }], true).count, 0);
  r.repeat = { originRunId: base.runId, restart: false };
  assert.equal(replicate(base, [{ slot: 1, run: r }], true).count, 2);
  r.pressure!.missing = true;
  assert.equal(blocked(), "sensor");
  r.pressure!.missing = false;
  r.execution.source = "user-declared-remote";
  assert.equal(blocked(), "execution");
  r.execution.source = "user-declared-local";
  r.stages[0].sources = undefined;
  assert.equal(blocked(), "clock");
  r.stages[0].maxInFlight = 0;
  assert.equal(blocked(), "partial");
  r.artifact = { status: "unknown" };
  assert.equal(blocked(), "model");
  r.recipeSha256 = "f".repeat(64);
  assert.equal(blocked(), "recipe");
});
test("replication exposes worst-level sensitivity without reporting independent hardware", async () => {
  const base = fixtureLoad(),
    b = fixtureLoad(2),
    c = fixtureLoad(3);
  c.stages[0].firstVisibleP50Ms = 290;
  const files = await readRepeats(base, [upload(b), upload(c)]);
  const stats = replicate(base, files!);
  assert.equal(stats.valid, true);
  assert.equal(stats.count, 3);
  assert.equal(stats.common, null);
  assert.deepEqual(stats.influential, [{ slot: 2, without: 2 }]);
  assert.deepEqual(stats.summaries[0].rate, { min: 87.5, max: 87.5 });
  const fixed = [base, b, c].flatMap(r => r.stages.filter(s => s.level === 1 && s.mode === "closed"));
  assert.deepEqual(stats.summaries[0].overall, {
    correct: fixed.reduce((n, s) => n + s.correctTimely, 0),
    planned: fixed.reduce((n, s) => n + s.planned, 0),
  });
  const limited = replicate(base, [files![0], { slot: 2, issue: "invalid" }]);
  assert.equal(limited.summaries[0].overall?.planned, 2 * base.recipe.requests * base.recipe.windows);
  assert.deepEqual(stats.summaries[0].repeated, [3]);
  assert.deepEqual(stats.summaries[2].repeated, [3, 4]);
  assert.equal(replicate(base, [files![0]]).common, 2);
  assert.equal(stats.summaries[2].p95, null);
});
test("sharing defaults to unlinked totals with optional timing and workload, never a runnable receipt", async () => {
  const r = await parseDeviceReceipt(upload(fixtureLoad()));
  const before = JSON.stringify(r);
  for (const work of [true, false])
    for (const timings of [false, true]) {
      const result = shareObservation(r, work, timings);
      assert.equal(result.fixed[0].perMinute !== undefined, timings);
      assert.equal(result.publicTask !== undefined, work);
      assert.equal(result.scheduled?.perMinute !== undefined, timings);
      assert.equal(result.totals.correctOnTime, 71);
      const preview = JSON.stringify(result);
      for (const field of [
        r.runId,
        r.startedAt,
        r.controller.chip!,
        r.controller.node,
        r.modelHash,
        r.recipeSha256,
        r.recipe.tasksSha256,
        "prompt",
        "answer",
        "digest",
        "originRunId",
        "quantization",
        "private-input",
      ])
        assert.ok(!preview.includes(field));
      await assert.rejects(parseDeviceReceipt(upload(result)));
    }
  assert.equal(JSON.stringify(r), before);
});

test("observation v2 keeps underfilled windows separate from achieved load, v1 remains opt-in", async () => {
  const {legacyObservation} = await import("../features/benchmark/device-replication");
  const r = await parseDeviceReceipt(upload(fixtureLoad()));
  const level = r.stages.find(s => s.mode === "closed" && s.level > 1)!;
  assert.equal(shareObservation(r,false,true).complete,true);
  level.maxInFlight = 1;
  const current = shareObservation(r,false,false);
  assert.equal(current.schema,"first-llm-studio.device-observation.v2");
  assert.equal(current.complete,false);
  assert.equal(current.windowsComplete,true);
  const point = current.fixed.find(row=>row.requestedInFlight===level.level)!;
  assert.equal(point.reachedWindows,r.recipe.windows-1);
  assert.equal(point.onTimeCorrect,null);
  assert.equal(point.planned,r.recipe.requests*r.recipe.windows);
  assert.ok(!("firstVisible" in point));
  const legacy = legacyObservation(r,false,true);
  assert.equal(legacy.schema,"first-llm-studio.device-observation.v1");
  assert.equal(legacy.complete,true);
  assert.equal(legacy.fixed.find(row=>row.inFlight===level.level)?.onTimeCorrect,null);
});

test("a pressure stop is a measured event, not a missing sensor in observation v2", async () => {
  const { legacyObservation } = await import("../features/benchmark/device-replication");
  const r = await parseDeviceReceipt(upload(fixtureLoad()));
  const read = () => {
    const v = shareObservation(r, false, false);
    return [v.pressureObserved, v.pressurePeak, v.pressureCoverage, v.stoppedForPressure];
  };
  r.pressure = undefined;
  assert.deepEqual(read(), [false, null, "none", false]);
  r.pressure = { sensor: null, missing: true, peak: null, limit: "warning" };
  assert.deepEqual(read(), [false, null, "none", false]);
  r.pressure = { sensor: "darwin-vm", missing: true, peak: "normal", limit: "warning" };
  assert.deepEqual(read(), [true, "normal", "partial", false]);
  r.pressure = { sensor: "darwin-vm", missing: false, peak: "warning", limit: "warning" };
  r.stopped = "memory-pressure";
  assert.deepEqual(read(), [true, "warning", "complete", true]);
  assert.equal(shareObservation(r, false, false).complete, false);
  assert.equal(legacyObservation(r, false, false).pressureObserved, false);
});

test("a new receipt ID, new hardware label or reordered fields cannot turn identical observations into another run", async () => {
  const base = fixtureLoad();
  const copy = structuredClone(base);
  copy.runId = fixtureLoad(4).runId;
  copy.controller.chip = "Different label";
  copy.repeat = {originRunId:base.runId, restart:false};
  copy.stages = copy.stages.map(row => ({...Object.fromEntries(Object.entries(row).reverse())} as typeof row));
  const files = await readRepeats(base, [upload(copy)]);
  assert.ok(files);
  for (const direct of [false, true]) {
    const result = replicate(base, files, direct);
    assert.equal(result.count, 0);
    assert.equal(result.valid, false);
    assert.equal(result.status[0].reason, "copy");
    assert.equal(result.common, null);
    assert.deepEqual(result.summaries, []);
  }
});

test("distinct starts can repeat a result on the same device, while copied windows contribute only once", async () => {
  const base = fixtureLoad();
  const next = fixtureLoad(2);
  const copy = {...next,runId:fixtureLoad(3).runId};
  const reordered = Object.fromEntries(Object.entries(next).reverse());
  const sameId = await readRepeats(base, [upload(next), upload(reordered)]);
  assert.ok(sameId);
  assert.deepEqual(replicate(base, sameId).status.map(s => s.reason), [null, "duplicate"]);
  const entries = await readRepeats(base, [upload(next), upload(copy)]);
  assert.ok(entries);
  for (const order of [entries, [...entries].reverse()]) {
    const stats = replicate(base, order);
    assert.equal(stats.count, 2);
    assert.equal(stats.status[0].reason, null);
    assert.equal(stats.status[1].reason, "copy");
    assert.equal(stats.summaries[0].overall?.planned, 2 * base.recipe.windows * base.recipe.requests);
    assert.deepEqual(stats.influential, []);
  }
  const simultaneous = structuredClone(next);
  simultaneous.stages[0].firstVisibleP50Ms = 115;
  simultaneous.runId = fixtureLoad(4).runId;
  assert.equal(replicate(base, [{slot:1,run:next}, {slot:2,run:simultaneous}]).count,3);
});
