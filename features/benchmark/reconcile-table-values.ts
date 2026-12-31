import type { EvidenceRow } from "./reconcile-types";

export type Clock = "iso" | "ms" | "ns" | "";
export type AmountUnit = "major" | "hundredth" | "";
export const checks = ["amount", "currency", "target"] as const;
type Check = (typeof checks)[number];

// Compare fixed decimal spellings without rounding, applying only the scale
// the operator explicitly chose. No assumptions about currency precision.
export function decimalAmount(raw: string, unit: AmountUnit): string | undefined {
  if (!unit || !/^-?\d{1,80}(?:\.\d{1,40})?$/.test(raw)) return;
  const [whole, fraction = ""] = raw.replace(/^-/, "").split(".");
  const shift = unit === "hundredth" ? 2 : 0;
  if (shift && fraction) return;
  const digits = whole.padStart(shift + 1, "0");
  const integer = digits.slice(0, digits.length - shift).replace(/^0+(?=\d)/, "");
  const decimal = (digits.slice(digits.length - shift) + fraction).replace(/0+$/, "");
  return (
    (raw.startsWith("-") && (integer !== "0" || decimal) ? "-" : "") + integer + (decimal ? "." + decimal : "")
  );
}

// A relative or unknown clock is useful in preview but cannot order snapshots.
// Keep the fractional part outside Date so that a 1 ns difference survives.
export function epochNs(raw: string, clock: Clock, unix: boolean): string | undefined {
  if (clock === "ms" || clock === "ns") {
    if (!unix || !/^\d{1,20}$/.test(raw)) return;
    const ns = BigInt(raw) * BigInt(clock === "ms" ? 1000000 : 1);
    if (ns > BigInt("9999999999999999999")) return;
    return String(ns);
  }
  if (clock !== "iso") return;
  const match =
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,9}))?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(
      raw,
    );
  if (!match) return;
  const [, date, h, m, s, frac = "", zone] = match;
  if (zone === "-00:00" || (/^[+-]14:/.test(zone) && !zone.endsWith(":00"))) return;
  const day = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return;
  const ms = Date.parse(`${date}T${h}:${m}:${s}${zone}`);
  if (!Number.isFinite(ms)) return;
  return String(BigInt(ms) * BigInt(1000000) + BigInt(frac.padEnd(9, "0")));
}

type Summary = {
  seen: number;
  committed?: number;
  active?: number;
  conflict: boolean;
  mismatch: Check[];
};
export function summarizeQuery(rows: EvidenceRow[], hosts: EvidenceRow[]): Summary {
  const groups = new Map<string, EvidenceRow[]>();
  const selected = rows.filter((r) => r.stage === "query");
  const expected = hosts.filter((r) => r.stage === "dispatch");
  const scope = [...selected, ...expected];
  const conflict = (field: "service" | "operationId") =>
    new Set(scope.map((r) => r[field]).filter(Boolean)).size > 1;
  const result: Summary = { seen: 0, conflict: conflict("operationId") || conflict("service"), mismatch: [] };
  let complete =
    selected.length > 0 &&
    selected.every(
      (r) =>
        !!r.operationId &&
        !!r.recordId &&
        !!r.coverage &&
        r.atNs !== undefined &&
        !r.partial &&
        !r.ambiguous &&
        r.active !== undefined,
    );
  for (const r of selected) {
    if (!r.recordId || !r.operationId) continue;
    const key = JSON.stringify([r.operationId, r.recordId]);
    const group = groups.get(key) ?? [];
    group.push(r);
    groups.set(key, group);
  }
  result.seen = groups.size;
  for (const field of checks) {
    const differs = (group: EvidenceRow[]) =>
      new Set(group.flatMap((r) => (r[field] === undefined ? [] : [r[field]]))).size > 1;
    // Compare each key's own snapshots. Distinct keys may legitimately
    // have different amounts when there is no mapped host amount.
    const fromHost = expected.some((r) => r[field] !== undefined);
    if (fromHost ? differs(scope) : [...groups.values()].some(differs)) result.mismatch.push(field);
    // An absent or hidden field cannot certify a match with a host value.
    if (
      expected.some((r) => r.columns?.[field] || r[field] !== undefined) &&
      scope.some((r) => r[field] === undefined)
    )
      complete = false;
  }
  let active = 0;
  for (const group of groups.values()) {
    const states = new Map<string, boolean>();
    let last: EvidenceRow | undefined;
    const mixed = group.some((r) => r.active === true) && group.some((r) => r.active === false);
    for (const row of group) {
      if (row.active === undefined) continue;
      if (row.atNs === undefined || !/^-?\d{1,22}$/.test(row.atNs)) {
        complete = false;
        if (mixed) result.conflict = true;
        continue;
      }
      if (states.has(row.atNs) && states.get(row.atNs) !== row.active) result.conflict = true;
      states.set(row.atNs, row.active);
      if (!last?.atNs || BigInt(last.atNs) < BigInt(row.atNs)) last = row;
    }
    if (last?.active) active++;
  }
  if (complete && result.seen && !result.conflict && !result.mismatch.length) {
    result.committed = result.seen;
    result.active = active;
  }
  return result;
}
