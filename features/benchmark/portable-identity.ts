import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { assessHistory, type HistoryRound } from "./portable-history";
import { repairTrial, type RepairKind } from "./portable-repair";
import type { ScoredReply } from "./portable-review";
import type { PortablePlan, PortableSide } from "./portable-types";

type Attestation = {
  runId: string;
  responseId: string;
  requested?: string;
  started?: string;
  finished?: string;
  servedDigest?: string;
  adapter?: string;
  settings?: string;
};
type Instance = {
  id: string;
  model: string;
  from?: string;
  to?: string;
  catalogDigest?: string;
  before?: string;
  after?: string;
};
type Alias = { from: string; to: string };
export type PrivateIdentity = { requests: Attestation[]; instances: Instance[]; aliases: Alias[] };
export const emptyIdentity: PrivateIdentity = { requests: [], instances: [], aliases: [] };
export const maxIdentityBytes = 256 * 1024;
type Problem = "json" | "size" | "fields" | "duplicate" | "time" | "digest" | "identifier" | "unbound";
export class IdentityError extends Error {
  constructor(
    readonly problem: Problem,
    readonly row?: number,
  ) {
    super(problem);
  }
}
function shape(value: unknown, fields: string[], index?: number): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    throw new IdentityError("fields", index);
}
function token(value: unknown, line: number): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.trim() !== value ||
    value.length > 256 ||
    /[\p{Cc}\p{Cf}\p{Cs}\\]|^(?:[/~]|[A-Za-z]:\/)|(?:^|\/)\.\.?(?:$|\/)|:\/\//u.test(value)
  )
    throw new IdentityError("identifier", line);
  return value;
}
// Reject normalized impossible dates (e.g. February 31). Support explicit time zones only.
function timestamp(value: string) {
  const d =
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  const ms = Date.parse(value);
  return d && Number.isFinite(ms) && new Date(d[1]).toISOString().startsWith(d[1]) ? ms : NaN;
}
function period(start: unknown, end: unknown, line: number) {
  const a = typeof start === "string" ? timestamp(start) : undefined;
  const b = typeof end === "string" ? timestamp(end) : undefined;
  if (Number.isNaN(a) || Number.isNaN(b) || (a !== undefined && b !== undefined && a > b))
    throw new IdentityError("time", line);
}
const known = (value?: string) =>
  !!value && !/^(?:unknown|not available|none supplied|n\/a|unavailable|undefined|null|未知|-+|\?+)$/i.test(value);
const key = (row: ScoredReply) => JSON.stringify([row.reply.runId, row.reply.responseId]);
export function parseIdentity(text: string, rows: ScoredReply[]): PrivateIdentity {
  if (text.length > maxIdentityBytes || new TextEncoder().encode(text).length > maxIdentityBytes)
    throw new IdentityError("size");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new IdentityError("json");
  }
  shape(value, ["requests", "instances", "aliases"]);
  const fields = {
    requests: ["runId", "responseId", "requested", "started", "finished", "servedDigest", "adapter", "settings"],
    instances: ["id", "model", "from", "to", "catalogDigest", "before", "after"],
    aliases: ["from", "to"],
  };
  const ids = new Set<string>(),
    replies = new Set<string>(),
    matched = new Set(rows.map(key));
  let members = Object.keys(value).length;
  for (const section of ["requests", "instances", "aliases"] as const) {
    const list = value[section];
    if (section === "aliases" && list === undefined) continue;
    if (!Array.isArray(list) || list.length > 256 || (section !== "aliases" && !list.length))
      throw new IdentityError("fields");
    for (const [i, item] of list.entries()) {
      const line = i + 1;
      shape(item, fields[section], line);
      members += Object.keys(item).length;
      for (const [name, raw] of Object.entries(item)) {
        const str = token(raw, line);
        if (name === "servedDigest" || name === "catalogDigest") {
          if (!/^(?:sha256:)?[a-f0-9]{64}$/i.test(str)) throw new IdentityError("digest", line);
          item[name] = str.toLowerCase().replace(/^sha256:/, "");
        }
      }
      if (section === "instances") {
        const id = token(item.id, line);
        token(item.model, line);
        if (ids.has(id)) throw new IdentityError("duplicate", line);
        ids.add(id);
        period(item.from, item.to, line);
      } else if (section === "requests") {
        const run = token(item.runId, line),
          response = token(item.responseId, line);
        if (replies.has(response)) throw new IdentityError("duplicate", line);
        if (!matched.has(JSON.stringify([run, response]))) throw new IdentityError("unbound", line);
        replies.add(response);
        period(item.started, item.finished, line);
      } else {
        token(item.from, line);
        token(item.to, line);
      }
    }
  }
  if (members !== countJsonMembers(text, true)) throw new IdentityError("duplicate");
  return {
    requests: value.requests as Attestation[],
    instances: value.instances as Instance[],
    aliases: (value.aliases ?? []) as Alias[],
  };
}

// A blank template can expose local identifiers, so only populate it on request.
// Never copy the returned name into the requested field or infer any digest.
export function identityTemplate(rows: ScoredReply[]) {
  const seen = new Set<string>();
  const requests = rows.flatMap(({ reply: r }) => {
    if (!r.runId || !r.responseId || seen.has(r.responseId)) return [];
    seen.add(r.responseId);
    return [
      {
        runId: r.runId,
        responseId: r.responseId,
        requested: "",
        started: "",
        finished: "",
        servedDigest: "",
        adapter: "",
        settings: "",
      },
    ];
  });
  return JSON.stringify(
    {
      requests,
      instances: [{ id: "", model: "", from: "", to: "", catalogDigest: "", before: "", after: "" }],
      aliases: [],
    },
    null,
    2,
  );
}

function aliasResolver(aliases: Alias[]) {
  const graph = new Map<string, Set<string>>();
  for (const { from, to } of aliases) {
    if (!graph.has(from)) graph.set(from, new Set());
    graph.get(from)!.add(to);
  }
  return (name: string) => {
    const seen = new Set<string>();
    while (graph.has(name)) {
      if (seen.has(name)) return { problem: "cycle" } as const;
      seen.add(name);
      const targets = graph.get(name)!;
      if (targets.size !== 1) return { problem: "ambiguous" } as const;
      name = [...targets][0];
    }
    return { name, problem: undefined };
  };
}
type Reason =
  | "binding"
  | "name"
  | "instance"
  | "window"
  | "cycle"
  | "ambiguous"
  | "mismatch"
  | "catalog"
  | "artifact"
  | "service"
  | "version"
  | "adapter"
  | "settings";
function inspect(
  row: ScoredReply,
  r: Attestation | undefined,
  instance: Instance | undefined,
  resolve: ReturnType<typeof aliasResolver>,
): Reason | undefined {
  if (!r || !known(r.runId) || !known(r.responseId)) return "binding";
  if (!r.requested || !row.reply.model || !known(r.requested) || !known(row.reply.model)) return "name";
  if (!instance || !known(instance.id) || !known(instance.model)) return "instance";
  const names = [r.requested, row.reply.model, instance.model].map(resolve);
  for (const n of names) if (n.problem) return n.problem;
  if (!names.every((n) => known(n.name) && n.name === names[0].name)) return "mismatch";
  if (!instance.from || !instance.to || !r.started || !r.finished) return "window";
  const a = timestamp(r.started),
    b = timestamp(r.finished);
  if (
    timestamp(instance.from) > a ||
    timestamp(instance.to) < b ||
    (row.reply.at && !(timestamp(row.reply.at) >= a && timestamp(row.reply.at) <= b))
  )
    return "window";
  if (!r.servedDigest) return "catalog";
  if (instance.catalogDigest && r.servedDigest !== instance.catalogDigest) return "artifact";
  if (!known(instance.before) || !known(instance.after)) return "service";
  if (instance.before !== instance.after) return "version";
  if (!known(r.adapter)) return "adapter";
  if (!known(r.settings)) return "settings";
}
export type IdentityLink = {
  request?: Attestation;
  instance?: Instance;
  problem?: Reason;
  canonical?: string;
  switched: boolean;
};
export function linkIdentities(
  rows: ScoredReply[],
  data: PrivateIdentity,
  selected: ReadonlyMap<ScoredReply, string>,
  applyAliases: boolean,
) {
  const aliases = aliasResolver(applyAliases ? data.aliases : []);
  const byReply = new Map(data.requests.map((r) => [JSON.stringify([r.runId, r.responseId]), r]));
  const instances = new Map(data.instances.map((i) => [i.id, i]));
  const result = new Map<ScoredReply, IdentityLink>();
  const seen = new Map<string, Map<number, Set<string>>>();
  for (const row of rows) {
    const request = byReply.get(key(row));
    const instance = instances.get(selected.get(row) ?? "");
    const problem = inspect(row, request, instance, aliases);
    const canonical = row.reply.model && aliases(row.reply.model).name;
    const link = { request, instance, problem, canonical, switched: false };
    result.set(row, link);
    if (!request?.servedDigest || !canonical) continue;
    const group = JSON.stringify([row.side, row.reply.id, canonical]);
    if (!seen.has(group)) seen.set(group, new Map());
    const rounds = seen.get(group)!;
    if (!rounds.has(row.reply.round)) rounds.set(row.reply.round, new Set());
    rounds.get(row.reply.round)!.add(request.servedDigest);
  }
  for (const [row, link] of result) {
    if (!link.request?.servedDigest || !link.canonical) continue;
    const rounds = seen.get(JSON.stringify([row.side, row.reply.id, link.canonical]))!;
    const prev = Math.max(...[...rounds.keys()].filter((round) => round < row.reply.round));
    link.switched =
      rounds.get(row.reply.round)!.size > 1 ||
      (prev > 0 && [...rounds.get(prev)!].some((s) => s !== link.request?.servedDigest));
  }
  return result;
}

function comparison(round: HistoryRound, left: IdentityLink | undefined, right: IdentityLink | undefined) {
  const a = round.A.answer?.reply,
    b = round.B.answer?.reply;
  if (round.A.conflict || round.B.conflict) return "conflict";
  if (!a || !b) return "missing";
  if (!round.A.backed || !round.B.backed) return "provenance";
  if (!left || !right || left.problem || right.problem) return "identity";
  if (
    left.switched ||
    right.switched ||
    left.request?.servedDigest !== right.request?.servedDigest ||
    left.canonical !== right.canonical
  )
    return "artifact";
  if (left.request?.adapter !== right.request?.adapter) return "adapter";
  if (left.instance?.after !== right.instance?.after) return "version";
  if (left.request?.settings !== right.request?.settings || !known(a.template) || a.template !== b.template)
    return "settings";
  if (round.context.status !== "aligned" || [a, b].some((r) => !r.context?.history && !r.context?.previous))
    return "history";
  if (a.mode === "unknown" || b.mode === "unknown" || a.mode === b.mode) return "mode";
}
export function constraintReport(
  plan: PortablePlan,
  rows: ScoredReply[],
  links: Map<ScoredReply, IdentityLink>,
  repairs: RepairKind[],
) {
  const history = assessHistory(plan, rows);
  const indices = new Map(rows.map((row, index) => [row, index]));
  function describe(round: HistoryRound, side: PortableSide) {
    const slot = round[side],
      row = slot.answer as ScoredReply | undefined;
    if (!row) return;
    const trial = repairTrial(plan, row, repairs);
    return { index: indices.get(row)!, row, identity: links.get(row), trial: trial.result.verdict, valid: slot.backed };
  }
  const pairs = history.tasks.flatMap(({ task, rounds, latest }) =>
    (rounds.length ? rounds : [latest]).map((round) => {
      const A = describe(round, "A"),
        B = describe(round, "B");
      const blocked = comparison(round, A?.identity, B?.identity);
      const required = task.draft.critical;
      const change = blocked ? "unverified" : A!.trial === B!.trial ? "same" : B!.trial === "pass" ? "gain" : "loss";
      const businessIssues = (row: ScoredReply) =>
        row.differences.some((f) => ["missing", "short", "long", "null", "type", "value"].includes(f));
      // A syntactically broken first result alone does not establish that the
      // business value was correct before. Distinguish exposed errors from new ones.
      const business = !blocked && B?.row.verdict === "fail" && !B.row.problem && businessIssues(B.row);
      const newError = business && (A?.row.verdict === "pass" || A?.trial === "pass");
      const regression = !blocked && ((A?.row.verdict === "pass" && B?.row.verdict === "fail") || change === "loss");
      const needs: PortableSide[] = !blocked
        ? []
        : blocked === "missing" || blocked === "provenance"
          ? (["A", "B"] as const).filter((s) => !round[s].backed || !round[s].answer?.reply.model)
          : ["A", "B"];
      return {
        A,
        B,
        task,
        round: round.round,
        blocked,
        required,
        change,
        regression,
        business,
        newError,
        exposed: business && !newError && !!A?.row.problem,
        veto: regression && required,
        needs,
      } as const;
    }),
  );
  return {
    pairs,
    veto: pairs.filter((p) => p.veto).length,
    unknown: pairs.filter((p) => p.blocked).length,
    gains: pairs.filter((p) => p.change === "gain").length,
    losses: pairs.filter((p) => p.change === "loss").length,
    newErrors: pairs.filter((p) => p.newError).length,
    business: pairs.filter((p) => p.business).length,
  };
}
