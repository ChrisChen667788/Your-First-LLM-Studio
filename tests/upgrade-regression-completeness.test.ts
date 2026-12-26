import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("regression collection refuses incomplete inputs and outputs even when the saved text fits", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "studio-regression-limit-"));
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { collectHistoricalFailure } = await import("@/features/benchmark/upgrade-regression-intake");
  for (const [i, reason] of [
    "length",
    "MAX_TOKENS",
    "max_output_tokens",
    "input",
    "skip",
    "old",
    "stop",
  ].entries()) {
    const { log } = upgradeReportFixture(1, true);
    log.id = "clipped-" + i;
    const group = log.results[0];
    const sample = group.samples[0];
    if (reason === "skip") sample.skipped = true;
    else if (reason === "input") sample.runtimeEvidence!.inputTruncated = true;
    else if (reason === "old") {
      sample.outputTruncated = undefined;
      sample.outputText = "a".repeat(12000);
    } else sample.finishReason = reason;
    appendBenchmarkLog(log);
    const collect = () =>
      collectHistoricalFailure({
        logId: log.id,
        itemId: sample.itemId,
        targetId: group.targetId,
        run: sample.run,
        reason: "测试",
      });
    if (reason === "stop") assert.ok(collect().active);
    else assert.throws(collect, /完整原答/, reason);
  }
});
