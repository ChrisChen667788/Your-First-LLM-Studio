import test from "node:test";
import assert from "node:assert/strict";
import { phaseAnalysis, nextGeneration } from "@/features/benchmark/portable-phases";
import type { AttemptEvent } from "@/features/benchmark/portable-attempts";

function event(attempt: string, start = 0, end = 100, opts: Partial<AttemptEvent> = {}): AttemptEvent {
  return {
    scope: "SecretScope",
    side: "A",
    line: 7,
    attempt,
    phase: "saved",
    source: "PrivateHost",
    clock: "SecretClock",
    text: "PrivateAnswer",
    at: new Date(end).toISOString(),
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(end).toISOString(),
    config: "PrivateModel",
    inputBand: "64",
    phaseMs: { preflight: 0, load: 15, generation: 50 },
    ...opts,
  };
}
test("36 · explicit zero survives, absent and disputed stages are not silently zero-filled", () => {
  const a = event("X");
  const { overview } = phaseAnalysis([a, a, { ...a, phaseMs: { load: 20 } }, { ...a, attempt: undefined }]);
  assert.equal(overview.samples, 1);
  assert.equal(overview.anonymous, 1);
  assert.deepEqual(
    overview.phases.map((s) => s.saved?.minMs),
    [0, undefined, undefined, 50],
  );
});
test("37 · union accounts for nested and adjacent intervals, unrelated clocks are separate", () => {
  const a = [event("a"), event("b", 50, 90), event("c", 90, 150), event("d", 180, 230)];
  assert.equal(phaseAnalysis(a).overview.coveredMs, 200);
  assert.equal(phaseAnalysis(a).overview.overlapping, 3);
  assert.equal(phaseAnalysis([...a, event("e", 300, 400, { source: "OtherHost" })]).overview.coveredMs, null);
  assert.equal(phaseAnalysis([...a, event("e", 300, 400, { clock: "OtherClock" })]).overview.coveredMs, null);
  assert.equal(phaseAnalysis([event("e", 100, 200, { clock: undefined })]).overview.timed, 0);
});
test("38 · cost of unsuccessful runs is visible but excluded from saved durations", () => {
  const failed = event("b", 200, 300, { phase: "failed", text: undefined, phaseMs: { generation: 11 } });
  const { overview } = phaseAnalysis([event("a"), failed, event("c"), event("c", 0, 100, { text: "disputed" })]);
  assert.equal(overview.conflicts, 1);
  const generation = overview.phases.find((s) => s.key === "generation")!;
  assert.deepEqual(generation.saved, { count: 1, minMs: 50, maxMs: 50 });
  assert.deepEqual(generation.failed, { count: 1, minMs: 11, maxMs: 11 });
});
test("39 · a retest needs the same side, scope, config and input band, without known overlap", () => {
  const a = event("a"),
    b = event("b", 200, 300, { phase: "failed", text: undefined });
  const { samples } = phaseAnalysis([a, b]);
  assert.equal(nextGeneration(samples, samples[1])?.count, 1);
  for (const patch of [
    { scope: "other" },
    { source: "other" },
    { side: "B" as const },
    { config: undefined },
    { inputBand: "128" },
    { config: "other" },
  ]) {
    const { samples } = phaseAnalysis([a, { ...b, ...patch }]);
    assert.equal(nextGeneration(samples, samples[1]), null);
  }
  const concurrent = phaseAnalysis([a, event("c"), b]).samples;
  assert.equal(nextGeneration(concurrent, concurrent[2]), null);
});
test("40 · exported coverage is the preview without attempts, hosts, timestamps or answers", () => {
  const analysis = phaseAnalysis([event("SecretAttempt")]);
  assert.deepEqual(JSON.parse(analysis.raw), analysis.overview);
  assert.doesNotMatch(analysis.raw, /Secret|Private|line|1970|scope|operatorId/);
});
