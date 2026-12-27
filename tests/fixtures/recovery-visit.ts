import { randomUUID } from "node:crypto";
import { fixtureLoad } from "./device-insights";
import { makeFollowUp, type FollowUpResult } from "@/features/benchmark/follow-up";
export function stopFixture() {
  const a = fixtureLoad(2),
    b = fixtureLoad(3);
  a.stopped = "memory-pressure";
  a.stages = a.stages.slice(0, 1);
  a.pressure!.peak = "critical";
  b.repeat = { originRunId: a.runId, restart: true };
  return { a, b };
}
export const returnVisit = (result: FollowUpResult = "self") =>
  makeFollowUp(
    {
      schema: "studio.first-use.v1",
      participant: randomUUID(),
      kind: "participant",
      attempt: "first",
      seconds: [0, 3, 8, 40],
      blockedAt: null,
      problem: "无",
      helped: false,
      outcome: "能说明缺口",
    },
    result,
  );
