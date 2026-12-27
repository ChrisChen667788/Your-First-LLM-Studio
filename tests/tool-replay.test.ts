import assert from "node:assert/strict";
import test from "node:test";
import { toolReplay, toolExample, emptyInput, shareReplay } from "@/features/benchmark/tool-replay";

test("meeting proposal, unwanted side effect and protocol parity stay separate", () => {
  const meeting = toolReplay(toolExample("meeting"));
  assert.equal(meeting.change, "fixed");
  assert.ok(meeting.a?.check.eligible && meeting.a.check.diff.value === 1);
  const unintended = toolReplay(toolExample("none"));
  assert.equal(unintended.change, "lost");
  const side = shareReplay(unintended).b;
  assert.deepEqual([side?.matched, side?.countMismatch, side?.nameMismatches], [0, 1, 0]);
  assert.equal(toolReplay(toolExample("protocol")).change, "both");
  assert.equal(toolReplay({ ...toolExample("meeting"), name: "unknown" }).change, "neither");
});
test("accept a single side, never pass a broken reply as no tool needed", () => {
  const demo = toolExample("none");
  assert.equal(toolReplay({ ...demo, b: "" }).change, "single");
  assert.equal(toolReplay({ ...demo, b: "{}" }).change, "unknown");
  assert.equal(toolReplay({ ...demo, a: "invalid" }).change, "unknown");
  assert.equal(toolReplay({ ...emptyInput, count: "0" }).a, null);
});
test("bad counts or duplicate expected keys stop both sides", () => {
  const demo = toolExample("protocol");
  for (const count of ["-1", "3.4", "33", "01", "", " 1", "1e2"])
    assert.equal(toolReplay({ ...demo, count }).valid, false);
  const dup = toolReplay({ ...demo, args: '{"x":1,"x":2}' });
  assert.deepEqual([dup.valid, dup.a, dup.b], [false, null, null]);
  const strict = { ...demo, args: '{"hour":10}' };
  assert.equal(toolReplay(strict).change, "neither");
  assert.equal(toolReplay({ ...strict, exact: false }).change, "both");
});
test("export counts only and explicitly record zero executions", () => {
  const input = { ...toolExample("meeting"), b: '{"message":{"content":"sensitive"},"done":true}' };
  const report = shareReplay(toolReplay(input));
  assert.equal(report.executed, 0);
  assert.equal(report.a?.checked, 1);
  assert.equal(report.b?.matched, 0);
  assert.doesNotMatch(JSON.stringify(report), /sensitive|Thursday|calendar|weekday|hour|call_1/);
});
