import assert from "node:assert/strict";
import test from "node:test";
import { parseDeviceReceipt } from "../features/benchmark/device-receipt";
import { compareStartup, shareStartup, startupBudget, startupCheck } from "../features/benchmark/startup-check";
import { startupFixture } from "./fixtures/startup-check";
test("validated originals distinguish all five warmup outcomes and a post-warmup pressure stop", async () => {
  for (const [kind, action] of [
    ["success", "done"],
    ["timeout", "timeout"],
    ["pressure", "pressure"],
    ["failure", "transport"],
    ["interrupted", "budget"],
    ["unsent", "identity"],
  ] as const) {
    const r = await parseDeviceReceipt(new File([JSON.stringify(startupFixture(kind))], "summary.json"));
    const q = startupCheck(r);
    assert.equal(q.action, action);
    assert.equal(q.state, kind === "pressure" ? "success" : kind);
    assert.equal(
      q.formal,
      r.stages.reduce((n, s) => n + s.dispatched, 0),
    );
    if (kind === "pressure") {
      assert.equal(q.formal, 0);
      assert.equal(q.pressureHigh, true);
    }
    if (kind === "timeout") {
      assert.equal(q.elapsed, 20002);
      assert.equal(q.load, null);
      assert.equal(q.pending, true);
    }
    if (kind === "unsent") assert.equal(q.elapsed, null);
  }
});
test("loading, elapsed, first delta, text and run budget use the respective clocks", () => {
  const r = startupFixture();
  const q = startupCheck(r);
  assert.equal(q.load, r.warmup.loadMs);
  assert.equal(q.firstDelta, 2134.733);
  assert.equal(q.firstVisible, 2134.784);
  assert.equal(q.unusedMs, 135000);
  r.warmup.loadMs = r.warmup.elapsedMs! + 1;
  assert.ok(startupCheck(r).conflict);
  r.warmup.firstDeltaMs = 2180;
  assert.equal(startupCheck(r).firstVisible, null);
  r.elapsedMs = 999999;
  assert.equal(startupCheck(r).unusedMs, 0);
  r.warmup.status = "http-error";
  assert.equal(startupCheck(r).action, "service");
  r.warmup.status = "invalid-payload";
  assert.equal(startupCheck(r).action, "payload");
});
test("startup differences require distinct, complete, comparable records and known pre-warmup residency", () => {
  const a = startupFixture(),
    b = startupFixture("success", 2);
  b.warmup.elapsedMs! += 20;
  b.warmup.loadMs! -= 13;
  const diff = compareStartup(a, b);
  assert.equal(diff.elapsedDelta, 20);
  assert.equal(diff.loadDelta, -13);
  assert.equal(compareStartup(a, a).elapsedDelta, null);
  const unverified = structuredClone(b);
  unverified.artifact = { status: "unknown" };
  assert.equal(compareStartup(a, unverified).scope.artifact, "unknown");
  assert.equal(compareStartup(a, unverified).elapsedDelta, null);
  for (const change of [
    () => {
      b.residency!.before = { status: "resident", identity: "name", others: 1 };
    },
    () => {
      b.modelHash = "a".repeat(64);
    },
    () => {
      b.execution.source = "user-declared-remote";
    },
    () => {
      b.recipe.timeoutMs++;
    },
    () => {
      b.recipe.maxSeconds++;
    },
    () => {
      b.recipe.deadlineMs++;
    },
    () => {
      b.recipe.tasksSha256 = "1".repeat(64);
    },
    () => {
      b.pressure!.missing = true;
    },
    () => {
      b.warmup.loadMs = 90000;
    },
    () => {
      b.controller.memoryGiB++;
    },
    () => {
      b.stopped = "budget";
    },
  ]) {
    const saved = structuredClone(b);
    change();
    const result = compareStartup(a, b);
    assert.equal(result.elapsedDelta, null);
    assert.equal(result.loadDelta, null);
    Object.assign(b, saved);
  }
  const other = startupFixture("pressure", 3);
  const paused = compareStartup(startupFixture("timeout", 4), other);
  assert.equal(paused.scope.wait, "different");
  assert.equal(paused.scope.settings, "same");
  assert.equal(paused.comparable, false);
});
test("serial planning keeps timeout separate from deadline, includes one warmup and all arrival windows, and never mutates the recipe", () => {
  const r = startupFixture();
  const source = structuredClone(r);
  for (const [wait, seconds] of [
    ["0", "120"],
    ["1e3", "120"],
    ["300001", "1"],
    ["1", "1801"],
    ["1", "1.1"],
    ["", "2"],
    ["-1", "9"],
  ])
    assert.equal(startupBudget(r, wait, seconds), null);
  const planned = startupBudget(r, "1000", "9")!;
  assert.equal(planned.requests, 96);
  assert.equal(planned.first, 9000);
  assert.equal(planned.serial, 97000);
  assert.equal(planned.room, "partial");
  assert.equal(planned.shortDeadline, false);
  assert.equal(startupBudget(r, "1000", "1")!.room, "warmup");
  assert.equal(startupBudget(r, "1000", "8")!.room, "first");
  assert.equal(startupBudget(r, "999", "97")!.room, "all");
  assert.equal(startupBudget(r, "999", "97")!.shortDeadline, true);
  assert.equal(startupBudget(r, "300000", "1800")!.remaining, 1500000);
  assert.deepEqual(r, source);
});
test("status export never includes timings, user identity, filenames, hashes or the draft by default", () => {
  const r = startupFixture("timeout");
  const other = startupFixture("pressure", 3);
  const preview = shareStartup(r, other, null);
  assert.equal(preview.simulation, null);
  assert.equal(preview.secondary?.action, "pressure");
  const active = shareStartup(r, other, startupBudget(r, "30000", "90"));
  assert.equal(active.simulation?.room, "first");
  const raw = JSON.stringify(active);
  for (const str of [
    r.runId,
    r.startedAt,
    r.modelHash,
    r.recipeSha256,
    r.controller.chip!,
    "20000",
    "60000",
    "90000",
    "30000",
    "elapsedMs",
    "prompt",
  ])
    assert.ok(!raw.includes(str));
});
