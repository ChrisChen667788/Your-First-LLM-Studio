import { steps, type FirstUseReceipt } from "./first-use";

export type TimedTrial = FirstUseReceipt & { started: number };
export const timerLimit = 7 * 86400;

export function timingProblem(row: TimedTrial) {
  if (row.seconds[0] !== 0) return 0;
  return row.seconds.findIndex((seconds, i) => !Number.isSafeInteger(seconds) ||
    seconds > timerLimit || seconds < 0 || (i > 0 && seconds < row.seconds[i - 1]));
}

// Editing the last cumulative time moves the timer's origin. Correcting any
// earlier milestone leaves the measured total and subsequent samples intact.
export function correctTime(row: TimedTrial, index: number, seconds: number) {
  if (!Number.isInteger(index) || index < 1 || index >= row.seconds.length ||
      !Number.isSafeInteger(seconds) || seconds < 0 || seconds > timerLimit) return null;
  const times = [...row.seconds];
  times[index] = seconds;
  const started = row.started + (row.seconds.at(-1)! - times.at(-1)!) * 1000;
  if (!Number.isSafeInteger(started) || started < 0) return null;
  return { ...row, seconds: times, started };
}

export function markStep(row: TimedTrial, now: number) {
  const seconds = Math.round((now - row.started) / 1000);
  if (row.seconds.length >= steps.length || timingProblem(row) >= 0 ||
    !Number.isSafeInteger(seconds) || seconds > timerLimit || seconds < row.seconds.at(-1)!) return null;
  return { ...row, seconds: [...row.seconds, seconds] };
}

export function undoStep(row: TimedTrial): TimedTrial {
  if (row.seconds.length <= 1) return row;
  const seconds = row.seconds.slice(0, -1);
  const clearBlock = row.blockedAt !== null && row.blockedAt > seconds.length;
  return {
    ...row, seconds,
    ...(clearBlock && { blockedAt: null, problem: "无" }),
    outcome: seconds.length < 4 || row.outcome === "能指出一条原答" ? "还没判断" : row.outcome,
  };
}

export function resumeClock(row: TimedTrial, now: number) {
  return { ...row, started: now - row.seconds.at(-1)! * 1000 };
}
