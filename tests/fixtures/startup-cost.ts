import { publicTasks } from "../../features/benchmark/device-tasks";
import { probeFixtures } from "./startup-pairs";

export function costFixtures() {
  const base = probeFixtures(),
    other = probeFixtures(2, -1500);
  for (const r of [base.cold, base.warm, other.cold, other.warm]) {
    const prompt = publicTasks(r.recipe)[0].prompt;
    Object.assign(r.warmup, {
      thinkingRequested: false,
      inputChars: Array.from(prompt).length,
      inputBytes: Buffer.byteLength(prompt),
      timely: r.warmup.elapsedMs! <= r.recipe.deadlineMs,
    });
  }
  for (const r of [other.cold, other.warm]) {
    r.modelHash = "d".repeat(64);
    if (r.artifact?.status === "catalog-match") {
      r.artifact.digest = "c".repeat(64);
      r.artifact.quantization = "Q5_K_M";
    }
  }
  Object.assign(other.cold.warmup, {
    firstVisibleMs: 3000,
    firstDeltaMs: 2999,
    loadMs: 2800,
    elapsedMs: 3100,
    endedMs: 3100,
    serviceMs: 3070.807,
  });
  return { base, other };
}
