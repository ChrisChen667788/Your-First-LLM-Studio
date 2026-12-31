import { equivalent } from "./recheck-trace-core";
import type { HandoverRequest, RequestChain, RequestChainState, RequestPoint } from "./handover-request-types";

function overlap(a: RequestPoint, b: RequestPoint) {
  if (a.call && b.call) {
    return a.call.id && b.call.id
      ? a.call.id === b.call.id
      : a.call.name === b.call.name && equivalent(a.call.args, b.call.args);
  }
  if (a.result && b.result) {
    return a.result.id && b.result.id
      ? a.result.id === b.result.id
      : a.result.name === b.result.name && equivalent(a.result.raw, b.result.raw);
  }
  return false;
}
// Only one backwards path can belong to this request. Siblings stay outside
// that path; the caller can inspect them by changing the selected request.
export function handoverChain(request: HandoverRequest, history: readonly HandoverRequest[] = []): RequestChain {
  const parents: HandoverRequest[] = [];
  const branches: HandoverRequest[] = [];
  let duplicate = false;
  const done = (state: RequestChainState): RequestChain => ({ state, parents, branches, duplicate });
  if (!request.previousId) return done("direct");
  if (history.length > 64) return done("limit");
  if (!history.length) return done("missing");
  if (!request.service || !request.instance || !request.session) return done("scope");
  const seen = new Set<string>();
  if (request.responseId) seen.add(request.responseId);
  const scoped = (row: HandoverRequest) => row.service === request.service && row.session === request.session;
  const replies = history.filter((r) => r.role === "response" && r.responseId);
  const local = replies.filter((r) => scoped(r) && r.instance === request.instance);
  let next = request;
  let count = 0;
  while (next.previousId) {
    const id = next.previousId;
    if (seen.has(id)) return done("cycle");
    if (parents.length >= 32) return done("limit");
    seen.add(id);
    const matches = replies.filter((r) => r.responseId === id);
    if (!matches.length) return done("missing");
    if (matches.some((r) => !scoped(r) || !r.instance)) return done("scope");
    if (matches.some((r) => r.instance !== request.instance)) return done("instance");
    const parent = matches[0];
    if (
      matches.some(
        (r) =>
          r.previousId !== parent.previousId ||
          r.requestId !== parent.requestId ||
          r.atMs !== parent.atMs ||
          !equivalent(r.body, parent.body),
      )
    )
      return done("conflict");
    if (next.atMs !== undefined && parent.atMs !== undefined && next.atMs < parent.atMs) return done("conflict");
    count += parent.points.length;
    if (count > 4096) return done("limit");
    parents.unshift(parent);
    duplicate ||= request.points.some((p) => (p.call || p.result) && parent.points.some((q) => overlap(p, q)));
    next = parent;
  }
  for (const sibling of local) {
    if (
      !sibling.previousId ||
      !parents.some((parent) => parent.responseId === sibling.previousId) ||
      seen.has(sibling.responseId!) ||
      branches.some((b) => b.responseId === sibling.responseId)
    )
      continue;
    branches.push(sibling);
  }
  return done("linked");
}
