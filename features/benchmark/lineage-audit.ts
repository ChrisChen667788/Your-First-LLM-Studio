import type { LineageEvent } from "./lineage-types";
import { unionMs } from "./recheck-time";
import type { FieldType } from "./handover-field";

type Decision = "approve" | "deny" | "revoke";
type Problem = "denied" | "revoked" | "expired" | "scope" | "changed" | "unverified" | "early";
type Shape = FieldType | "absent";
type Change = { path: string; from: Shape; to: Shape };
type Dispatch = { line: number; decisions: number[]; issues: Problem[]; changes: Change[]; more: boolean };
export type AuditReport = {
  approved: number;
  violation: boolean;
  decisions: { kind: Decision; line: number; scope: number | null }[];
  dispatches: Dispatch[];
  waitMs: number | null;
  dispatchMs: number | null;
  retryMs: number | null;
  queryMs: number | null;
  lateMs: number | null;
};

const shape = (v: unknown): Shape =>
  v === undefined ? "absent" : v === null ? "null" : Array.isArray(v) ? "array" : (typeof v as FieldType);
const scope = (e: LineageEvent) =>
  e.instance && e.workspace && e.tool ? JSON.stringify([e.workspace, e.instance, e.tool]) : undefined;
const timed = (e: LineageEvent) => !!e.clock && e.atMs !== undefined && Number.isSafeInteger(e.atMs);

// Never attach argument values to the review. Limit the amount of duplicate
// work when a large approval is reused for many attempts.
function changes(a: unknown, b: unknown, row: Dispatch, path = "", depth = 0) {
  if (a === b || row.more) return;
  if (row.changes.length >= 64 || depth > 32) {
    row.more = true;
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const get = (x: object) => (Object.hasOwn(x, k) ? (x as Record<string, unknown>)[k] : undefined);
      changes(get(a), get(b), row, path + "/" + k.replaceAll("~", "~0").replaceAll("/", "~1"), depth + 1);
      if (row.more) break;
    }
  } else row.changes.push({ path, from: shape(a), to: shape(b) });
}

function inspect(d: LineageEvent, decisions: LineageEvent[]): Dispatch {
  const candidates = decisions.filter((e) => d.approvalId && e.approvalId === d.approvalId);
  const key = scope(d);
  const refs = candidates.filter((e) => key && scope(e) === key);
  const row: Dispatch = { line: d.line, decisions: refs.map((e) => e.line), issues: [], changes: [], more: false };
  const issue = (k: Problem) => {
    if (!row.issues.includes(k)) row.issues.push(k);
  };
  const grants = refs.filter((e) => e.kind === "approve");
  if (!refs.length && key && candidates.some((e) => scope(e))) issue("scope");
  if (grants.length > 1 || !refs.length || candidates.some((e) => !scope(e))) issue("unverified");
  for (const e of refs) {
    // A unique decision can be compared with the dispatch even when
    // clock data is missing. Never claim the order in that case.
    if (e.kind === "approve" && grants.length === 1) {
      if (!e.args || !d.args) issue("unverified");
      else {
        changes(e.args, d.args, row);
        if (row.changes.length) issue("changed");
        if (row.more) issue("unverified");
      }
    }
    if (!timed(d) || !timed(e) || d.clock !== e.clock || e.atMs === d.atMs) {
      issue("unverified");
      continue;
    }
    if (e.atMs! > d.atMs!) {
      if (e.kind === "approve" && grants.length === 1) issue("early");
      continue;
    }
    if (e.kind === "deny") issue("denied");
    if (e.kind === "revoke") issue("revoked");
    if (e.kind !== "approve" || grants.length !== 1) continue;
    // Grants cover [approval, expiry). Same timestamp as approval is
    // indeterminate because the order within one clock tick is unknown.
    if (e.expiresMs !== undefined) {
      if (e.expiresMs <= e.atMs!) issue("unverified");
      else if (d.atMs! >= e.expiresMs) issue("expired");
    }
  }
  if (!grants.length && !row.issues.length) issue("unverified");
  return row;
}

type Interval = { start: number; end: number };
function durations(events: LineageEvent[]) {
  const out: Pick<AuditReport, "waitMs" | "dispatchMs" | "retryMs" | "queryMs" | "lateMs"> = {
    waitMs: null,
    dispatchMs: null,
    retryMs: null,
    queryMs: null,
    lateMs: null,
  };
  const proposals = events.filter((e) => e.kind === "proposal"),
    finishes = events.filter((e) => e.kind === "finish");
  if (!proposals.length || finishes.length !== 1) return out;
  const last = finishes[0];
  const key = scope(last);
  if (
    !key ||
    !timed(last) ||
    proposals.some((e) => scope(e) !== key || !timed(e) || e.clock !== last.clock || e.atMs! > last.atMs!)
  )
    return out;
  const start = Math.min(...proposals.map((e) => e.atMs!)),
    finish = last.atMs!;
  out.waitMs = finish - start;
  const work = events.filter((e) => e.kind === "dispatch" || e.kind === "query");
  const byId = new Map(
    work.filter((e) => e.kind === "dispatch" && e.dispatchId && scope(e) === key).map((e) => [e.dispatchId, e]),
  );
  function linkedRetry(e: LineageEvent) {
    const seen = new Set<LineageEvent>();
    let row = e;
    while (row.retryOf) {
      const parent = byId.get(row.retryOf);
      if (!parent || seen.has(parent) || !timed(parent) || parent.clock !== last.clock || parent.atMs! > row.atMs!)
        return false;
      seen.add(parent);
      row = parent;
    }
    return true;
  }
  const dispatch: Interval[] = [],
    retry: Interval[] = [],
    query: Interval[] = [],
    late: Interval[] = [];
  let missingDispatch = false,
    missingRetry = false,
    missingQuery = false;
  for (const e of work) {
    let end = e.endMs;
    if (end === undefined) {
      const related = (r: LineageEvent) =>
        scope(r) === key && (e.dispatchId ? r.dispatchId === e.dispatchId : e.attempt && r.attempt === e.attempt);
      const replies = events.filter((r) => r.kind === "reply" && related(r));
      if (work.filter(related).length === 1 && replies.length === 1 && replies[0].clock === last.clock)
        end = replies[0].atMs;
    }
    if (
      scope(e) !== key ||
      !timed(e) ||
      e.clock !== last.clock ||
      e.atMs! < start ||
      end === undefined ||
      end < e.atMs!
    ) {
      if (e.kind === "query") missingQuery = true;
      else {
        missingDispatch = true;
        if (e.retryOf) missingRetry = true;
      }
      continue;
    }
    const period = { start: e.atMs!, end: Math.min(finish, end) };
    if (e.atMs! <= finish) {
      if (e.kind === "query") query.push(period);
      else {
        dispatch.push(period);
        if (e.retryOf) {
          if (linkedRetry(e)) retry.push(period);
          else missingRetry = true;
        }
      }
    }
    if (end > finish) late.push({ start: Math.max(finish, e.atMs!), end });
  }
  if (!missingDispatch && dispatch.length) out.dispatchMs = unionMs(dispatch);
  if (!missingRetry && retry.length) out.retryMs = unionMs(retry);
  if (!missingQuery && query.length) out.queryMs = unionMs(query);
  if (!missingDispatch && !missingQuery && work.length) out.lateMs = unionMs(late);
  return out;
}

export function auditLineage(events: LineageEvent[]): AuditReport {
  const decisions = events.filter(
    (e): e is LineageEvent & { kind: Decision } =>
      e.kind === "approve" || e.kind === "deny" || e.kind === "revoke",
  );
  const dispatches = events.filter((e) => e.kind === "dispatch").map((d) => inspect(d, decisions));
  const scopes = Array.from(new Set(decisions.map(scope).filter(Boolean)));
  return {
    approved: decisions.filter((e) => e.kind === "approve").length,
    violation: dispatches.some((d) => d.issues.some((i) => i !== "unverified")),
    decisions: decisions.map((e) => ({
      line: e.line,
      kind: e.kind,
      scope: scope(e) ? scopes.indexOf(scope(e)) + 1 : null,
    })),
    dispatches,
    ...durations(events),
  };
}
