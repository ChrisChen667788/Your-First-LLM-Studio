import assert from "node:assert/strict";
import test from "node:test";
import { deliveryCounts, deliveryReason, deliveryRows, filterDelivery } from "@/features/benchmark/delivery-review";
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import { buildUpgradePairs } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function items(n = 3, rounds = 2) {
  return buildUpgradePairs(upgradeReportFixture(n, false, rounds)).map((pair, i) => ({ pair, number: i + 1 }));
}

test("4.7 · each rule task/round once, even when the answer directory highlights decisive rows", () => {
  const all = items();
  all[0].pair.preference = true;
  all[1].pair.sameCase = false;
  const rows = deliveryRows(all.reverse());
  assert.deepEqual(
    rows.map((r) => [r.number, r.round]),
    [
      [3, 1],
      [4, 2],
      [5, 1],
      [6, 2],
    ],
  );
  assert.equal(
    deliveryRows(buildUpgradePairs(upgradeReportFixture(2, true, 3)).map((pair, i) => ({ pair, number: i }))).length,
    0,
  );
});

test("4.7 · final calls preserve separate failure causes; opaque failures and absent dispatch are different", () => {
  const a = items()[0].pair.baseline!;
  const failed = { ...a, ok: false };
  assert.equal(deliveryReason(failed), "failed");
  assert.equal(deliveryReason({ ...failed, latencyMs: 0 }), "unknown");
  assert.equal(deliveryReason({ ...failed, warning: "out of memory" }), "oom");
  assert.equal(deliveryReason({ ...failed, warning: "request timed out" }), "timeout");
  assert.equal(deliveryReason({ ...failed, warning: "aborted" }), "cancelled");
  assert.equal(deliveryReason({ ...a, dispatchUnknown: true }), "unknown");
  assert.equal(deliveryReason({ ...a, dispatched: false }), "skipped");
  assert.equal(deliveryReason(undefined), "missing");
  const records = items(1, 1);
  Object.assign(records[0].pair.baseline!, failed, { warning: "timed out" });
  Object.assign(records[0].pair.candidate!, failed, { warning: "out of memory" });
  const rows = deliveryRows(records);
  assert.equal(rows[0].baseline.reason, "timeout");
  assert.equal(rows[0].candidate.reason, "oom");
});

test("4.7 · independent of rule score, preview, prior attempts and content length", () => {
  const a = items()[0].pair.baseline!;
  for (const text of ["A", "否", "0", "😀", '{"label":"<think>"}'])
    assert.equal(deliveryReason({ ...a, outputText: text, passed: false }), "body");
  for (const text of ["", "\n", "\u200B\uFEFF"]) assert.equal(deliveryReason({ ...a, outputText: text }), "empty");
  assert.equal(deliveryReason({ ...a, outputPreview: "yes", outputText: undefined }), "unsaved");
  assert.equal(deliveryReason({ ...a, outputTruncated: true }), "archived");
  const legacy = { ...a, outputTruncated: undefined, outputText: "A".repeat(BENCHMARK_OUTPUT_LIMIT) };
  assert.equal(deliveryReason(legacy), "archived");
  assert.equal(deliveryReason({ ...legacy, outputTruncated: false }), "body");
  assert.equal(deliveryReason({ ...legacy, finishReason: "max_tokens" }), "length");
  assert.equal(deliveryReason({ ...a, runtimeEvidence: { inputTruncated: true } }), "input");
  assert.equal(deliveryReason({ ...a, finishReason: "tool_calls" }), "tool");
  assert.equal(deliveryReason({ ...a, finishReason: "content_filter" }), "filtered");
  assert.equal(deliveryReason({ ...a, finishReason: "unknown-vendor-value" }), "ending");
});

test("4.8–4.9 · loss, recovery, common failure and inconclusive records have separate denominators", () => {
  const all = items();
  all[0].pair.candidate!.outputText = "";
  all[1].pair.baseline!.outputText = "";
  all[2].pair.candidate!.finishReason = "length";
  all[2].pair.baseline!.outputText = "";
  all[3].pair.candidate!.outputTruncated = true;
  all[4].pair.baseline = undefined;
  all[4].pair.candidate!.outputText = "";
  Object.assign(all[5].pair.baseline!, {
    resumedFromCheckpoint: true,
    finishReason: "stop",
    priorAttempts: [{ state: "timeout", elapsedMs: 1000 }],
  });
  const rows = deliveryRows(all);
  assert.deepEqual(
    rows.map((r) => r.change),
    ["lost", "recovered", "neither", "unknown", "unknown", "both"],
  );
  const counts = deliveryCounts(rows);
  assert.equal(counts.total, 6);
  assert.equal(counts.comparable, 4);
  assert.equal(counts.baseline.known, 5);
  assert.equal(counts.baseline.available, 3);
  assert.equal(counts.baseline.unconfirmedStop, 2);
  assert.equal(counts.baseline.reused, 1);
  assert.equal(counts.candidate.known, 5);
  assert.equal(counts.candidate.available, 2);
  assert.equal(counts.baseline.causes.timeout, 0);
  assert.deepEqual(
    filterDelivery(rows, "failures").map((r) => r.number),
    [1, 2, 3, 5],
  );
  assert.deepEqual(
    filterDelivery(rows, "failures", "length").map((r) => r.number),
    [3],
  );
  assert.deepEqual(
    filterDelivery(rows, "lost", "empty").map((r) => r.number),
    [1],
  );
  assert.equal(filterDelivery(rows, "lost", "missing").length, 0);
  assert.equal(deliveryCounts([]).comparable, 0);
});

test("4.9 · preview and export contain only fixed keys and non-negative integer leaves", () => {
  const all = items(1, 1);
  Object.assign(all[0].pair.candidate!, { outputText: "private", warning: "secret" });
  const counts = deliveryCounts(deliveryRows(all));
  function walk(node: unknown) {
    if (typeof node === "object" && node) Object.values(node).forEach(walk);
    else assert.ok(typeof node === "number" && node >= 0 && Number.isInteger(node));
  }
  walk(counts);
  assert.doesNotMatch(JSON.stringify(counts), /private|secret|case-|题目|item-|回答|source-|发票/);
});
