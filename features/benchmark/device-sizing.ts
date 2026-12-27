export type LoadOptions = {
  requests: number;
  windows: number;
  rate: number;
  queue: number;
  control: boolean;
  timingOnly: boolean;
  ceiling: boolean;
};

export const standardLoad: LoadOptions = {
  requests: 8,
  windows: 3,
  rate: 2,
  queue: 1,
  control: false,
  timingOnly: false,
  ceiling: false,
};

// Model one warmup and repeated windows. This is a scenario in which every
// response takes its full deadline. Queue drain, timeouts and stops can differ.
export function sizeLoad(
  load: LoadOptions,
  single: boolean,
  scheduled: boolean,
  deadline: number,
  maxMissPct: number,
  minGoodput: number,
) {
  const { requests, windows, rate } = load;
  const levels = single ? [1] : load.ceiling ? [1, 2] : [1, 2, 4];
  const fixed = requests * windows * levels.length;
  const timed = scheduled ? requests * windows : 0;
  const schedule = timed / rate;
  const fixedSlots = 1 + levels.reduce((s, level) => s + Math.ceil(requests / level) * windows, 0);
  const plannedSeconds = Math.ceil(
    (fixedSlots * deadline) / 1000 +
      (scheduled ? Math.max(schedule + (windows * deadline) / 1000, (timed * deadline) / 1000) : 0),
  );
  const extended = requests !== 8 || windows !== 3;
  const budgetSeconds = deadline > 5000 || scheduled || extended ? Math.min(1800, Math.max(180, plannedSeconds)) : 180;
  return {
    levels,
    fixed,
    timed,
    count: fixed + timed,
    plannedSeconds,
    budgetSeconds,
    schedule,
    // Allowing 1% misses on 8 tasks still requires all eight.
    required: requests - Math.floor((requests * maxMissPct) / 100),
    maxWindowMs: Math.floor((60000 * requests) / minGoodput),
    scheduleCannotFit: schedule >= budgetSeconds,
    percentile: requests >= 100 ? 99 : requests >= 20 ? 95 : 50,
    extras:
      (load.control ? " --workload control" : "") +
      (scheduled ? " --rate " + rate + " --queue " + load.queue : "") +
      (load.timingOnly ? " --details timing.json" : ""),
  };
}
