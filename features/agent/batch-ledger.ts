import type { BatchRules, Delivery, Manifest, BatchRow } from "./batch-types";
import type { Audit, Result } from "./batch-ledger-types";
import { balance, batchSum, sameQuantity, type Layer } from "./batch-ledger-money";
export type { Audit, Amount, Balance, Result } from "./batch-ledger-types";
export { batchSum };

function bucket<K, T>(input: T[], key: (r: T) => K) {
  const groups = new Map<K, T[]>();
  for (const row of input) {
    const k = key(row),
      group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}
const ids = (rows: BatchRow[]) => rows.map((r) => r.id);
const details = (rows: BatchRow[]) => rows.filter((r) => r.kind === "detail");
const distinct = (rows: BatchRow[]) => new Set(ids(rows)).size === rows.length && rows.every((r) => !!r.id);

function identity(row: BatchRow, rules: BatchRules) {
  const parts = [row.key];
  if (rules.key === "group" || rules.key === "both") parts.push(row.group);
  if (rules.key === "order" || rules.key === "both") parts.push(row.order);
  return parts.every((x) => x.trim()) ? JSON.stringify(parts) : undefined;
}
function compare(a: BatchRow, b: BatchRow): Result {
  if (a.key !== b.key || a.order !== b.order || a.group !== b.group) return "fail";
  return sameQuantity([a], [b]);
}
function equivalent(rows: BatchRow[]) {
  return rows.every((r, i) => !i || compare(r, rows[0]) === "pass");
}
function pick(keys: string[], index: Map<string, BatchRow>) {
  const rows = keys.map((k) => index.get(k)).filter((x): x is BatchRow => !!x);
  return rows.length === keys.length && distinct(rows) && rows.length ? rows : undefined;
}
function layers(rows: BatchRow[]) {
  const byGroup = bucket(
    rows.filter((r) => r.kind === "detail" || r.kind === "subtotal"),
    (r) => r.group,
  );
  const get = (group: string | null): Layer => {
    const members = group === null ? rows : (byGroup.get(group) ?? []);
    return {
      details: details(members),
      summaries: members.filter((r) => r.kind === (group === null ? "total" : "subtotal")),
    };
  };
  return { keys: byGroup.keys(), get };
}

export function audit(manifest: Manifest, delivery: Delivery, rules: BatchRules): Audit {
  const source = details(manifest.rows),
    answer = details(delivery.rows);
  const complete = manifest.complete && delivery.complete;
  const a = layers(manifest.rows),
    b = layers(delivery.rows);
  const groupNames = new Set([...a.keys, ...b.keys]);
  const calculate = (group: string | null) => balance(group, a.get(group), b.get(group), rules, complete);
  const groups = Array.from(groupNames, calculate);
  const total = calculate(null);
  const parts = [...groups, total];
  const subtotals = new Map(groups.map((v) => [v.group, v]));
  const out: Audit = {
    status: "unknown",
    covered: [],
    missing: [],
    pending: [],
    wrong: [],
    repeated: [],
    added: [],
    outside: [],
    ambiguous: [],
    collisions: [],
    invalid: [],
    matches: [],
    groups,
    total,
    sourceConflict: parts.some((x) => x.sourceConflict),
  };
  // Reject a damaged locator table before consuming any business rows.
  if (!distinct(manifest.rows) || !distinct(delivery.rows)) {
    out.pending = ids(source);
    out.ambiguous = ids(answer);
    return out;
  }
  const key = (row: BatchRow) => identity(row, rules);
  const src = bucket(source, key),
    replies = bucket(answer, key);
  const excluded = bucket(details(manifest.excluded), key);
  const accepted = new Set(rules.duplicates);
  const from = new Map(source.map((x) => [x.id, x]));
  const to = new Map(delivery.rows.map((x) => [x.id, x]));
  const usedSource = new Set<string>(),
    usedAnswer = new Set<string>();
  const blocked = new Set<string>();
  for (const [id, rows] of src) {
    // Equal quantities alone never justify consuming the same source slot twice.
    if (!id || (rows.length > 1 && (!equivalent(rows) || !rows.every((r) => accepted.has(r.id))))) {
      out.collisions.push(ids(rows));
      for (const r of rows) blocked.add(r.id);
    }
  }
  function bind(s: BatchRow[], d: BatchRow[], result: Result) {
    if (result === "unknown") {
      out.pending.push(...ids(s));
      out.ambiguous.push(...ids(d));
    } else {
      out.matches.push({ source: ids(s), answer: ids(d) });
      (result === "pass" ? out.covered : out.wrong).push(...ids(s));
    }
    for (const r of s) usedSource.add(r.id);
    for (const r of d) usedAnswer.add(r.id);
  }
  // Consume explicit relationships before matching ordinary rows. A split
  // must conserve the unrounded amount. Aggregation is a separate contract.
  delivery.allocations.forEach((link, index) => {
    const left = pick(link.source, from),
      right = pick(link.answer, to);
    if (
      rules.splits &&
      left &&
      right &&
      left.every((r) => !blocked.has(r.id) && !usedSource.has(r.id)) &&
      right.every((r) => !usedAnswer.has(r.id))
    ) {
      const first = left[0],
        claim = right[0];
      const split =
        left.length === 1 &&
        right.length > 1 &&
        right.every(
          (r) =>
            r.kind === "detail" && r.key === first.key && r.group === first.group && r.order === first.order,
        ) &&
        sameQuantity(left, right) === "pass";
      const merge =
        rules.mode === "summary" &&
        right.length === 1 &&
        claim.kind === "subtotal" &&
        !!claim.group.trim() &&
        left.every((r) => r.group === claim.group) &&
        left.length === subtotals.get(claim.group)?.source.length &&
        subtotals.get(claim.group)?.status === "pass";
      if (split || merge) {
        bind(left, right, "pass");
        return;
      }
    }
    out.invalid.push(index);
  });
  const onlySummaries = rules.mode === "summary";
  const loose = (replies.get(undefined) ?? []).length > 0;
  for (const id of new Set([...src.keys(), ...replies.keys()])) {
    const rows = src.get(id) ?? [];
    const originals = rows.filter((r) => !usedSource.has(r.id));
    const candidates = (replies.get(id) ?? []).filter((r) => !usedAnswer.has(r.id));
    if (
      !id ||
      rows.some((r) => blocked.has(r.id)) ||
      (originals.length && !equivalent(candidates)) ||
      (originals.length && excluded.has(id) && candidates.length)
    ) {
      out.pending.push(...ids(originals));
      out.ambiguous.push(...ids(candidates));
      continue;
    }
    const count = Math.min(originals.length, candidates.length);
    for (let i = 0; i < count; i++)
      bind([originals[i]], [candidates[i]], compare(originals[i], candidates[i]));
    if (!onlySummaries) {
      const unresolved = !delivery.complete || loose || out.invalid.length > 0;
      (unresolved ? out.pending : out.missing).push(...ids(originals.slice(count)));
    }
    const extras = candidates.slice(count);
    for (const r of extras) {
      if (rows.length) out.repeated.push(r.id);
      else if (excluded.has(id)) out.outside.push(r.id);
      else if (manifest.complete) out.added.push(r.id);
      else out.ambiguous.push(r.id);
    }
  }
  // A source contradiction takes precedence over any result about the answer.
  if (!complete || !source.length || out.sourceConflict || out.invalid.length || out.collisions.length)
    return out;
  if (
    out.missing.length ||
    out.wrong.length ||
    out.repeated.length ||
    out.added.length ||
    out.outside.length ||
    parts.some((x) => x.status === "fail")
  )
    out.status = "fail";
  else if (!out.pending.length && !out.ambiguous.length && parts.every((x) => x.status === "pass"))
    out.status = "pass";
  return out;
}
