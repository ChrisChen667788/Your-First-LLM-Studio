import type { BatchRow, BatchRules } from "./batch-types";
import type { Amount, Balance, Result } from "./batch-ledger-types";

// Fixed point, half away from zero. No floating point conversion or evaluation
// of spreadsheet expressions. The scale cap bounds work on untrusted input.
const scale = 24;
const zero = BigInt(0);
export function decimal(text: string) {
  const m = /^([+-]?)([0-9]{1,48})(?:\.([0-9]{1,24}))?$/.exec(text.trim());
  if (!m) return;
  const value = BigInt(m[2] + (m[3] || "").padEnd(scale, "0"));
  return m[1] === "-" ? -value : value;
}
export function format(raw: bigint) {
  const digits = (raw < zero ? -raw : raw).toString().padStart(scale + 1, "0");
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return (raw < zero ? "-" : "") + digits.slice(0, -scale) + (fraction ? "." + fraction : "");
}
function measure(rows: BatchRow[]) {
  const unit = rows[0]?.unit;
  if (!unit?.trim()) return;
  const values: bigint[] = [];
  for (const row of rows) {
    const value = decimal(row.value);
    if (row.unit !== unit || value === undefined) return;
    values.push(value);
  }
  return { unit, values, sum: values.reduce((a, b) => a + b, zero) };
}
export function sameQuantity(source: BatchRow[], answer: BatchRow[]): Result {
  const a = measure(source),
    b = measure(answer);
  if (!a || !b) return "unknown";
  return a.sum === b.sum && a.unit === b.unit ? "pass" : "fail";
}
export function batchSum(rows: BatchRow[], rules: BatchRules): Amount | undefined {
  const p = rules.precision;
  if (!Number.isInteger(p) || p < 0 || p > 12) return;
  const m = measure(rows);
  if (!m) return;
  const step = BigInt(10) ** BigInt(scale - p);
  const half = step / BigInt(2);
  const round = (x: bigint) => ((x < zero ? x - half : x + half) / step) * step;
  const line = format(m.values.reduce((a, b) => a + round(b), zero));
  const total = format(round(m.sum));
  const value =
    rules.rounding === "line" ? line : rules.rounding === "total" || line === total ? total : undefined;
  return { line, total, value, unit: m.unit };
}

function checkClaims(rows: BatchRow[], amount?: Amount): Result {
  if (!rows.length) return "pass";
  if (!amount) return "unknown";
  let status: Result = amount.value === undefined ? "unknown" : "pass";
  for (const claim of rows) {
    const value = decimal(claim.value);
    if (value === undefined || !claim.unit.trim()) {
      status = "unknown";
      continue;
    }
    const options = amount.value === undefined ? [amount.line, amount.total] : [amount.value];
    if (claim.unit !== amount.unit || !options.includes(format(value))) return "fail";
  }
  return status;
}

export type Layer = { details: BatchRow[]; summaries: BatchRow[] };
export function balance(
  group: string | null,
  source: Layer,
  reply: Layer,
  rules: BatchRules,
  complete: boolean,
): Balance {
  const expected = batchSum(source.details, rules);
  const actual = batchSum(reply.details, rules);
  // Optional sample details under a summary contract do not represent all members.
  const summaryOnly = rules.mode === "summary" && reply.details.length < source.details.length;
  const original = checkClaims(source.summaries, expected);
  const stated = checkClaims(reply.summaries, expected);
  const self = summaryOnly ? "pass" : checkClaims(reply.summaries, actual);
  const claimConflict = stated === "fail" || self === "fail";
  const needSummary = group !== null && rules.mode !== "details";
  let status: Result;
  if (!complete || original !== "pass" || !expected) status = "unknown";
  else if (claimConflict || (needSummary && !reply.summaries.length)) status = "fail";
  else if (!summaryOnly && !reply.details.length) status = "fail";
  else if (
    expected.value === undefined ||
    (!summaryOnly && actual?.value === undefined) ||
    stated === "unknown" ||
    self === "unknown" ||
    (needSummary && !group?.trim())
  )
    status = "unknown";
  else if (!summaryOnly && (expected.unit !== actual?.unit || expected.value !== actual.value))
    status = "fail";
  else status = "pass";
  return {
    group,
    source: source.details.map((r) => r.id),
    answer: reply.details.map((r) => r.id),
    original: source.summaries.map((r) => r.id),
    claims: reply.summaries.map((r) => r.id),
    expected,
    actual,
    sourceConflict: original === "fail",
    claimConflict,
    status,
  };
}
