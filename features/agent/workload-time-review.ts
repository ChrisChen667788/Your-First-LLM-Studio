import type { Range } from "./crossover-types";
import type { Category, Job } from "./workload-types";
import { jobCost } from "./workload-accounts";
import { continuityOf, recoveryKind, timeCost } from "./workload-time";

function observation(j: Job) {
  const t = j.timing;
  if (!t) return;
  const { gap, response, recoveryWait } = timeCost(t);
  if (gap === undefined) return;
  const eligible =
    continuityOf(t).state === "same" &&
    recoveryKind(t) === "continue" &&
    t.pace &&
    t.stage &&
    t.setup &&
    t.device &&
    t.input &&
    t.output &&
    j.attempt === "tried" &&
    (!j.before?.stage || j.before.stage === t.stage) &&
    (!t.cause || t.cause === "pause") &&
    !j.outage &&
    response !== undefined &&
    recoveryWait !== undefined;
  const key = eligible
    ? JSON.stringify([j.task, t.stage, t.setup, t.device, t.input, t.output, t.visible])
    : undefined;
  return { id: j.id, key, pace: t.pace, gap, response, recoveryWait, cause: t.cause };
}
function limits(values: number[]): Range | undefined {
  return values.length ? [Math.min(...values), Math.max(...values)] : undefined;
}
// One delayed event has one weight, even with multiple immediate controls.
// A range of matched controls produces a range rather than a fabricated mean.
export function gapReview(jobs: Job[], category: Category) {
  const rows = jobs.filter((j) => !j.extra && !j.trial && j.task === category.id);
  const observations = rows.flatMap((j) => observation(j) ?? []);
  const links = observations.flatMap((j) => {
    if (j.pace !== "gap" || !j.key || j.recoveryWait === undefined) return [];
    const controls = observations.filter((k) => k.key === j.key && k.pace === "continuous" && k.gap < j.gap);
    const base = limits(controls.flatMap((k) => k.recoveryWait ?? []));
    if (!base) return [];
    const difference: Range = [j.recoveryWait - base[1], j.recoveryWait - base[0]];
    return [{ id: j.id, controls: controls.map((k) => k.id), difference }];
  });
  // The original cost already includes every confirmed blocking interval.
  // Remove only the matched excess in this counterfactual; never add it.
  const extra = links.length
    ? links.reduce<Range>((s, r) => [s[0] + r.difference[0], s[1] + r.difference[1]], [0, 0])
    : undefined;
  const net = rows.map((j) => jobCost(j).net);
  const actual =
    net.length > 0 && net.length === category.frequency[1] && net.every((v) => v !== undefined)
      ? net.reduce<number>((sum, n) => sum + n!, 0)
      : undefined;
  const projected: Range | undefined =
    actual !== undefined && extra ? [actual + extra[0], actual + extra[1]] : undefined;
  const flip =
    actual !== undefined &&
    projected !== undefined &&
    ((actual <= 0 && projected[0] > 0) || (actual > 0 && projected[1] <= 0));
  const natural = observations.filter((o) => !o.cause || o.cause === "pause");
  return {
    observations,
    links,
    extra,
    actual,
    projected,
    flip,
    range: limits(natural.map((o) => o.gap)),
    count: natural.length,
  };
}
