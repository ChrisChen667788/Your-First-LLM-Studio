import type { Allocation, BatchRules, BatchRow, Manifest } from "./batch-types";
import type { Result, Audit } from "./batch-ledger-types";
import { sameQuantity } from "./batch-ledger-money";
import { audit, batchSum } from "./batch-ledger";
import { traceBatch, createTrace, type TraceForm } from "./batch-trace";
import { details, scopes, pagesOf, distinct, type Requires } from "./batch-record";
import { sides } from "./basis-verdict";
import type { Side } from "./basis-types";

export type Submission = {
  text?: string; // Retain only in the mounted comparison, never part of progress.
  rows: BatchRow[];
  form: TraceForm;
  allocations: Allocation[];
  labor: string;
  timing: "unknown" | "same" | "earlier";
  linked: boolean;
};
export const emptySubmission = (): Submission => ({
  rows: [],
  form: createTrace(),
  allocations: [],
  labor: "",
  timing: "unknown",
  linked: false,
});
export type Pair = Record<Side, Submission>;
export type Snapshot = { manifest: Manifest; rules: BatchRules; required: Requires };
export const freshPair = (): Pair => ({ a: emptySubmission(), b: emptySubmission() });
export type Plan = "offline" | "page" | "rerun";
export function assess(scope: Snapshot, x: Submission) {
  const { manifest: m, rules: r, required } = scope;
  const complete = x.form.linked && x.form.finish === "complete";
  const a = audit(m, { rows: x.rows, complete, allocations: x.allocations }, r);
  const trace = traceBatch(m, x.rows, r, x.form, a);
  const ok = trace.complete && complete && m.complete && !a.sourceConflict && details(m).length > 0;
  const members = new Set(trace.received);
  const covered = new Set(a.covered);
  const missing = [...a.missing, ...a.wrong];
  const repeatedRows = x.rows.filter((row) => a.repeated.includes(row.id));
  const fail = required.critical.filter((id) => {
    const item = m.rows.find((row) => row.id === id);
    return (
      missing.includes(id) ||
      (!!item &&
        repeatedRows.some(
          (row) =>
            row.key === item.key &&
            (r.key === "key" || r.key === "order" || row.group === item.group) &&
            (r.key === "key" || r.key === "group" || row.order === item.order),
        ))
    );
  });
  const unsure = required.critical.filter(
    (id) => !members.has(id) || (!covered.has(id) && !missing.includes(id)),
  );
  const failedGroups = required.must.filter((g) =>
    a.groups.some((b) => b.group === g && (b.status === "fail" || !b.claims.length)),
  );
  const pendingGroups = required.must.filter(
    (g) =>
      !a.groups.some(
        (b) => b.group === g && b.status !== "unknown" && b.source.every((id) => members.has(id)),
      ),
  );
  const ready = ok && x.linked && x.timing === "same";
  const risk: Result =
    !ready ||
    required.critical.some((id) => !members.has(id)) ||
    a.groups.some(
      (bucket) =>
        bucket.group !== null &&
        required.must.includes(bucket.group) &&
        bucket.source.some((id) => !members.has(id)),
    )
      ? "unknown"
      : fail.length || failedGroups.length
        ? "fail"
        : unsure.length || pendingGroups.length
          ? "unknown"
          : "pass";
  const status: Result =
    !ok || x.timing === "earlier"
      ? "unknown"
      : a.status === "fail" || risk === "fail" || (r.citations && trace.citation === "fail")
        ? "fail"
        : a.status === "unknown" || risk === "unknown" || (r.citations && trace.citation === "unknown")
          ? "unknown"
          : "pass";
  return {
    audit: a,
    trace,
    status,
    risk,
    covered,
    members,
    ready,
    missing,
    failedGroups,
    fail,
  };
}
export type SideReview = ReturnType<typeof assess>;
export function validCost(text: string) {
  if (!/^(?:0|[1-9]\d{0,5})(?:[.]\d{1,3})?$/.test(text.trim())) return;
  const n = Number(text);
  return n <= 604800 ? n : undefined;
}
export function compareBatch(scope: Snapshot, pair: Pair, equal: boolean) {
  const a = assess(scope, pair.a),
    b = assess(scope, pair.b),
    checks = { a, b };
  const m = scope.manifest;
  const rows = details(m);
  const shared = rows.filter((r) => a.members.has(r.id) && b.members.has(r.id));
  const included = equal && a.ready && b.ready ? shared : [];
  const eligible = included.length > 0 && included.length === rows.length;
  const comparable = eligible && a.status !== "unknown" && b.status !== "unknown";
  const affected = new Set<string>();
  const byId = new Map(rows.map((row) => [row.id, row.group]));
  for (const k of sides) {
    const side = checks[k];
    if (!side.ready || !equal) {
      for (const row of rows) affected.add(row.group);
      break;
    }
    if (scope.rules.citations)
      for (const ref of side.trace.references) {
        if (ref.status === "pass") continue;
        for (const id of [...ref.expected, ...ref.misplaced]) {
          const group = byId.get(id);
          if (group !== undefined) affected.add(group);
        }
      }
    for (const bucket of side.audit.groups)
      if (bucket.group !== null && bucket.status !== "pass") affected.add(bucket.group);
    const unresolved = new Set([...side.audit.pending, ...side.missing]);
    for (const row of rows) if (!side.members.has(row.id) || unresolved.has(row.id)) affected.add(row.group);
    const extra = new Set([
      ...side.audit.repeated,
      ...side.audit.ambiguous,
      ...side.audit.added,
      ...side.audit.outside,
    ]);
    for (const row of pair[k].rows) if (extra.has(row.id)) affected.add(row.group);
  }
  const pending = scopes(m).filter((g) => affected.has(g));
  // Price a new full delivery only for missing runs or verified gaps in the original input.
  // A stale version, a cut-off stream or a missing page needs a new run if the user requests it.
  // A missing reference or an unresolved membership can be settled offline.
  const retries = sides.filter((k) => {
    const side = checks[k],
      x = pair[k];
    return (
      !x.rows.length ||
      x.timing === "earlier" ||
      (x.form.linked && x.form.finish === "stream") ||
      side.trace.missing.length > 0
    );
  });
  const labor = sides.map((k) => validCost(pair[k].labor));
  const net =
    comparable && labor[0] !== undefined && labor[1] !== undefined
      ? Math.round((labor[0] - labor[1]) * 1000) / 1000
      : undefined;
  const decision: "block" | "supply" | "wait" | "keep" | "prefer" | "fasterB" | "fasterA" =
    eligible && b.risk === "fail"
      ? "block"
      : !eligible && rows.some((r) => !a.members.has(r.id) || !b.members.has(r.id))
        ? "supply"
        : !comparable
          ? "wait"
          : b.status === "fail" && a.status === "pass"
            ? "keep"
            : b.status === "pass" && a.status === "fail"
              ? "prefer"
              : b.status === "pass" && net !== undefined && net !== 0
                ? net > 0
                  ? "fasterB"
                  : "fasterA"
                : "wait";
  return {
    a,
    b,
    shared,
    included,
    eligible,
    pending,
    net,
    decision,
    comparable,
    retries,
    failures: sides.filter((k) => pair[k].timing === "same" && checks[k].status === "fail").length,
  };
}
export type Comparison = ReturnType<typeof compareBatch>;
export function affectedBy(m: Manifest, ids: string[]) {
  const wanted = new Set(ids);
  const rows = details(m).filter((x) => wanted.has(x.id));
  return {
    groups: distinct(rows.map((r) => r.group)),
    pages: distinct(rows.flatMap(pagesOf)),
    total: rows.length > 0,
  };
}
export function versionChanges(before: Manifest, next: Manifest) {
  const key = (r: BatchRow) => JSON.stringify([r.key, r.group, r.order, r.value, r.unit]);
  function rest(a: Manifest, b: Manifest) {
    const available = new Map<string, number>();
    for (const r of details(b)) available.set(key(r), (available.get(key(r)) ?? 0) + 1);
    return details(a).filter((r) => {
      const n = available.get(key(r)) ?? 0;
      if (!n) return true;
      available.set(key(r), n - 1);
      return false;
    });
  }
  return { deleted: rest(before, next), added: rest(next, before) };
}
export function canAllocate(old: Submission, m: Manifest, r: BatchRules, item: Allocation) {
  const last = old.allocations.length;
  if (!item.source.length || !item.answer.length) return false;
  const a = audit(m, { rows: old.rows, complete: true, allocations: [...old.allocations, item] }, r);
  return !a.invalid.includes(last) && !a.invalid.some((i) => i < last);
}
export function causes(a: Audit, r: BatchRow): "missing" | "wrong" | "pending" | "covered" {
  if (a.missing.includes(r.id)) return "missing";
  if (a.wrong.includes(r.id)) return "wrong";
  if (a.covered.includes(r.id)) return "covered";
  return "pending";
}
export function equalAmountPairs(m: Manifest, x: Submission, a: Audit) {
  const missing = details(m).filter((r) => a.missing.includes(r.id));
  return missing.flatMap((row) => {
    const matches = x.rows.filter(
      (o) =>
        a.repeated.includes(o.id) &&
        row.unit &&
        row.unit === o.unit &&
        row.value.trim() !== "" &&
        sameQuantity([row], [o]) === "pass",
    );
    return matches.length ? [{ row, matches }] : [];
  });
}

// One hypothetical correction only. Never mutate, relabel or automatically rescore the original delivery.
export function projectCorrection(s: Snapshot, x: Submission, review: SideReview, id: string) {
  const row = details(s.manifest).find((row) => row.id === id);
  let next = x.rows;
  let group: string;
  if (row && review.audit.missing.includes(id)) {
    group = row.group;
    next = [...x.rows, { ...row, id: "preview", refs: [] }];
  } else if (row && review.audit.wrong.includes(id)) {
    const match = review.audit.matches.find((m) => m.source.includes(id));
    if (!match || match.answer.length !== 1 || match.source.length !== 1) return;
    const old = x.rows.find((r) => r.id === match.answer[0]);
    if (!old || old.group !== row.group) return;
    group = row.group;
    next = x.rows.map((r) =>
      r === old ? { ...old, value: row.value, unit: row.unit, order: row.order } : r,
    );
  } else if (review.audit.repeated.includes(id)) {
    const extra = x.rows.find((row) => row.id === id);
    if (!extra) return;
    group = extra.group;
    next = x.rows.filter((r) => r !== extra);
  } else return;
  const lines = next.filter((r) => r.kind === "detail");
  const refs = review.trace.references.filter(
    (ref) =>
      ref.id === id ||
      ref.expected.includes(id) ||
      ref.misplaced.includes(id) ||
      x.rows.some(
        (r) => r.id === ref.id && (r.kind === "total" || (r.kind === "subtotal" && r.group === group)),
      ),
  );
  return {
    subtotal: batchSum(
      lines.filter((r) => r.group === group),
      s.rules,
    ),
    total: batchSum(lines, s.rules),
    refs: refs.map((ref) => ref.id),
  };
}
