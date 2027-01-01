import type { BatchRow, BatchRules, Manifest } from "./batch-types";
import type { Audit, Result } from "./batch-ledger-types";

export type ReferenceCheck = {
  id: string;
  expected: string[];
  supported: string[];
  missing: string[];
  misplaced: string[];
  summaries: string[];
  unresolved: boolean;
  cycle: boolean;
  status: Result;
};
export function splitLocators(raw: string) {
  if (raw.length > 32768) return;
  const items = raw.split(/[\s,，;；、]+/u).filter(Boolean);
  if (items.length > 4096 || items.some((x) => x.length > 128)) return;
  return items;
}
const reviewable = (x: BatchRow) => x.kind === "total" || x.kind === "subtotal" || x.kind === "detail";

function key(row: BatchRow, rule: BatchRules["key"]) {
  return JSON.stringify([
    row.key,
    ["group", "both"].includes(rule) ? row.group : null,
    ["order", "both"].includes(rule) ? row.order : null,
  ]);
}

// IDs live in separate namespaces. Only # (manual legacy @) can enter the answer namespace,
// and an original source can never bootstrap its own authority from a reply.
export function checkReferences(
  manifest: Manifest,
  rows: BatchRow[],
  rules: BatchRules,
  edits: Record<string, string>,
  audit?: Audit,
) {
  const source = manifest.rows.filter(reviewable),
    answers = rows.filter(reviewable);
  const details = source.filter((r) => r.kind === "detail");
  const originals = new Map(source.map((x) => [x.id, x]));
  const claims = new Map(answers.map((x) => [x.id, x]));
  const byReference = new Map(
    answers.map((r) => [r.id, Object.hasOwn(edits, r.id) ? splitLocators(edits[r.id]) : r.refs]),
  );
  const refs = (row: BatchRow) => byReference.get(row.id);
  const byKey = new Map<string, string[]>();
  for (const original of details) {
    const k = key(original, rules.key);
    const list = byKey.get(k) ?? [];
    list.push(original.id);
    byKey.set(k, list);
  }
  const assigned = new Map<string, string[]>();
  for (const link of audit?.matches ?? []) for (const id of link.answer) assigned.set(id, link.source);
  const expectedFor = (row: BatchRow) => {
    if (row.kind === "total") return details.map((x) => x.id);
    if (row.kind === "subtotal") return details.filter((x) => x.group === row.group).map((x) => x.id);
    if (assigned.has(row.id)) return assigned.get(row.id)!;
    const k = key(row, rules.key);
    const aligned = byKey.get(k) ?? [];
    return aligned.length === 1 ? aligned : [];
  };
  const references: ReferenceCheck[] = [];
  const covered = new Set<string>();
  const summaries = answers.some((x) => x.kind !== "detail");
  const unique = originals.size === source.length && claims.size === answers.length;
  for (const row of answers) {
    const pointers = refs(row);
    // A single group reference may cover the detail rows. Never invent missing
    // per-row citations for an answer using the group convention.
    if (!pointers?.length && summaries && row.kind === "detail" && pointers) continue;
    const expected = expectedFor(row);
    const members = new Set(expected);
    const supported = new Set<string>(),
      misplaced = new Set<string>(),
      totals = new Set<string>();
    let unresolved = !pointers || !unique,
      cycle = false,
      steps = 0;
    const visiting = new Set<string>(),
      done = new Set<string>();
    function walk(token: string, depth: number, original: boolean) {
      if (++steps > 4096 || depth > 64 || token.length > 128) {
        unresolved = true;
        return;
      }
      const indirect = token.startsWith("@") || token.startsWith("#");
      if (indirect) token = "#" + token.slice(1);
      if (indirect && original) {
        unresolved = true;
        return;
      }
      if (visiting.has(token)) {
        cycle = true;
        return;
      }
      if (done.has(token)) return;
      const target = indirect ? claims.get(token.slice(1)) : originals.get(token);
      // A bare page, a link or an excluded row cannot establish membership.
      if (!target) {
        unresolved = true;
        return;
      }
      if (!indirect && target.kind === "detail") {
        if (!expected.length) unresolved = true;
        else if (
          !members.has(target.id) ||
          (row.kind === "detail" && row.group && row.group !== target.group)
        )
          misplaced.add(target.id);
        else supported.add(target.id);
      } else {
        if (!indirect) totals.add(target.id);
        if (row.kind !== "total" && target.kind !== "total" && row.group !== target.group)
          misplaced.add(token);
        visiting.add(token);
        const edges = indirect ? refs(target) : target.refs;
        if (!edges?.length) unresolved = true;
        else
          for (const ptr of edges) {
            walk(ptr, depth + 1, !indirect);
            if (steps > 4096) break;
          }
        visiting.delete(token);
      }
      done.add(token);
    }
    visiting.add("#" + row.id);
    if (pointers)
      for (const r of pointers) {
        walk(r, 1, false);
        if (steps > 4096) break;
      }
    const missing = expected.filter((id) => !supported.has(id));
    const status: Result =
      cycle || misplaced.size
        ? "fail"
        : unresolved || !expected.length || !manifest.complete
          ? "unknown"
          : missing.length
            ? "fail"
            : "pass";
    if (status === "pass") for (const id of supported) covered.add(id);
    references.push({
      id: row.id,
      expected,
      supported: [...supported],
      missing,
      misplaced: [...misplaced],
      summaries: [...totals],
      unresolved,
      cycle,
      status,
    });
  }
  const citation: Result = references.some((c) => c.status === "fail")
    ? "fail"
    : !references.length ||
        !details.length ||
        !manifest.complete ||
        references.some((c) => c.status === "unknown")
      ? "unknown"
      : details.every((r) => covered.has(r.id))
        ? "pass"
        : "fail";
  return { citation, references };
}
