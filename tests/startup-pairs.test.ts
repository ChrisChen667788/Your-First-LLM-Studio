import assert from "node:assert/strict";
import test from "node:test";
import { compareStartup } from "../features/benchmark/startup-check";
import {
  pairBudget,
  pairSummary,
  readStartupPairs,
  shareStartupPairs,
  startupPair,
  type PairIssue,
} from "../features/benchmark/startup-pairs";
import { parseDeviceReceipt, type Receipt } from "../features/benchmark/device-receipt";
import { probeFixtures } from "./fixtures/startup-pairs";

const file = (record: unknown) => new File([JSON.stringify(record)], "local-test.json");
const pair = ({ cold, warm } = probeFixtures()) => {
  const result = startupPair(cold, warm);
  assert.ok("pair" in result, JSON.stringify("issue" in result ? result.issue : ""));
  return result.pair;
};

test("cold-to-resident contrast is order invariant, without relaxing same-state comparisons", async () => {
  const { cold, warm } = probeFixtures();
  const [c, w] = await Promise.all([cold, warm].map((r) => parseDeviceReceipt(file(r))));
  assert.equal(compareStartup(c, w).comparable, false);
  assert.deepEqual(startupPair(w, c), startupPair(c, w));
  const result = pair({ cold: c, warm: w });
  assert.equal(result.gapMs, 15000);
  assert.deepEqual(result.metrics.first, { cold: 2000, warm: 1000, delta: -1000 });
  assert.equal(result.metrics.load.delta, -1000);
  assert.equal(result.metrics.total.delta, -1000);
  assert.equal(result.metrics.windowFirst.delta, 0);
  assert.equal(result.metrics.windowTotal.delta, 0);
  assert.equal(c.stages[0].correctTimely, 7);
});
const changes: [PairIssue, (r: Receipt, cold: Receipt) => void][] = [
  ["same", (w, c) => (w.runId = c.runId)],
  ["state", (w, c) => (w.residency!.before = c.residency!.before)],
  ["state", (w) => delete w.residency],
  ["state", (w) => (w.residency!.before.identity = "name")],
  ["after", (w) => (w.residency!.after.identity = "name")],
  ["link", (w) => delete w.repeat],
  ["link", (w) => (w.repeat!.restart = true)],
  ["link", (w) => (w.repeat!.originRunId = probeFixtures(8).cold.runId)],
  ["link", (w, c) => (c.repeat = { originRunId: w.runId, restart: false })],
  ["order", (w, c) => (w.startedAt = new Date(Date.parse(c.startedAt) + 44999).toISOString())],
  ["host", (w) => (w.controller.chip = null)],
  ["host", (w) => (w.controller.release = "new")],
  ["host", (w) => (w.execution.source = "unknown")],
  ["model", (w) => (w.modelHash = "f".repeat(64))],
  ["model", (w) => (w.artifact = { status: "changed" })],
  [
    "model",
    (w) => {
      if (w.artifact?.status === "catalog-match") w.artifact.version = "2.0.0";
    },
  ],
  [
    "model",
    (w) => {
      if (w.artifact?.status === "catalog-match") w.artifact.digest = "a".repeat(64);
    },
  ],
  [
    "model",
    (w) => {
      if (w.artifact?.status === "catalog-match") w.artifact.quantization = "FP16";
    },
  ],
  ["recipe", (w) => w.recipe.timeoutMs++],
  ["recipe", (w) => w.recipe.windows++],
  ["recipe", (w) => (w.recipeSha256 = "b".repeat(64))],
  ["pressure", (w) => (w.pressure!.sensor = "available-ratio")],
  ["pressure", (w) => (w.pressure!.peak = "warning")],
  ["pressure", (w) => (w.pressure!.missing = true)],
  ["others", (w) => (w.residency!.before.others = null)],
  ["others", (w) => (w.residency!.after.others = 1)],
  ["others", (w) => (w.residency!.after.others = w.residency!.before.others = 2)],
  ["failed", (w) => (w.stopped = "cancelled")],
  ["failed", (w) => (w.warmup.serverCancellation = "unknown")],
  ["failed", (w) => (w.stages[0].incomplete = true)],
  ["clock", (w) => (w.warmup.loadMs = 20000)],
  ["clock", (w) => (w.warmup.firstVisibleMs = 10)],
];
test("different launch states never override identity, origin, scope or pressure restrictions", () => {
  for (const [issue, mutate] of changes) {
    const { cold, warm } = probeFixtures();
    mutate(warm, cold);
    assert.deepEqual(startupPair(cold, warm), { issue }, String(mutate));
  }
  const { cold, warm } = probeFixtures();
  cold.residency!.before = warm.residency!.before;
  assert.deepEqual(startupPair(cold, warm), { issue: "state" });
});
test("a run must accommodate the probe and every sequential window, allowing rounding", async () => {
  const { cold, warm } = probeFixtures();
  const total = warm.stages.reduce((ms, stage) => ms + stage.durationMs, warm.warmup.elapsedMs!);
  warm.elapsedMs = total - 0.001;
  assert.ok("pair" in startupPair(cold, await parseDeviceReceipt(file(warm))));
  warm.elapsedMs = total - 1;
  assert.deepEqual(startupPair(cold, await parseDeviceReceipt(file(warm))), { issue: "clock" });
  cold.elapsedMs = cold.warmup.elapsedMs!;
  warm.elapsedMs = total;
  assert.deepEqual(startupPair(warm, await parseDeviceReceipt(file(cold))), { issue: "clock" });
});
test("buffered probes do not create first-text evidence even with a streaming source label", async () => {
  const { cold, warm } = probeFixtures();
  warm.warmup.transport = "buffered";
  const p = pair({cold, warm: await parseDeviceReceipt(file(warm))});
  assert.deepEqual(p.metrics.first, { cold: 2000, warm: null, delta: null });
  assert.equal(p.metrics.total.delta, -1000);
  assert.equal(p.metrics.load.delta, -1000);
  assert.equal(pairSummary([p]).missing, 1);
  warm.warmup.transport = "sse";
  assert.deepEqual(pair({cold, warm}).metrics.first, {cold:2000, warm:1000, delta:null});
});
test("missing timing affects only that metric, preserving the quality denominator", () => {
  const fixtures = probeFixtures(),
    { warm } = fixtures;
  warm.warmup.loadMs = null;
  warm.warmup.source = "upstream";
  warm.stages[0].firstVisibleCount--;
  warm.stages[0].correctTimely = 5;
  const result = pair(fixtures);
  assert.equal(result.metrics.first.delta, null);
  assert.equal(result.metrics.load.delta, null);
  assert.equal(result.metrics.windowFirst.delta, null);
  assert.equal(result.metrics.windowTotal.delta, 0);
  assert.equal(result.metrics.total.delta, -1000);
  assert.equal(result.warm.stages[0].correctTimely, 5);
  assert.equal(result.warm.stages[0].planned, 8);
  assert.equal(pairSummary([result]).missing, 1);
  assert.equal(pairSummary([result]).firstVisibleWarmMinusColdMs, null);
});
test("multi-pair import matches shuffled origins, checks every file and rejects overlapping windows", async () => {
  const base = pair();
  const x = probeFixtures(2, 500),
    y = probeFixtures(3, 0);
  const read = (...records: unknown[]) => readStartupPairs(base, records.map(file));
  const good = await read(y.warm, x.warm, x.cold, y.cold);
  assert.ok("pairs" in good);
  assert.deepEqual(
    good.pairs.map((p) => p.metrics.first.delta),
    [500, 0],
  );
  assert.deepEqual(await read(x.cold), { issue: "count" });
  assert.deepEqual(await read(...Array(12).fill(x.cold)), { issue: "count" });
  assert.deepEqual(await read(x.cold, { ...x.warm, path: "not-expected" }), { issue: "invalid" });
  assert.deepEqual(await read(base.cold, base.warm), { issue: "same" });
  assert.deepEqual(await read(x.cold, x.cold), { issue: "same" });
  assert.deepEqual(await read(x.cold, y.warm), { issue: "link" });
  y.warm.repeat!.originRunId = x.cold.runId;
  assert.deepEqual(await read(x.cold, y.warm, x.warm, y.cold), { issue: "link" });
  for (const r of [x.cold, x.warm]) r.controller.chip = "Other";
  assert.deepEqual(await read(x.cold, x.warm), { issue: "host" });
  const z = probeFixtures(4);
  z.cold.startedAt = base.cold.startedAt;
  assert.deepEqual(await read(z.cold, z.warm), { issue: "overlap" });
  assert.equal(base.metrics.first.delta, -1000);
});
test("median uses signed per-pair differences, keeps missing observations and scoped retest costs", () => {
  const one = pair(),
    two = pair(probeFixtures(2, 500)),
    three = pair(probeFixtures(3, 0)),
    blank = probeFixtures(4);
  blank.warm.warmup.source = undefined;
  const pairs = [one, two, three, pair(blank)];
  assert.equal(pairSummary([one]).firstVisibleWarmMinusColdMs, null);
  assert.equal(pairSummary([one, two]).firstVisibleWarmMinusColdMs?.median, -250);
  assert.deepEqual(pairSummary(pairs), {
    pairs: 4,
    usable: 3,
    missing: 1,
    faster: 1,
    slower: 1,
    tied: 1,
    firstVisibleWarmMinusColdMs: { min: -1000, max: 500, median: 0 },
  });
  const { recipe } = one.cold;
  for (const v of ["", "0", "6", "01", "1.5", "-1", "1e2"]) assert.equal(pairBudget(recipe, v), null);
  assert.deepEqual(pairBudget(recipe, "1"), { runs: 2, requests: 194, seconds: 360 });
  const plan = pairBudget(recipe, "5");
  assert.deepEqual(plan, { runs: 10, requests: 970, seconds: 1800 });
  const share = shareStartupPairs(pairs, plan);
  assert.deepEqual(Object.keys(share), ["schema", "summary", "plan"]);
  assert.doesNotMatch(
    JSON.stringify(share),
    /runId|recipe|startedAt|input|tasks|model|chip|prompt|[a-f0-9]{32}/i,
  );
});
