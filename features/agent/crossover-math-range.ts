import type { Match, Performance, Plan, Range, Task, Week } from "./crossover-types";

export const zero = (): Range => [0, 0];
export const amount = (n: number) => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
export const count = (n: number) => amount(n) && Number.isSafeInteger(n);
export function valid(r?: Range): r is Range {
  return !!r && r.length === 2 && amount(r[0]) && amount(r[1]) && r[0] <= r[1];
}
export function plus(a?: Range, b?: Range): Range | undefined {
  if (!a || !b) return;
  return [a[0] + b[0], a[1] + b[1]];
}
export function difference(a?: Range, b?: Range): Range | undefined {
  if (!a || !b) return;
  return [a[0] - b[1], a[1] - b[0]];
}
// The value can change sign. Use the same weekly count for each side of a pair.
export function weighted(n: Range, value?: Range): Range | undefined {
  if (n[1] === 0) return zero();
  if (!value) return;
  return [value[0] * (value[0] < 0 ? n[1] : n[0]), value[1] * (value[1] < 0 ? n[0] : n[1])];
}
export const switched = (p: Plan, id: string, selected: string) =>
  p === "all" || (p === "some" && id === selected);
export function usable(x?: Performance) {
  return x && x.source !== "missing" && (x.source !== "record" || x.count > 0);
}
function unit(x?: Performance) {
  if (!x || !usable(x) || !valid(x.wait) || !valid(x.review)) return;
  return plus(x.wait, x.review);
}
export const benefit = (m?: Match) => difference(unit(m?.a), unit(m?.b));

export function extra(w: Week, p: Plan) {
  const v = w.overhead[p];
  return v.source === "missing" || v.incomplete || !valid(v.extra) ? undefined : v.extra;
}
export function savings(w: Week, p: Plan, q: Plan, rows: Map<string, Match>): Range | undefined {
  if (p === q) return zero();
  let total = difference(extra(w, p), extra(w, q));
  for (const t of w.tasks) {
    const from = switched(p, t.id, w.selected),
      to = switched(q, t.id, w.selected);
    if (from === to) continue;
    const change = benefit(rows.get(t.id));
    total = plus(total, weighted(t.frequency, to ? change : difference(zero(), change)));
  }
  if (!total) return;
  const setup = (p === "keep" ? 0 : w.setup) - (q === "keep" ? 0 : w.setup);
  const result: Range = [total[0] * w.weeks + setup, total[1] * w.weeks + setup];
  return result.every((n) => amount(Math.abs(n))) ? result : undefined;
}
// Strictly positive gains only. Account for decimal quotients within machine precision of an integer.
export function breakEven(unit: number, overhead: number) {
  if (!amount(unit) || unit === 0 || !amount(overhead)) return;
  const ratio = overhead / unit;
  const n = Math.floor(ratio + Number.EPSILON * Math.max(1, ratio) * 2) + 1;
  return count(n) ? n : undefined;
}
export function orderTrials(saving: number, orders: { uses: number; extra?: number }[]) {
  return orders.map(({ uses, extra }) => {
    const net =
      extra !== undefined && amount(extra) && count(uses) && Number.isFinite(saving)
        ? saving * uses - extra
        : undefined;
    return net !== undefined && amount(Math.abs(net)) ? { uses, net } : { uses };
  });
}

type Pair = { weight: Range; value: Range };
// Average with interval weights. The minimum gives maximum weight to a prefix
// of the smallest values, and minimum weight to the rest. Reverse for maximum.
function extreme(pairs: Pair[], end: 0 | 1) {
  const sorted = [...pairs].sort((a, b) => (end ? -1 : 1) * (a.value[end] - b.value[end]));
  let sum = 0,
    total = 0,
    best: number | undefined;
  function visit() {
    if (total > 0) best = best === undefined ? sum / total : (end ? Math.max : Math.min)(best, sum / total);
  }
  for (const row of sorted) {
    sum += row.value[end] * row.weight[0];
    total += row.weight[0];
  }
  visit();
  for (const row of sorted) {
    const change = row.weight[1] - row.weight[0];
    sum += change * row.value[end];
    total += change;
    visit();
  }
  return best;
}
function average(pairs: Pair[]): Range | undefined {
  const lo = extreme(pairs, 0),
    hi = extreme(pairs, 1);
  if (lo !== undefined && hi !== undefined) return [lo, hi];
}
export type Mix = { observed?: Range; fixed?: Range; reversal: boolean; drivers: string[] };
export function mixture(tasks: Task[], matches: Map<string, Match>): Mix {
  const a: Pair[] = [],
    b: Pair[] = [],
    pairs: Pair[] = [];
  let observedBoth = true;
  const composition: { id: string; a: number; b: number }[] = [];
  for (const t of tasks) {
    const m = matches.get(t.id);
    const left = unit(m?.a),
      right = unit(m?.b),
      gain = difference(left, right);
    if (!m || !left || !right || !gain || t.coverage === "missing") return { reversal: false, drivers: [] };
    if (m.a.source === "estimate" || m.b.source === "estimate" || !m.a.count || !m.b.count) observedBoth = false;
    a.push({ weight: [m.a.count, m.a.count], value: left });
    b.push({ weight: [m.b.count, m.b.count], value: right });
    pairs.push({ weight: t.frequency, value: gain });
    composition.push({ id: t.id, a: m.a.count, b: m.b.count });
  }
  const observed = observedBoth ? difference(average(a), average(b)) : undefined,
    fixed = average(pairs);
  const reversal = !!(
    observed &&
    fixed &&
    ((observed[1] < 0 && fixed[0] > 0) || (observed[0] > 0 && fixed[1] < 0))
  );
  const nA = composition.reduce((sum, x) => sum + x.a, 0),
    nB = composition.reduce((sum, x) => sum + x.b, 0);
  const nLo = pairs.reduce((sum, x) => sum + x.weight[0], 0),
    nHi = pairs.reduce((sum, x) => sum + x.weight[1], 0);
  const drivers = reversal
    ? composition
        .filter(
          ({ a, b }, i) =>
            a * nB !== b * nA || a * nLo !== pairs[i].weight[0] * nA || a * nHi !== pairs[i].weight[1] * nA,
        )
        .map((row) => row.id)
    : [];
  return { observed, fixed, reversal, drivers };
}
