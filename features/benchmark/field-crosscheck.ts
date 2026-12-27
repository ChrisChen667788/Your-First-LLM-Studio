import { z } from "zod";
import {countJsonMembers} from "@/lib/agent/benchmark-personal-json";
import type {aggregateReceipt} from "./return-audit";
import {minimumOpportunities} from "./follow-up";
import {buildWilsonInterval} from "./wilson-interval";

type Totals = NonNullable<ReturnType<typeof aggregateReceipt>>;
const count = z.number().int().min(0).max(100);
const summary = z.strictObject({
  schema:z.literal("studio.opportunity-summary.v2"),
  unit:z.literal("distinct-respondent-first-switch"), scope:z.literal("voluntary-sample-only"),
  participants:count, opportunities:count.min(minimumOpportunities), pending:count,
  unknownOrigin:count, voluntary:count, strict:count, reminded:count, assisted:count, declined:count,
  noOpportunity:count, lost:count, incomplete:count, voluntaryRate:z.number(), strictRate:z.number(),
  voluntaryIntervalPercent:z.strictObject({method:z.literal("wilson-95"),low:z.number(),high:z.number()}),
  independentFirstComparisons:count, explained:count,
});

// Existing v2 anonymous aggregates can be checked without importing individual
// receipts from another reviewer. Compare primitives, never file order or IDs.
export async function crosscheckTotals(local: Totals, file: Pick<File,"size"|"text">) {
  if (!file.size || file.size > 8192) throw Error("size");
  const text = (await file.text()).replace(/^\uFEFF/,"");
  const other = summary.parse(JSON.parse(text));
  if (countJsonMembers(text,true) !== Object.keys(other).length + 3) throw Error("duplicate");
  for (const [, key, raw] of text.matchAll(/("(?:\\.|[^"\\])*")\s*:\s*(-?[0-9.eE+-]+)/gu)) {
    if (!["voluntaryRate","strictRate","low","high"].includes(JSON.parse(key)) &&
        !/^(?:0|[1-9]\d{0,2})$/.test(raw)) throw Error("fractional count");
  }
  const {participants, opportunities:n, voluntary:v, strict:s, pending, unknownOrigin, noOpportunity,
    lost, incomplete, voluntaryIntervalPercent:ci, independentFirstComparisons:independent} = other;
  const expected = buildWilsonInterval(v,n);
  if (participants !== n + pending + unknownOrigin + noOpportunity + lost + incomplete ||
      v + other.reminded + other.assisted + other.declined !== n || s > v ||
      independent > participants - incomplete || other.explained > independent ||
      other.voluntaryRate !== v / n || other.strictRate !== s / n ||
      ci.low !== expected.low || ci.high !== expected.high) throw Error("inconsistent");
  const groups = [
    ["base", ["participants","independentFirstComparisons","explained"]],
    ["unknown", ["pending","unknownOrigin","noOpportunity","lost","incomplete"]],
    ["eligible", ["opportunities", "voluntary","reminded","assisted","declined"]],
    ["strict", ["strict"]],
  ] as const;
  return groups.filter(([,keys]) => keys.some(k => other[k] !== local[k])).map(([group]) => group);
}
