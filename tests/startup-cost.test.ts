import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { parseDeviceReceipt, type Receipt } from "../features/benchmark/device-receipt";
import { startupPair } from "../features/benchmark/startup-pairs";
import {
  costDelta,
  dailyWait,
  readCostCandidate,
  shareDailyWait,
  type CostIssue,
} from "../features/benchmark/startup-cost";
import { costFixtures } from "./fixtures/startup-cost";

const file = (r: unknown) => new File([JSON.stringify(r)], "do-not-share.json");
const anchor = async ({ base } = costFixtures()) => {
  const result = startupPair(
    await parseDeviceReceipt(file(base.warm)),
    await parseDeviceReceipt(file(base.cold)),
  );
  assert.ok("pair" in result);
  return result.pair;
};
const report = async (fixtures = costFixtures()) => {
  const { other } = fixtures;
  const result = await readCostCandidate(await anchor(fixtures), [file(other.warm), file(other.cold)]);
  assert.ok("report" in result, JSON.stringify(result));
  return result.report;
};

test("26–29 · candidate files are exactly two, validated, linked and distinct", async () => {
  const pair = await anchor();
  const {
    other: { cold, warm },
  } = costFixtures();
  for (const files of [[], [file(warm)], [file(warm), file(cold), file(cold)]]) {
    assert.deepEqual(await readCostCandidate(pair, files), { issue: "count" });
  }
  for (const bad of [
    file({ ...cold, answer: "private" }),
    file({ ...cold, recipeSha256: "0".repeat(64) }),
    new File(["{"], "x"),
    new File([" ".repeat(262145)], "x"),
    new File(['{"runId":"hidden",' + JSON.stringify(cold).slice(1)], "x"),
  ]) {
    assert.deepEqual(await readCostCandidate(pair, [bad, file(warm)]), { issue: "invalid" });
  }
  assert.deepEqual(await readCostCandidate(pair, [file(pair.cold), file(pair.warm)]), { issue: "same" });
  const result = await report();
  assert.deepEqual(result.total, { base: { cold: 2100, warm: 1100 }, candidate: { cold: 3100, warm: 600 } });
  assert.deepEqual(result.first, { base: { cold: 2000, warm: 1000 }, candidate: { cold: 3000, warm: 500 } });
  warm.repeat!.restart = true;
  assert.deepEqual(await readCostCandidate(pair, [file(cold), file(warm)]), { issue: "link" });
  warm.repeat!.restart = false;
  warm.repeat!.originRunId = pair.cold.runId;
  assert.deepEqual(await readCostCandidate(pair, [file(cold), file(warm)]), { issue: "link" });
});

test("29–35 · no mixing sessions, environments or inconsistent probe settings", async () => {
  const pair = await anchor();
  const changes: [CostIssue, (r: Receipt) => void][] = [
    ["overlap", (r) => (r.startedAt = new Date(Date.parse(r.startedAt) - 16000).toISOString())],
    ["duplicateArtifact", (r) => (r.artifact = pair.cold.artifact)],
    ["host", (r) => (r.controller.node = "22.0.1")],
    ["host", (r) => (r.controller.memoryGiB = 64)],
    [
      "engine",
      (r) => {
        if (r.artifact?.status === "catalog-match") r.artifact.version = "0.32.0";
      },
    ],
    [
      "recipe",
      (r) => {
        r.recipe.timeoutMs++;
        r.recipeSha256 = createHash("sha256").update(JSON.stringify(r.recipe)).digest("hex");
      },
    ],
    ["pressure", (r) => (r.pressure!.sensor = "available-ratio")],
    ["pressure", (r) => (r.pressure!.missing = true)],
    ["others", (r) => (r.residency!.before.others = r.residency!.after.others = 1)],
    ["input", (r) => (r.warmup.thinkingRequested = null)],
    ["input", (r) => (r.warmup.inputChars = 42)],
    ["input", (r) => delete r.warmup.inputBytes],
    ["clock", (r) => (r.warmup.timely = !r.warmup.timely)],
  ];
  for (const [issue, mutate] of changes) {
    const {
      other: { cold, warm },
    } = costFixtures();
    mutate(cold);
    mutate(warm);
    assert.deepEqual(await readCostCandidate(pair, [file(cold), file(warm)]), { issue }, String(mutate));
  }
  const fixtures = costFixtures();
  for (const r of Object.values(fixtures.other)) r.modelHash = pair.cold.modelHash;
  const sameName = await report(fixtures);
  assert.equal(sameName.sameName, true);
  assert.deepEqual(sameName.quantization, { base: "Q4_K_M", candidate: "Q5_K_M" });
});

test("36–40 · incompatible first text never overrides total or on-time quality", async () => {
  for (const mutate of [
    (r: Receipt) => (r.warmup.transport = "buffered"),
    (r: Receipt) => (r.warmup.source = "upstream"),
    (r: Receipt) => (r.warmup.firstVisibleMs = null),
  ]) {
    const f = costFixtures();
    mutate(f.other.warm);
    mutate(f.other.cold);
    const data = await report(f);
    assert.equal(data.first, null);
    assert.deepEqual(dailyWait(data, "first", "20", "2"), { issue: "unavailable" });
    assert.equal(dailyWait(data, "total", "20", "2").estimate?.candidateMinusBaseMs, -7000);
    assert.equal(data.quality.cold.candidate.probe, "late");
    assert.equal(data.quality.cold.review, true);
    assert.equal(data.quality.warm.candidate.probe, "pass");
    assert.equal(data.quality.warm.review, false);
  }
  const f = costFixtures();
  f.other.cold.warmup.correct = false;
  const first = f.other.warm.stages[0];
  first.outcomes = "WPWPPPPP";
  first.correct = first.correctTimely = 6;
  first.businessGoodputPerMin = 75;
  first.correctTimelyByLength!.short--;
  const data = await report(f);
  assert.equal(data.quality.cold.candidate.probe, "wrong");
  assert.equal(data.quality.warm.review, true);
  assert.deepEqual(data.quality.warm.candidate.firstWindow, { passed: 6, planned: 8 });
  assert.equal(costDelta(5.221, 5.221), 0);
  assert.equal(costDelta(10.112, 9.111), -1.001);
});

test("41–43 · bound integer counts, include all-cold or all-warm, recalculate per metric", async () => {
  const data = await report();
  for (const n of ["", "01", "2.5", "-1", " 2", "2e1", "10001"]) {
    assert.deepEqual(dailyWait(data, "first", n, "0"), { issue: "requests" });
    assert.deepEqual(dailyWait(data, "first", "3", n), { issue: "cold" });
  }
  assert.deepEqual(dailyWait(data, "first", "3", "4"), { issue: "cold" });
  assert.equal(dailyWait(data, "first", "10000", "0").estimate?.candidateMs, 5000000);
  assert.equal(dailyWait(data, "first", "10", "10").estimate?.candidateMs, 30000);
  assert.equal(dailyWait(data, "total", "10", "10").estimate?.candidateMs, 31000);
  const mixed = dailyWait(data, "total", "3", "1").estimate!;
  assert.equal(mixed.baseMs, 4300);
  assert.equal(mixed.candidateMinusBaseMs, 0);
  assert.deepEqual(mixed.coldStartRanges, [
    { from: 0, to: 0, outcome: "less" },
    { from: 1, to: 1, outcome: "tie" },
    { from: 2, to: 3, outcome: "more" },
  ]);
});

test("44–45 · every cold-count interval matches exhaustive estimates down to one microsecond", async () => {
  const data = await report();
  for (const n of [1, 2, 3, 8, 9, 37, 10000]) {
    for (const cold of [-7, -1, 0, 1, 3]) {
      for (const warm of [-4, -1, 0, 1, 3]) {
        const base = { cold: 3, warm: 1 };
        const candidate = { cold: 3 + cold / 1000, warm: 1 + warm / 1000 };
        const value = dailyWait({ ...data, total: { base, candidate } }, "total", String(n), "0").estimate!;
        let i = 0;
        for (const range of value.coldStartRanges) {
          assert.equal(range.from, i);
          for (; i <= range.to; i++) {
            const delta = i * cold + (n - i) * warm;
            assert.equal(range.outcome, delta < 0 ? "less" : delta > 0 ? "more" : "tie");
          }
        }
        assert.equal(i, n + 1);
      }
    }
  }
});

test("46 · exported waits contain assumptions and counts without identity", async () => {
  const data = await report();
  const value = shareDailyWait(data, dailyWait(data, "first", "20", "2").estimate!);
  assert.equal(value.estimate.goal, "first");
  assert.deepEqual(value.probeMs, data.first);
  assert.equal(value.quality.cold.review, true);
  assert.doesNotMatch(
    JSON.stringify(value),
    /digest|modelHash|chip|runId|startedAt|Q[45]|Fixture|do-not-share|[a-f0-9]{32}/i,
  );
});

test("35 · reject contradictory timelines and sub-microsecond waits, allow rounded and partial clocks", async () => {
  const pair = await anchor();
  for (const patch of [
    { elapsedMs: 80, firstVisibleMs: 1, firstDeltaMs: 0, loadMs: 0 },
    {
      elapsedMs: 0.00001,
      firstVisibleMs: null,
      firstDeltaMs: null,
      loadMs: 0,
      endedMs: undefined,
      serviceMs: undefined,
      dispatchedMs: undefined,
      queueMs: undefined,
    },
    { firstVisibleMs: 0.00001, firstDeltaMs: 0, dispatchedMs: 0, queueMs: 0, serviceMs: 600 },
    { plannedMs: 1 },
    { enqueuedMs: 1 },
    { endedMs: 600.002 },
    { queueMs: 29.19 },
    { dispatchedMs: 29.19 },
    { serviceMs: 570.8 },
    { firstDeltaMs: 29 },
  ]) {
    const { other } = costFixtures();
    Object.assign(other.warm.warmup, patch);
    assert.deepEqual(
      await readCostCandidate(pair, [file(other.cold), file(other.warm)]),
      { issue: "clock" },
      JSON.stringify(patch),
    );
  }
  const f = costFixtures();
  Object.assign(f.other.warm.warmup, { endedMs: 600.001, queueMs: 29.194 });
  Object.assign(f.other.cold.warmup, {
    endedMs: undefined,
    queueMs: undefined,
    serviceMs: undefined,
    dispatchedMs: undefined,
  });
  assert.equal((await report(f)).total.candidate.warm, 600);
});

test("42–46 · daily completion limits remain explicit in both views and exports", async () => {
  const data = await report();
  data.total.base.cold = 8640;
  data.total.candidate.cold = 8640.001;
  for (const goal of ["first", "total"] as const) {
    const estimate = dailyWait(data, goal, "10000", "10000").estimate!;
    assert.deepEqual(estimate.completion, {
      base: { totalMs: 86400000, exceedsDay: false },
      candidate: { totalMs: 86400010, exceedsDay: true },
    });
    assert.deepEqual(shareDailyWait(data, estimate).estimate.completion, estimate.completion);
    assert.equal(dailyWait(data, goal, "10000", "0").estimate?.completion.candidate.exceedsDay, false);
  }
});
