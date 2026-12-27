import { retestFixture, sealRetest } from "./retest-history";
import { buildTrail, followOrigins } from "@/features/benchmark/switch-trail-server";
export function series(count = 6, blind = false) {
  const { prior, next } = retestFixture(count, blind);
  const last = retestFixture(count, blind).prior;
  last.session.plan.input.reuseOf = { id: next.session.id, runId: next.log.runId! };
  sealRetest(last.session);
  const runs = [last, next, prior];
  const read = (depth = 4) =>
    followOrigins(last.session.id, depth, (id) => runs.find((r) => r.session.id === id)?.session);
  const build = (depth = 4) => buildTrail(read(depth), (id) => runs.find((row) => row.log.runId === id)?.log)!;
  return { prior, next, last, runs, build, read };
}
