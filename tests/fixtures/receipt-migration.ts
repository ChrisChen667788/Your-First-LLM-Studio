import { fixtureLoad } from "./device-insights";
import { rawV2 } from "../../features/benchmark/receipt-migration";

export function forMigration() {
  const r = fixtureLoad();
  r.schema = rawV2;
  r.residencyBeforeWarmup = "not-resident";
  r.residency = {
    before: { identity: "none", status: "not-resident", others: 0 },
    after: { identity: "digest", status: "resident", others: 0 },
  };
  for (const stage of r.stages) {
    stage.inFlightAtStop = null;
    stage.pressureWindow = {
      first: { atMs: 0, level: "normal" },
      peak: { atMs: 0, level: "normal" },
      last: { atMs: stage.durationMs, level: "normal" },
      readings: 2,
      missingIntervals: 0,
    };
  }
  return r;
}
export function invalidForV1() {
  const r = forMigration();
  r.stopped = "unsafe-escalation";
  r.stages = r.stages.slice(0, 4);
  r.pressure!.peak = "warning";
  return r;
}
