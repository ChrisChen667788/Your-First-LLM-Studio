import { validCost } from "./batch-review";

export const timeKeys = ["required", "reread", "repair"] as const;
export type TimeKey = (typeof timeKeys)[number];
export type Effort = Record<TimeKey, string>;
export const noEffort = (): Effort => ({ required: "", reread: "", repair: "" });

// Only include observed zeroes. The original review, reread and repair are
// disjoint intervals. The same receipt is checked once across both answers.
const millis = (s: string) => {
  const n = validCost(s);
  return n === undefined ? undefined : Math.round(n * 1000);
};
export function effortTime(input: Effort) {
  const required = millis(input.required);
  const reread = millis(input.reread);
  const repair = millis(input.repair);
  const added = reread === undefined || repair === undefined ? undefined : reread + repair;
  const total = required === undefined || added === undefined ? undefined : required + added;
  return { required, reread, repair, added, total };
}
export function compareTime(a: Effort, b: Effort, shared: string) {
  const first = effortTime(a);
  const second = effortTime(b);
  const common = millis(shared);
  const full = first.total !== undefined && second.total !== undefined && common !== undefined;
  return {
    first,
    second,
    common,
    total: full ? first.total! + second.total! + common! : undefined,
    difference: full ? first.total! - second.total! : undefined,
  };
}
