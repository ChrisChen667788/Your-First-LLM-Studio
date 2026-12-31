import type { LineageArgs, LineageEvent, LineageIntent, LineageRow } from "./lineage-types";

type Stage = "blocked" | "dispatched" | "committed" | "unknown";
type Issue =
  | "pointer"
  | "scope"
  | "unlinked"
  | "args"
  | "range"
  | "unsafe"
  | "snapshot"
  | "receipt"
  | "expired"
  | "early"
  | "orphan"
  | "partial";
type Evidence = {
  kind: "commit" | "query" | "reverse" | "reuse" | "timeout";
  line: number;
  clock?: number;
  atMs?: number;
  size?: number;
  stage?: Stage;
};
export type EffectReport = {
  state: "single" | "multiple" | "zero" | "conflict" | "partial" | "unknown";
  committed: number | null;
  reversed: number | null;
  active: number | null;
  duplicate: boolean;
  conflict: boolean;
  complete: boolean;
  otherScopes: number;
  otherKeys: number;
  reused: number;
  difference?: string;
  issues: Issue[];
  evidence: Evidence[];
};

// Only follow explicitly selected, own JSON members. Neither an array's
// length nor numeric coercion of "0012" can supply an operation identifier.
export function lineageOperationKey(value: unknown, pointer: string) {
  if (
    typeof pointer !== "string" ||
    !pointer.startsWith("/") ||
    pointer.length > 512 ||
    /~(?![01])|[\p{Cc}\p{Cf}]/u.test(pointer)
  )
    return;
  for (const part of pointer.split("/").slice(1)) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return;
    if (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key)) return;
    value = (value as LineageArgs)[key];
  }
  if (typeof value === "string" || (typeof value === "number" && Number.isSafeInteger(value))) return value;
}

function firstDiff(a: unknown, b: unknown, path = "", depth = 0): string | undefined {
  if (a === b) return;
  if (
    depth >= 32 ||
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return path;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const p = path + "/" + key.replaceAll("~", "~0").replaceAll("/", "~1");
    if (!Object.hasOwn(a, key) || !Object.hasOwn(b, key)) return p;
    const diff = firstDiff((a as LineageArgs)[key], (b as LineageArgs)[key], p, depth + 1);
    if (diff !== undefined) return diff;
  }
}

function time(e: LineageEvent) {
  return e.clock && e.atMs !== undefined && Number.isSafeInteger(e.atMs) ? e.atMs : undefined;
}
function timeout(e: LineageEvent, events: LineageEvent[]): Stage {
  const end = time(e);
  if (end === undefined || !(e.dispatchId || e.attempt)) return "unknown";
  const prior = events.filter(
    (r) =>
      r.clock === e.clock &&
      (time(r) ?? Infinity) <= end &&
      (e.dispatchId ? r.dispatchId === e.dispatchId : r.attempt === e.attempt),
  );
  const kinds = new Set(prior.map((r) => r.kind));
  if (
    kinds.has("reply") ||
    prior.some((r) => r !== e && time(r) === end) ||
    new Set(prior.map((r) => r.dispatchId).filter(Boolean)).size > 1
  )
    return "unknown";
  if (kinds.has("blocked")) return kinds.has("commit") || kinds.has("dispatch") ? "unknown" : "blocked";
  if (kinds.has("commit") && prior.some((r) => r.kind === "commit" && r.commitId && !r.partial))
    return "committed";
  return kinds.has("dispatch") ? "dispatched" : "unknown";
}

function expired(events: LineageEvent[]) {
  const ends = new Map<string, number>();
  for (const e of events.filter((r) => r.kind === "dispatch").sort((a, b) => (a.atMs ?? 0) - (b.atMs ?? 0))) {
    const t = time(e);
    if (!e.clock || t === undefined) continue;
    const end = ends.get(e.clock);
    if (end !== undefined && t >= end) return true;
    if (e.ttlMs !== undefined && Number.isSafeInteger(t + e.ttlMs))
      ends.set(e.clock, Math.min(end ?? Infinity, t + e.ttlMs));
  }
  return false;
}

// A receipt proves an observed operation, never the absence of more writes.
// A count of zero requires a matching, settled and exhaustive read-only query.
export function reviewEffects(events: LineageEvent[], intent: LineageIntent): EffectReport {
  const r: EffectReport = {
    state: "unknown",
    committed: null,
    reversed: null,
    active: null,
    duplicate: false,
    conflict: false,
    complete: false,
    otherScopes: 0,
    otherKeys: 0,
    reused: 0,
    issues: [],
    evidence: [],
  };
  const issue = (k: Issue) => {
    if (!r.issues.includes(k)) r.issues.push(k);
  };
  const bad = (k: Issue) => {
    r.conflict = true;
    issue(k);
  };
  const key = lineageOperationKey(intent.args, intent.pointer);
  if (key === undefined) {
    issue("pointer");
    return r;
  }
  if (!intent.workspace || !intent.instance || !intent.tool) {
    issue("scope");
    return r;
  }
  function matches(args: LineageArgs) {
    const diff = firstDiff(intent.args, args);
    if (diff === undefined) return true;
    bad("args");
    r.difference ??= diff;
    return false;
  }
  const rows = events.filter((e) => {
    // Approval changes and model proposals are assessed independently. A
    // finish event typically carries no arguments and says nothing about writes.
    if (!["dispatch", "commit", "reuse", "reverse", "timeout", "blocked", "query", "reply"].includes(e.kind))
      return false;
    if (!e.args && (e.kind === "reply" || e.kind === "timeout" || e.kind === "blocked")) {
      const linked = events.filter(
        (d) =>
          d.kind === "dispatch" &&
          e.dispatchId &&
          e.dispatchId === d.dispatchId &&
          e.instance === d.instance &&
          e.tool === d.tool &&
          e.workspace === d.workspace,
      );
      return (
        linked.length === 1 &&
        linked[0].workspace === intent.workspace &&
        linked[0].instance === intent.instance &&
        linked[0].tool === intent.tool &&
        lineageOperationKey(linked[0].args, intent.pointer) === key
      );
    }
    if (!e.workspace || !e.instance || !e.tool) {
      issue("scope");
      return false;
    }
    if (e.workspace !== intent.workspace || e.instance !== intent.instance || e.tool !== intent.tool) {
      r.otherScopes++;
      return false;
    }
    const other = lineageOperationKey(e.args, intent.pointer);
    if (other === undefined || !e.args) {
      issue("unlinked");
      return false;
    }
    if (other !== key) {
      r.otherKeys++;
      return false;
    }
    return matches(e.args);
  });
  if (expired(rows)) issue("expired");
  const writes = new Set<string>(),
    undo = new Set<string>(),
    partial = new Set<string>(),
    reused = new Set<string>();
  const clocks = new Map<string, number>();
  let snapshot: Map<string, LineageRow["status"]> | undefined;
  for (const e of rows) {
    const k = e.kind;
    if (k !== "commit" && k !== "reuse" && k !== "reverse" && k !== "timeout" && k !== "query") continue;
    // Keep time coordinates without exposing identifiers or business values.
    if (e.clock && !clocks.has(e.clock)) clocks.set(e.clock, clocks.size + 1);
    const point: Evidence = {
      kind: k,
      line: e.line,
      clock: e.clock ? clocks.get(e.clock) : undefined,
      atMs: e.atMs,
    };
    r.evidence.push(point);
    if (k === "timeout") {
      point.stage = timeout(e, rows);
      continue;
    }
    if (e.partial && k !== "commit") {
      issue("partial");
      continue;
    }
    if (k !== "query") {
      if (!e.commitId) {
        issue("unlinked");
        continue;
      }
      if (k === "reuse") {
        r.reused++;
        reused.add(e.commitId);
      } else if (k === "reverse") undo.add(e.commitId);
      else if (e.partial) partial.add(e.commitId);
      else writes.add(e.commitId);
      continue;
    }
    if (e.readOnly !== true) {
      issue("unsafe");
      continue;
    }
    if (!Array.isArray(e.rows) || e.complete !== true || e.fresh !== true || e.settled !== true) {
      issue("range");
      continue;
    }
    const when = time(e);
    if (
      when !== undefined &&
      rows.some((d) => d.kind === "dispatch" && d.clock === e.clock && (d.endMs ?? time(d) ?? -1) > when)
    ) {
      issue("early");
      continue;
    }
    const found = new Map<string, LineageRow["status"]>();
    for (const row of e.rows) {
      if (!row.commitId || !matches(row.args) || !["partial", "committed", "reversed"].includes(row.status)) {
        bad("receipt");
        continue;
      }
      if (found.has(row.commitId) && found.get(row.commitId) !== row.status) bad("snapshot");
      found.set(row.commitId, row.status);
    }
    point.size = found.size;
    if (snapshot && (snapshot.size !== found.size || [...snapshot].some(([id, s]) => found.get(id) !== s)))
      bad("snapshot");
    snapshot = found;
  }
  if (snapshot) {
    // An old empty query cannot erase a later receipt. Surface both positions.
    for (const id of writes) if (!snapshot.has(id) || snapshot.get(id) === "partial") bad("snapshot");
    for (const id of undo) if (snapshot.get(id) !== "reversed") bad("snapshot");
    for (const [id, status] of snapshot) {
      if (status === "partial") partial.add(id);
      else writes.add(id);
      if (status === "reversed") undo.add(id);
    }
  }
  for (const id of partial) if (writes.has(id) || (snapshot && !snapshot.has(id))) bad("snapshot");
  if (partial.size) issue("partial");
  for (const id of [...reused, ...undo]) if (!writes.has(id)) issue("orphan");
  if (r.conflict) {
    r.state = "conflict";
    return r;
  }
  r.complete = !!snapshot && !r.issues.some((k) => k !== "expired");
  if (writes.size || r.complete) {
    r.committed = writes.size;
    r.reversed = Array.from(undo).filter((id) => writes.has(id)).length;
    if (r.complete) r.active = r.committed - r.reversed;
    r.duplicate = writes.size > 1;
    r.state = r.duplicate ? "multiple" : partial.size ? "partial" : writes.size ? "single" : "zero";
  } else if (partial.size) r.state = "partial";
  return r;
}
