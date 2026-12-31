import { startupFixture } from "./startup-check";

export function probeFixtures(group = 1, delta = -1000) {
  const cold = startupFixture("success", group * 2 - 1);
  const warm = startupFixture("success", group * 2);
  const start = Date.parse(cold.startedAt) + (group - 1) * 120000;
  cold.startedAt = new Date(start).toISOString();
  warm.startedAt = new Date(start + 60000).toISOString();
  warm.repeat = { originRunId: cold.runId, restart: false };
  warm.residency!.before = { status: "resident", identity: "digest", others: 0 };
  warm.residencyBeforeWarmup = "resident";
  for (const [r, shift] of [
    [cold, 0],
    [warm, delta],
  ] as const) {
    Object.assign(r.warmup, {
      firstVisibleMs: 2000 + shift,
      firstDeltaMs: 1999 + shift,
      loadMs: 1800 + shift,
      elapsedMs: 2100 + shift,
      endedMs: 2100 + shift,
      serviceMs: 2070.807 + shift,
    });
  }
  return { cold, warm };
}
