import { content } from "./handover-files";
import { equivalent } from "./recheck-trace-core";
import { bindReceipt, readReceipt, ReceiptError, originalScope } from "./lineage-receipt";
import { readLineageTrace } from "./lineage-trace";
import { reviewEffects, lineageOperationKey } from "./lineage-effect";
import { auditLineage } from "./lineage-audit";
import type { LineageEvent } from "./lineage-types";
import type { Loaded } from "./recheck-review";
import type { Choice, Preferences } from "./lineage-files";

export function proposals(source: Loaded, index: number) {
  const item = source.trace.calls[index];
  if (!item) return [];
  return source.trace.calls.flatMap((c, i) =>
    c.session === item.session &&
    c.message === item.message &&
    c.name === item.name &&
    equivalent(c.args, item.args)
      ? [{ position: i + 1, message: c.message, line: c.line }]
      : [],
  );
}
function attempts(events: LineageEvent[]) {
  const indices = new Map<string, number>();
  const rows = events.filter((e) => e.kind === "dispatch");
  rows.forEach((e, i) => {
    if (e.dispatchId) indices.set(e.dispatchId, i);
  });
  return rows.map((e, i) => {
    const seen = new Set([i]);
    let p = e;
    while (p.retryOf) {
      const parent = indices.get(p.retryOf);
      if (parent === undefined || seen.has(parent)) return { line: e.line, kind: "unknown" as const };
      seen.add(parent);
      const old = rows[parent];
      if (old.clock && old.clock === p.clock && old.atMs != null && p.atMs != null && old.atMs > p.atMs)
        return { line: e.line, kind: "unknown" as const };
      p = old;
    }
    const parent = e.retryOf ? indices.get(e.retryOf) : undefined;
    const kind: "model" | "initial" | "unknown" | "proxy" | "host" =
      e.origin === "model" && e.proposalId
        ? "model"
        : parent === undefined
          ? i === 0 && !e.origin
            ? "initial"
            : "unknown"
          : e.origin === "proxy"
            ? "proxy"
            : e.origin === "host"
              ? "host"
              : "unknown";
    return { line: e.line, kind, parent: parent == null ? undefined : rows[parent].line };
  });
}
export function reviewLineage(source: Loaded, choice: Choice) {
  const { index, files, pointer } = choice;
  const call = source.trace.calls[index];
  if (!call || source.trace.problem) throw new ReceiptError("scope");
  const host = files.receipt ? readReceipt(content(files.receipt)) : undefined;
  const query = files.query ? readReceipt(content(files.query)) : undefined;
  if ((host && host.meta.format !== "studio.execution.v1") || (query && query.meta.format !== "studio.status.v1"))
    throw new ReceiptError("file");
  const origin = originalScope(source);
  const bound = !!host && bindReceipt(host, source, index);
  const verifiedQuery = !!query && bindReceipt(query, source, index);
  if (
    host &&
    query &&
    (["callId", "workspace", "instance", "tool"] as const).some((k) => host.meta[k] !== query.meta[k])
  )
    throw new ReceiptError("scope");
  const meta = host?.meta ?? query?.meta;
  const instance = meta?.instance ?? origin.instance;
  const trace = files.trace
    ? readLineageTrace(content(files.trace), {
        requestDigest: source.requestDigest ?? source.digest,
        instance: typeof instance === "string" ? instance : "",
        callId: call.id ?? "",
      })
    : undefined;
  if (trace && !trace.bound) throw new ReceiptError("scope");
  const all = [...(host?.events ?? []), ...(query?.events ?? [])];
  const key = pointer ? lineageOperationKey(call.args, pointer) : undefined;
  if (pointer && key === undefined) throw new ReceiptError("path");
  const events = all.filter(
    (e) =>
      meta &&
      e.workspace === meta.workspace &&
      e.instance === meta.instance &&
      e.tool === call.name &&
      (!pointer || !e.args || lineageOperationKey(e.args, pointer) === key),
  );
  const paths = bound ? attempts(events) : [];
  const audit = auditLineage(events.filter((e) => (e.kind === "query" ? verifiedQuery : bound)));
  const effects =
    meta && pointer
      ? reviewEffects(all, {
          args: call.args,
          tool: call.name,
          workspace: meta.workspace,
          instance: meta.instance,
          pointer,
        })
      : undefined;
  if (effects?.issues.includes("pointer")) throw new ReceiptError("path");
  const complete = bound && host?.meta.coverage === "complete" && events.length === all.length;
  const issued = proposals(source, index);
  const tally = (n: number) => (n || complete ? n : null);
  const stats = {
    proposals: issued.length,
    approved: bound ? tally(audit.approved) : null,
    dispatched: bound ? tally(paths.length) : null,
    committed:
      effects && !effects.conflict && (!host || bound) && (!query || verifiedQuery) ? effects.committed : null,
    active: effects?.complete && (!host || bound) && verifiedQuery ? effects.active : null,
  };
  return {
    source,
    call,
    choice,
    host,
    query,
    trace,
    bound,
    verifiedQuery,
    effects,
    paths,
    audit,
    issued,
    stats,
    complete,
    manual: (!!host && !bound) || (!!query && !verifiedQuery),
    excluded: all.length - events.length,
  };
}
export type Report = ReturnType<typeof reviewLineage>;
export function nextCheck(r: Report, p: Preferences) {
  if (!r.host) return "host";
  if (r.manual) return "manual";
  if (r.host.meta.permission === "required" && r.audit.dispatches.some((d) => d.issues.length)) return "approval";
  if (p.audit && r.audit.violation) return "approval";
  if (!r.choice.pointer) return "field";
  if (r.effects?.conflict) return "conflict";
  if (r.effects?.duplicate) return "duplicate";
  if (!r.effects?.complete) return p.operation === "read" ? "lookup" : "saved";
  if (p.trace && (!r.trace || r.trace.incomplete)) return "trace";
  if (!r.complete || r.paths.some((a) => a.kind === "unknown")) return "attempt";
  return "done";
}
export function shareLineage(reports: Report[]) {
  const counts: Record<string, number> = { records: reports.length };
  for (const k of ["proposals", "approved", "dispatched", "committed", "active"] as const) {
    counts[k] = 0;
    counts[k + "Unknown"] = 0;
    for (const report of reports) {
      const n = report.stats[k];
      if (n != null) counts[k] += n;
      if (
        n == null ||
        (["approved", "dispatched"].includes(k) && !report.complete) ||
        (k === "committed" && !report.effects?.complete)
      )
        counts[k + "Unknown"]++;
    }
  }
  return JSON.stringify({ format: "studio.execution-counts.v1", counts }, null, 2);
}
function policy(r: Report) {
  const m = r.host?.meta;
  if (
    !r.complete ||
    r.excluded ||
    r.effects?.otherKeys ||
    !m?.permission ||
    !m.retryPolicy ||
    !r.effects?.complete ||
    r.manual ||
    r.trace?.incomplete ||
    r.audit.violation ||
    (m.permission === "required" && r.audit.dispatches.some((d) => d.issues.length)) ||
    r.paths.some((p) => p.kind === "unknown")
  )
    return;
  return [
    m.instance,
    m.workspace,
    m.permission,
    m.retryPolicy,
    r.choice.pointer,
    r.call.name,
    r.call.args,
    r.source.profile,
  ];
}
export function compareExecution(a: Report, b: Report, fair: boolean) {
  if (!fair || a.source.digest === b.source.digest || !a.source.profile || !b.source.profile) return "task";
  const x = a.host?.meta.run,
    y = b.host?.meta.run;
  if ((x || y) && (!x?.fresh || !y?.fresh || x.task !== y.task || x.run === y.run)) return "policy";
  if (!policy(a) || !equivalent(policy(a), policy(b))) return "policy";
  if (a.stats.proposals > b.stats.proposals && b.paths.some((p) => p.kind === "host")) return "retry";
  return "aligned";
}
// Saved in this review only. Independent rounds must agree on candidate, task and policy.
// Re-reading a source or importing a replay cannot advance the observation sequence.
export function observe(r: Report) {
  const run = r.host?.meta.run,
    context = policy(r);
  if (!run?.fresh || !context || !r.source.profile || !run.round || !r.effects) return;
  return { ...run, context, source: r.source.digest, duplicate: r.effects.duplicate };
}
export type Observation = NonNullable<ReturnType<typeof observe>>;
export function historyState(prior: Observation[], r: Report) {
  const now = observe(r);
  if (!now) return "unknown";
  const matches = prior.filter(
    (x) => x.task === now.task && x.candidate === now.candidate && equivalent(now.context, x.context),
  );
  if (
    prior.some((x) => x.run === now.run || x.source === now.source) ||
    matches.some((x) => x.round === now.round)
  )
    return "replay";
  const last = matches.filter((x) => x.round === now.round - 1);
  if (last.length !== 1) return "unknown";
  if (last[0].duplicate) return now.duplicate ? "persistent" : "recovered";
  if (!now.duplicate) return "steady";
  for (let n = now.round - 2; n > 0; n--) {
    const earlier = matches.filter((x) => x.round === n);
    if (earlier.length !== 1) return "unknown";
    if (earlier[0].duplicate) return "returned";
  }
  return "unknown";
}
