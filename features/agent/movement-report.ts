import { decimal, format } from "./batch-ledger-money";
import { details, distinct } from "./batch-record";
import { audit } from "./batch-ledger";
import type { Manifest, BatchRow, BatchRules } from "./batch-types";
import type {
  ChangeLine,
  ChangeSet,
  EventStep,
  MovementLedger,
  MovementReport,
  Position,
} from "./movement-types";
import { replay } from "./movement-ledger";

const zero = BigInt(0);
const kilo = BigInt(1000);
const keys = (x: BatchRow, r: BatchRules) => [
  x.key,
  ...(["group", "both"].includes(r.key) ? [x.group] : []),
  ...(["order", "both"].includes(r.key) ? [x.order] : []),
];
const signature = (x: BatchRow, r: BatchRules) => JSON.stringify(keys(x, r));
function index(rows: BatchRow[], rules: BatchRules) {
  const map = new Map<string, BatchRow[]>();
  for (const row of rows) {
    const key = signature(row, rules);
    const bucket = map.get(key) ?? [];
    bucket.push(row);
    map.set(key, bucket);
  }
  return map;
}
export function convert(row: BatchRow, unit: string) {
  const n = decimal(row.value);
  if (n === undefined || !unit) return;
  if (row.unit === unit) return n;
  if (row.unit === "kg" && unit === "g") return n * kilo;
  if (row.unit === "g" && unit === "kg" && n % kilo === zero) return n / kilo;
}
function position(m: Manifest, rules: BatchRules): Position {
  const rows = details(m);
  const units = distinct(rows.map((row) => row.unit));
  const invalid = rows.filter((row) => !row.key || !row.unit || decimal(row.value) === undefined);
  const unresolved = invalid.map((row) => row.key);
  const checked = audit(m, { rows: m.rows, complete: m.complete, allocations: [] }, rules);
  if (checked.sourceConflict) unresolved.push(...rows.map((row) => row.key));
  const safe = m.complete && !unresolved.length && units.length === 1;
  return {
    rows,
    unresolved: distinct(unresolved),
    unit: units.length === 1 ? units[0] : undefined,
    received: safe ? format(rows.reduce((n, r) => n + decimal(r.value)!, zero)) : undefined,
  };
}
function normalize(m: Manifest, unit?: string): Manifest {
  if (!unit) return m;
  return {
    ...m,
    rows: m.rows.map((row) => {
      const n = convert(row, unit);
      return n === undefined ? row : { ...row, value: format(n), unit };
    }),
  };
}
function snapshotLedger(base: Manifest, m: Manifest, rules: BatchRules, kg: boolean): MovementLedger {
  const opening = position(base, rules);
  const closing = position(normalize(m, kg ? opening.unit : undefined), rules);
  const a = opening.received !== undefined ? decimal(opening.received) : undefined;
  const b = closing.received !== undefined ? decimal(closing.received) : undefined;
  const net = a !== undefined && b !== undefined && opening.unit === closing.unit ? format(b - a) : undefined;
  return { opening, closing, steps: [], net };
}
function relation(a: BatchRow, b: BatchRow, kg: boolean): ChangeLine["kind"] {
  const n = decimal(a.value),
    v = kg ? convert(b, a.unit) : a.unit === b.unit ? decimal(b.value) : undefined;
  if (n === undefined || v === undefined || !a.unit) return "pending";
  if (n !== v || a.group !== b.group || a.order !== b.order) return "changed";
  if (a.unit !== b.unit) return "converted";
  return a.value === b.value ? "same" : "display";
}
function touches(step: EventStep, x: BatchRow) {
  const e = step.event;
  if (e.newKey === x.key || e.otherKey === x.key) return true;
  return (
    e.key === x.key &&
    (!e.group || e.group === x.group || e.newGroup === x.group) &&
    (!e.order || e.order === x.order || e.newOrder === x.order)
  );
}
const actionable = (s: EventStep) => s.status !== "ignored";
export function changeLines(
  before: BatchRow[],
  after: BatchRow[],
  rules: BatchRules,
  ledger: MovementLedger,
  complete: boolean,
  kg: boolean,
) {
  const old = index(before, rules),
    next = index(after, rules);
  const lines: ChangeLine[] = [];
  const uncertain = new Set(ledger.closing.unresolved);
  const related = (row: BatchRow) => ledger.steps.filter((step) => touches(step, row));
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    const originals = old.get(key) ?? [],
      answers = [...(next.get(key) ?? [])];
    const ambiguous =
      originals.length > 1 &&
      (!originals.every((r) => rules.duplicates.includes(r.id)) ||
        originals.some((r) => relation(r, originals[0], false) === "changed"));
    // Match at most once. Only specifically accepted identical repeats may share a business key.
    for (let i = 0; i < Math.max(originals.length, next.get(key)?.length ?? 0); i++) {
      const a = originals[i],
        at = a ? answers.findIndex((x) => ["same", "display", "converted"].includes(relation(a, x, kg))) : -1;
      const b = answers.splice(at >= 0 ? at : 0, 1)[0];
      const row = b ?? a;
      const steps = related(row);
      const repeated = (next.get(key)?.length ?? 0) > Math.max(originals.length, 1);
      let kind: ChangeLine["kind"] = !a ? "added" : !b ? "removed" : relation(a, b, kg);
      if (
        ambiguous ||
        repeated ||
        uncertain.has(row.key) ||
        keys(row, rules).some((x) => !x.trim()) ||
        (kind === "removed" && !complete) ||
        steps.some((x) => x.status === "pending")
      )
        kind = "pending";
      else if (
        ["same", "display"].includes(kind) &&
        steps.some((s) => s.status === "applied" && s.event.op !== "confirm")
      )
        kind = "restored";
      lines.push({
        id: "l" + (lines.length + 1),
        key: row.key,
        group: row.group,
        before: a,
        after: b,
        kind,
        events: distinct(steps.map((x) => x.event.id)),
        refs: distinct([...(a ? [a.id] : []), ...(a?.refs ?? [])]),
      });
    }
  }
  // Include an in-transit-only order or unresolved reference with no closing line.
  for (const step of ledger.steps.filter(actionable)) {
    const e = step.event;
    if (lines.some((l) => l.events.includes(e.id))) continue;
    lines.push({
      id: "l" + (lines.length + 1),
      key: e.key,
      group: e.group ?? "",
      kind: step.status === "pending" || uncertain.has(e.key) ? "pending" : "activity",
      events: distinct(ledger.steps.filter((y) => y.event.key === e.key).map((y) => y.event.id)),
      refs: [],
    });
  }
  return lines;
}
export function changed(kind: ChangeLine["kind"]) {
  return !["same", "display", "converted"].includes(kind);
}
export function movementReport(
  base: Manifest,
  rules: BatchRules,
  set: ChangeSet,
  kg = false,
): MovementReport {
  const fromNotices = set.kind === "changes";
  const m = set.snapshot ?? { rows: [], complete: false, excluded: [] };
  const complete = base.complete && set.complete && (fromNotices || (set.kind === "full" && m.complete));
  const ledger = fromNotices
    ? replay(base, set.events, set.period)
    : snapshotLedger(base, { ...m, complete }, rules, kg);
  const before = ledger.opening.rows;
  const after = fromNotices ? ledger.closing.rows : details(m);
  const lines = changeLines(before, after, rules, ledger, complete, kg);
  const valid =
    complete &&
    !ledger.closing.unresolved.length &&
    !lines.some((l) => l.kind === "pending") &&
    !set.orderAmbiguous &&
    ledger.closing.received !== undefined &&
    ledger.net !== undefined;
  const closing = ledger.closing.rows;
  // A locator from the previous version cannot stand for a changed fact.
  const affected = new Set(lines.filter((l) => changed(l.kind)).map((l) => l.after?.id));
  const rows = closing.map((r, i) => ({
    ...r,
    id: affected.has(r.id) || !fromNotices ? "v" + (i + 1) : r.id,
    refs: [],
  }));
  const final = { rows, complete: valid, excluded: [] };
  const newIds = new Map(closing.map((r, i) => [r.id, rows[i].id]));
  const duplicates = rules.duplicates.flatMap((id) => {
    const item = lines.find((x) => x.before?.id === id);
    const next = item?.after && newIds.get(item.after.id);
    return next && item && !changed(item.kind) ? [next] : [];
  });
  const mapped = lines.map((l) =>
    l.after ? { ...l, after: { ...l.after, id: newIds.get(l.after.id) ?? l.after.id } } : l,
  );
  return { base, final, rules: { ...rules, duplicates }, set, ledger, lines: mapped };
}
export const affectedGroups = (lines: ChangeLine[]) =>
  distinct(
    lines.filter((x) => changed(x.kind)).flatMap((l) => [l.group, ...(l.before ? [l.before.group] : [])]),
  );
export function scopeTotals(rows: BatchRow[], group: string, unit: string) {
  const members = rows.filter((x) => x.group === group);
  let sum = zero;
  for (const x of members) {
    const n = decimal(x.value);
    if (n === undefined || !unit || unit !== x.unit) return;
    sum += n;
  }
  return format(sum);
}
export function locator(report: MovementReport, line: ChangeLine) {
  if (line.kind === "pending" || !report.final.complete) return;
  if (line.after) {
    return report.final.rows.find((x) => x.id === line.after?.id)?.id;
  }
  if (line.kind === "removed" && report.set.kind === "full") return "V2";
  return report.ledger.steps
    .filter((step) => line.events.includes(step.event.id) && step.status === "applied")
    .at(-1)?.event.id;
}
export function citationState(report: MovementReport, line: ChangeLine, proof?: string) {
  if (line.kind === "pending" || !report.set.complete || !report.base.complete) return "pending";
  if (!changed(line.kind)) return "retain";
  if (!proof?.trim()) return line.before ? "stale" : "need";
  const target = locator(report, line);
  return target && target === proof.trim() ? "confirmed" : "mismatch";
}
