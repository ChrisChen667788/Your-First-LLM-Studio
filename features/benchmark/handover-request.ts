import { bag, equivalent, readFrames, resultValue, type Bag } from "./recheck-trace-core";
import type { Loaded } from "./recheck-review";
import type { HandoverRequest, RequestPoint, RequestMatch, RequestStatus } from "./handover-request-types";
export * from "./handover-request-types";
export { parseHandoverRequest } from "./handover-request-parse";
export { handoverChain } from "./handover-request-chain";

function host(source: Loaded, index: number) {
  const call = source.trace.calls[index];
  const empty: { raw?: unknown; question?: unknown; item?: unknown; root?: Bag } = {};
  if (!call || source.trace.problem) return empty;
  try {
    const { list } = readFrames(source.raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), {
      kind: "unknown",
      line: 1,
      calls: [],
      text: false,
    });
    const root = list[0].data;
    if (source.trace.kind === "messages") {
      const rows = Array.isArray(root.messages) ? root.messages : list.map((f) => f.data);
      const row = call.resultMessage ? rows[call.resultMessage - 1] : undefined;
      const user = rows
        .slice(0, call.message - 1)
        .reverse()
        .find((v) => bag(v) && v.role === "user" && (v.session_id == null || v.session_id === call.session));
      return {
        raw: bag(row) ? (Object.hasOwn(row, "content") ? row.content : row.error) : undefined,
        question: bag(user) ? user.content : undefined,
        root,
      };
    }
    if (source.trace.kind === "lmstudio") {
      const item = Array.isArray(root.output)
        ? root.output[call.message - 1]
        : list.find((f) => f.line === call.resultLine)?.data;
      return { raw: bag(item) ? item.output : undefined, root };
    }
    if (source.trace.kind === "responses") {
      const row = Array.isArray(root.output)
        ? root.output.find((x) => bag(x) && x.call_id === call.id)
        : list.map((f) => f.data.item).find((x) => bag(x) && x.call_id === call.id);
      return { item: bag(row) ? row.id : undefined, root };
    }
    return { root };
  } catch {
    return empty;
  }
}
export function originalResult(source: Loaded, index: number) {
  return host(source, index).raw;
}

type Point = RequestPoint;
function samePayload(a: unknown, b: unknown) {
  return equivalent(resultValue(a), resultValue(b));
}
// Matching stays at the client layer. A saved parent reference never proves
// that a service reconstructed a particular message or that a model saw it.
export function matchHandover(
  source: Loaded,
  index: number,
  request: HandoverRequest,
  manual = false,
): RequestMatch {
  const prior = source.trace.calls[index];
  const { raw: original, question, item, root } = host(source, index);
  let link: RequestMatch["link"] = manual ? "manual" : "none";
  const result = (
    status: RequestStatus,
    locations: Point[] = [],
    call?: Point,
    output?: Point,
    repeated = 0,
  ): RequestMatch => ({
    status,
    link,
    original,
    locations,
    call,
    result: output,
    repeated,
  });
  if (
    !prior ||
    source.trace.problem ||
    request.role !== "request" ||
    prior.state === "ambiguous" ||
    prior.state === "conflict"
  )
    return result("ambiguous");
  const session = prior.session ?? root?.session_id ?? root?.session;
  if (
    (session && request.session && session !== request.session) ||
    (root?.service && request.service && root.service !== request.service) ||
    (root?.instance && request.instance && root.instance !== request.instance)
  )
    return result("session");
  const points = request.points;
  const sessions = new Set(points.map((p) => p.session));
  if (!session && sessions.size > 1) return result("session");
  // Once the request carries session markers, unscoped calls or results
  // cannot repair a scoped transcript. An unscoped user still starts a new task.
  const marked = points.some((p) => p.session !== undefined);
  const inSession = (p: Point) =>
    !session || !marked || p.session === session || (p.role === "user" && !p.session);
  const scoped = points.filter(inSession);
  const calls = scoped.filter((p) => p.call);
  const outputs = scoped.filter((p) => p.result);
  const same = (p: Point) => p.call?.name === prior.name && equivalent(p.call.args, prior.args);
  const id = prior.id;
  // A result with a reused ID and no session in the request cannot select
  // between source sessions, even when their payloads happen to be equal.
  if (
    !marked &&
    !request.session &&
    source.trace.calls.some(
      (c) =>
        c.session !== prior.session &&
        (id ? c.id === id : c.name === prior.name && equivalent(c.args, prior.args)),
    )
  )
    return result("ambiguous");
  const others = points.filter(
    (p) =>
      !inSession(p) &&
      ((id && (p.call?.id === id || p.result?.id === id)) || (!id && (same(p) || p.result?.name === prior.name))),
  );
  const wrong = outputs.filter(
    (p) =>
      p.result!.id !== id &&
      p.result!.id !== undefined &&
      (p.result!.id === item || calls.some((c) => c.call!.id === id && c.call!.item === p.result!.id)),
  );
  if (wrong.length) return result("item", wrong);
  const identified = id ? calls.filter((p) => p.call!.id === id) : [];
  const byId = id ? outputs.filter((p) => p.result!.id === id) : [];
  if (identified.length || byId.length) link = "id";
  if (
    identified.length > 1 ||
    identified.some((p) => !same(p)) ||
    byId.some((p) => p.result!.name && p.result!.name !== prior.name)
  )
    return result("conflict", [...identified, ...byId]);
  const possible = calls.filter((p) => same(p) && (!id || !p.call!.id));
  if (!identified.length && possible.length > 1) return result("ambiguous", possible);
  const call = identified[0] ?? possible[0];
  if (
    !identified.length &&
    !byId.length &&
    (call || outputs.some((p) => !p.result!.id && p.result!.name === prior.name))
  ) {
    const peers = source.trace.calls.filter(
      (c) => c.name === prior.name && (!marked || c.session === prior.session),
    );
    if (
      peers.filter((c) => (call ? equivalent(c.args, prior.args) : manual || samePayload(c.result, original)))
        .length > 1
    )
      return result("ambiguous", call ? [call] : outputs.filter((p) => p.result!.name === prior.name));
  }
  if (call && link === "none") link = "content";
  const callId = id ?? call?.call?.id;
  const decisions = new Map<number, number>();
  let group = 0;
  for (const p of scoped) {
    // Without an ID, the latest assistant decision delimits the group.
    // A later group cannot silently consume an earlier unanswered call.
    if (p.role === "assistant" || p.role === "user") group = p.message;
    if (p.result) decisions.set(p.message, group);
  }
  const direct = callId ? outputs.filter((p) => p.result!.id === callId) : [];
  const loose = outputs.filter(
    (p) =>
      !p.result!.id &&
      (!p.result!.name || p.result!.name === prior.name) &&
      (call
        ? decisions.get(p.message) === call.message
        : !calls.length &&
          !!p.result!.name &&
          ((original !== undefined && samePayload(original, p.result!.raw)) || manual)),
  );
  if (loose.length && call) {
    const peers = calls.filter((p) => p.message === call.message);
    if (loose.some((p) => peers.filter((c) => !p.result!.name || c.call!.name === p.result!.name).length !== 1))
      return result("ambiguous", [...peers, ...loose]);
  }
  const hits = [...direct, ...loose].sort((a, b) => a.message - b.message);
  const output = hits[0];
  if (
    hits.length > 1 &&
    hits.some(
      (p) =>
        !equivalent(p.result!.raw, output.result!.raw) ||
        p.result!.failed !== output.result!.failed ||
        p.result!.summary !== output.result!.summary ||
        !equivalent(p.result!.redacted, output.result!.redacted),
    )
  )
    return result("conflict", hits);
  if ((!call || !output) && others.length) return result("session", others);
  if (output && link === "none" && original !== undefined && samePayload(original, output.result!.raw))
    link = "content";
  if (!output) {
    const quoted = scoped.filter(
      (p) =>
        p.role !== "tool" &&
        !p.call &&
        typeof p.raw === "string" &&
        ((typeof original === "string" &&
          original.trim() &&
          (p.raw === original || (original.length > 6 && p.raw.includes(original)))) ||
          (id && p.raw.includes(id) && /tool_call|function_call/.test(p.raw))),
    );
    if (quoted.length || (!call && request.stringified))
      return result("text", call ? [call, ...quoted] : quoted, call);
    if (!call) return result(request.previousId ? "reference" : "neither");
  }
  const locations = call ? [call, ...hits] : hits;
  const begin = call?.message ?? output.message;
  const user = scoped.filter((p) => p.role === "user" && p.message < begin).at(-1);
  if (
    scoped.some((p) => p.role === "user" && p.message > begin) ||
    (user && question != null && !equivalent(user.raw, question))
  )
    return result("question", locations);
  if (call && output) {
    if (
      output.message < call.message ||
      scoped.some((p) => p.role === "assistant" && p.message > call.message && p.message < output.message)
    )
      return result("order", locations);
    if (output.result!.name && output.result!.name !== prior.name) return result("conflict", locations);
  }
  const repeats = call ? calls.filter((p) => p.message > call.message && same(p)).length : 0;
  return result(call ? (output ? "both" : "call") : "result", locations, call, output, repeats);
}
