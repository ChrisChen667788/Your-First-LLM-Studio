import { compatible } from "./reconcile-adapter";
import { summarizeQuery } from "./reconcile-table";
import type { Material, EvidenceRow } from "./reconcile-types";

type Located = EvidenceRow & { file: number; row: number; kind: Material["kind"] };
export type Source = { id: number; data?: Material };
export function locate(sources: Source[]): Located[] {
  return sources.flatMap(
    ({ id, data }) => data?.rows.map((r, row) => ({ ...r, kind: data.kind, file: id, row })) ?? [],
  );
}
export const address = (r: Located) => r.file + ":" + r.row;
const differs = (a?: string, b?: string) => !!a && !!b && a !== b;
const agrees = (a?: string, b?: string) => !!a && a === b;
function compatibleScope(a: EvidenceRow, b: EvidenceRow) {
  if (
    a.testIndex != null &&
    b.testIndex != null &&
    (a.testIndex !== b.testIndex || a.repeatIndex !== b.repeatIndex || a.providerIndex !== b.providerIndex)
  )
    return false;
  return (
    !differs(a.traceId, b.traceId) &&
    !differs(a.service, b.service) &&
    !differs(a.instance, b.instance) &&
    !differs(a.runId, b.runId)
  );
}
function collides(a: EvidenceRow, b: EvidenceRow) {
  return (
    !compatibleScope(a, b) ||
    differs(a.tool, b.tool) ||
    differs(a.operationId, b.operationId) ||
    (agrees(a.callId, b.callId) && differs(a.requestId, b.requestId))
  );
}
const values = (rows: EvidenceRow[], key: keyof EvidenceRow) => new Set(rows.map((r) => r[key]).filter(Boolean));
const auxiliary = (r: Located) => r.kind === "otlp" || r.kind === "vllm";
const observed = (r: EvidenceRow) => !r.ambiguous && r.origin !== "mock" && r.origin !== "cached";

// Resolve one operation, never a transitive component of weak identifiers.
// Host observations can bridge a call to an operation. A query cannot
// establish that bridge, and traces cannot supply missing dispatches.
export function reconcile(rows: Located[], key: string) {
  const root = rows.find((r) => address(r) === key);
  if (!root) return;
  const links = new Set([root]),
    conflicts = new Set<Located>();
  const candidates = rows.filter((r) => r !== root && !auxiliary(r) && observed(r) && observed(root));
  const sameCall = candidates.filter((r) => agrees(r.callId, root.callId));
  const anchors = [root, ...sameCall.filter((r) => r.kind === "host")];
  const ambiguous = (list: EvidenceRow[]) =>
    ["service", "instance", "runId", "operationId"].some((k) => values(list, k as keyof EvidenceRow).size > 1);
  const blocked = ambiguous([root, ...sameCall]) || sameCall.some((r) => collides(root, r));
  const operation = root.operationId ?? (!blocked ? anchors.find((r) => r.operationId)?.operationId : undefined);
  const sameOp = candidates.filter((r) => agrees(r.operationId, operation));
  const mixed = ambiguous([...anchors, ...sameOp]);
  // Unknown identities can be inspected by location but never auto-keyed by timestamp.
  if (!auxiliary(root)) {
    for (const r of new Set([...sameCall, ...sameOp])) {
      if (blocked || mixed || collides(root, r) || (r.stage === "query" && !agrees(operation, r.operationId))) {
        conflicts.add(r);
        continue;
      }
      if (
        r.kind === "promptfoo" &&
        root.kind === "promptfoo" &&
        r.file !== root.file &&
        !agrees(r.runId, root.runId)
      )
        continue;
      links.add(r);
    }
  }
  const business = [...links].filter((r) => observed(r) && (r.kind === "host" || r.kind === "query"));
  // A file-system observation requires both the same path and the same content.
  if (root.fileProof) {
    const matching = candidates.filter((r) => r.fileProof === root.fileProof);
    if (ambiguous([root, ...matching])) matching.forEach((r) => conflicts.add(r));
    else for (const r of matching) links.add(r);
  }
  const relevant = rows.filter((r) => !auxiliary(r) && observed(r) && r.stage === "proposal");
  const dispatchKeys = new Set(business.flatMap((r) => (r.dispatchId ? [r.dispatchId] : [])));
  for (const r of candidates) {
    if (
      r.kind === "host" &&
      r.dispatchId &&
      dispatchKeys.has(r.dispatchId) &&
      (differs(r.operationId, operation) || !compatibleScope(root, r))
    )
      conflicts.add(r);
  }
  const substantiveConflict = !!conflicts.size;
  const byId = new Map<string, Located[]>();
  for (const r of relevant) {
    for (const id of new Set([r.callId, r.requestId]))
      if (id) {
        const existing = byId.get(id) ?? [];
        existing.push(r);
        byId.set(id, existing);
      }
  }
  const traces = rows.filter(auxiliary);
  const targets = new Set(linkedIds([...links]));
  function linkedIds(group: Located[]) {
    return group.flatMap((r) => [r.callId, r.requestId, r.gatewayId]).filter(Boolean);
  }
  for (const trace of traces) {
    if (trace !== root && !linkedIds([trace]).some((v) => targets.has(v))) continue;
    const id = trace.stage === "trace" ? trace.callId : trace.gatewayId;
    const possible = ((id && byId.get(id)) || []).filter((r) => compatible(trace, r));
    if (possible.length === 1 && (links.has(possible[0]) || trace === root)) {
      links.add(trace);
      links.add(possible[0]);
    } else if (possible.length > 1 && (possible.some((r) => links.has(r)) || trace === root)) conflicts.add(trace);
  }
  const linked = [...links];
  const hosts = business.filter((r) => r.kind === "host");
  const queries = business.filter((r) => r.kind === "query" && !r.fileProof);
  const files = linked.filter((r) => r.fileProof);
  const diskMatch = files.some((r) => r.kind === "query") && files.some((r) => r.kind === "host");
  const summary = summarizeQuery(queries, hosts);
  const proposals = linked.filter((r) => r.stage === "proposal");
  // A re-export of the same identified call is a second observation,
  // not another proposal. Keep distinct positions within a single source.
  const occurrences = new Map<string, Map<number, number>>();
  for (const r of proposals) {
    const id = r.callId ? JSON.stringify([r.callId, r.requestId, r.operationId, r.tool]) : address(r);
    const byFile = occurrences.get(id) ?? new Map<number, number>();
    byFile.set(r.file, (byFile.get(r.file) ?? 0) + 1);
    occurrences.set(id, byFile);
  }
  const proposed = [...occurrences.values()].reduce((sum, m) => sum + Math.max(...m.values()), 0);
  const dispatches = hosts.filter((r) => r.stage === "dispatch");
  const known = values(dispatches, "dispatchId");
  const collision = substantiveConflict || root.ambiguous || summary.conflict || !!summary.mismatch.length;
  const valid = queries.length && !collision && !root.fileProof;
  const counts = {
    proposals: proposed || undefined,
    dispatched:
      dispatches.length && known.size && dispatches.every((r) => r.dispatchId) && !substantiveConflict
        ? known.size
        : undefined,
    seen: diskMatch ? 1 : queries.length ? summary.seen : undefined,
    committed: valid ? summary.committed : undefined,
    active: valid ? summary.active : undefined,
  };
  const gap =
    collision || conflicts.size
      ? "conflict"
      : !observed(root)
        ? "simulated"
        : diskMatch
          ? "disk"
          : !hosts.length
            ? "needHost"
            : !queries.length
              ? "needQuery"
              : counts.active == null
                ? "coverage"
                : counts.dispatched == null
                  ? "dispatchGap"
                  : "covered";
  return {
    linked,
    conflicts: [...conflicts],
    counts,
    gap,
    mismatch: summary.mismatch,
    manual: linked.some((r) => r.manual),
    unlinked: rows.length - linked.length,
    hosts: hosts.length,
    queries: queries.length,
  };
}
export type Resolution = NonNullable<ReturnType<typeof reconcile>>;
