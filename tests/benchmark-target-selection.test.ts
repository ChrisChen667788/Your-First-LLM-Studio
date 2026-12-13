import assert from "node:assert/strict";
import test from "node:test";
import { resolveBenchmarkRunTargetSelection } from "@/features/benchmark/run-targets";

test("an unknown candidate invalidates the comparison even when its baseline exists", () => {
  const result = resolveBenchmarkRunTargetSelection({ targetIds: ["local-qwen3-0.6b", "missing-4b"] });
  assert.deepEqual(result, { error: "Unknown benchmark targets: missing-4b." });
});

test("an explicit empty selection does not expand to all providers", () => {
  assert.deepEqual(resolveBenchmarkRunTargetSelection({ targetIds: [] }), { error: "No benchmark targets selected." });
  const legacyDefault = resolveBenchmarkRunTargetSelection({});
  assert.ok("selectedTargets" in legacyDefault && legacyDefault.selectedTargets.length > 0);
});

test("a repeated target is run once", () => {
  const result = resolveBenchmarkRunTargetSelection({ targetIds: ["local-qwen3-0.6b", "local-qwen3-0.6b"] });
  assert.ok("targetIds" in result);
  assert.deepEqual(result.targetIds, ["local-qwen3-0.6b"]);
});
