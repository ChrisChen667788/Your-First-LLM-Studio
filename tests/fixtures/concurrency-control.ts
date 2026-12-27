import { createHash } from "node:crypto";
import { publicTasks } from "../../features/benchmark/device-tasks";
import type { DeviceRow } from "../../features/benchmark/device-breakdown";
import { forMigration } from "./receipt-migration";

export function controlFixture() {
  const report = forMigration();
  const r = report.recipe;
  r.rate = null;
  r.levels = [1, 2];
  r.windows = 1;
  report.recipeSha256 = createHash("sha256").update(JSON.stringify(r)).digest("hex");
  report.stages = [report.stages[0], report.stages[3]];
  const stages = report.stages.map((s) => {
    const rows = publicTasks(r)
      .slice(1)
      .map(({ prompt }, i): DeviceRow => {
        const start = Math.floor(i / s.level) * 450;
        const ok = s.outcomes![i] === "P";
        return {
          index: i,
          status: "success",
          correct: ok,
          timely: true,
          source: "observed",
          plannedMs: start,
          dispatchedMs: start + 1,
          endedMs: start + 300,
          firstDeltaMs: start + 90,
          firstVisibleMs: start + 100,
          inputBytes: Buffer.byteLength(prompt),
          inputChars: Array.from(prompt).length,
          promptTokens: s.level === 2 && i === 6 ? 61 : s.level === 2 && i === 7 ? null : i % 2 ? 600 : 60,
          cachedTokens: s.level === 2 && i === 0 ? null : s.level === 2 && i === 1 ? 4 : 0,
          ...(!ok ? { answer: "private-fixture" } : {}),
        };
      });
    return { mode: s.mode, level: s.level, window: s.window, rows };
  });
  return {
    report,
    logs: stages.map((s) => s.rows),
    details: {
      runId: report.runId,
      recipeSha256: report.recipeSha256,
      modelHash: report.modelHash,
      inputLanguage: "zh",
      workloadId: r.id,
      tasksSha256: r.tasksSha256,
      stages,
    },
  };
}
