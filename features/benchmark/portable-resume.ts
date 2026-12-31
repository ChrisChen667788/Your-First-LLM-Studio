import { waitRange } from "./portable-context";
import { assessHistory } from "./portable-history";
import { prepareIntake } from "./portable-intake";
import type { ReviewLine, mappingBasis } from "./portable-intake-map";
import { repairTrial } from "./portable-repair";
import type { ScoredReply } from "./portable-review";
import { outstanding, type Scope } from "./portable-scope";
import { portableTasks } from "./portable-sheet";
import type { PortablePlan, PortableSide } from "./portable-types";
import { taskLimit } from "./extraction-draft";
import { readLocalDocument } from "./personal-json-document";

type Basis = Awaited<ReturnType<typeof mappingBasis>>;
export type ResumeInput = {
  plan: PortablePlan;
  active: Scope;
  rows: ScoredReply[];
  side: PortableSide;
  lines: ReviewLine[];
  basis?: Basis;
};
export const actions = ["pair", "review", "infer", "inspect"] as const;
type Action = (typeof actions)[number];
type Reason =
  "ready" | "conflict" | "repair" | "grade" | "missing" | "failed" | "incomplete" | "old" | "repeat" | "invalid";
type Step = { action: Action; reason: Reason };

function material(input: ResumeInput, line: number, links: ReviewLine[]): Step | undefined {
  const { plan, active, rows, side } = input;
  if (!links.length) return;
  if (links.length > 1) return { action: "inspect", reason: "conflict" };
  const match = links[0];
  if (match.reason === "reply" || match.reason === "error")
    return { action: "infer", reason: match.reason === "reply" ? "missing" : "failed" };
  if (match.reason || !match.reply) return { action: "inspect", reason: "invalid" };
  const result = prepareIntake(plan, active, rows, side, [
    { line, reply: match.reply, prompt: match.prompt, manual: match.manual },
  ]);
  if ("issue" in result) return { action: "inspect", reason: "invalid" };
  const answer = result.stage.replies[0];
  if (answer.state !== "complete" || !answer.text.trim()) return { action: "infer", reason: "incomplete" };
  return { action: "pair", reason: "ready" };
}

// The scope is the ledger. Local answers and repair trials propose less work
// without clearing an outstanding return or turning a preview into a receipt.
export function recoveryBudget(input: ResumeInput) {
  const { plan, active, rows, side, lines } = input;
  const balance = outstanding(plan, active, rows);
  const prior = assessHistory(
    plan,
    rows.filter((r) => r.reply.round < active.round),
  );
  const counts = { pair: 0, review: 0, infer: 0, inspect: 0 };
  const tasks = balance[side].map((line) => {
    const history = prior.tasks.find((t) => t.task.line === line)!;
    // A newer round for the other side must not erase this side's old error.
    const slot = [...history.rounds].reverse().find((r) => r[side].entries.length)?.[side] ?? history.latest[side];
    const previous = slot.answer as ScoredReply | undefined;
    const old = previous?.verdict === "fail";
    const links = lines.filter((l) => l.target === line);
    function fromHistory(): Step {
      if (slot.conflict || slot.drift) return { action: "inspect", reason: "conflict" };
      if (!previous) return { action: "infer", reason: slot.entries.length ? "incomplete" : "missing" };
      if (previous.verdict === "pending") return { action: "review", reason: "grade" };
      if (old && repairTrial(plan, previous, active.kinds).outcome === "repaired")
        return { action: "review", reason: "repair" };
      return { action: "infer", reason: old ? "old" : "repeat" };
    }
    const local = material(input, line, links);
    const step = local ?? fromHistory();
    if (
      step.action === "infer" &&
      lines.some(
        (l) =>
          !l.target &&
          l.reason === "unbound" &&
          l.reply &&
          (l.prompt === undefined || l.prompt === history.task.prompt),
      )
    ) {
      // A still-unassigned answer could close this gap. Ask the operator
      // before suggesting a paid or expensive repeat for a guessed target.
      step.action = "inspect";
      step.reason = "invalid";
    }
    counts[step.action]++;
    // Only the same frozen response can support a local re-score estimate.
    // Never impute the price of a different candidate from the old model.
    const range = step.reason === "repair" ? waitRange(history, side) : undefined;
    const estimate = range?.clock === "request" && range.load === "serial" ? range : undefined;
    return {
      line,
      old,
      critical: history.task.draft.critical,
      ...step,
      estimate,
      key: links.length === 1 ? links[0].key : undefined,
      // Completed controls are not old mistakes. Restoring a checklist must
      // not reopen them or introduce tasks that were outside this round.
      restorable: previous?.verdict !== "pass" && !slot.conflict,
    };
  });
  tasks.sort(
    (a, b) =>
      Number(b.critical && b.old) - Number(a.critical && a.old) ||
      Number(b.critical) - Number(a.critical) ||
      Number(b.old) - Number(a.old) ||
      a.line - b.line,
  );
  const observed = active[side].flatMap((line) => {
    const receipts = rows.filter((r) => r.side === side && r.original === line && r.reply.retest === active.scope);
    const c = receipts[0]?.reply.context;
    return receipts.length === 1 &&
      c?.clock === "request" &&
      c.elapsedMs !== undefined &&
      Number.isFinite(c.elapsedMs) &&
      c.elapsedMs > 0
      ? [{ line, ms: c.elapsedMs }]
      : [];
  });
  return { tasks, balance, counts, observed, side, scope: active.scope };
}
type Budget = ReturnType<typeof recoveryBudget>;

export function priorise(budget: Budget, limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > budget.counts.infer) throw Error("limit");
  const ordered = budget.tasks.filter((t) => t.action === "infer").map((t) => t.line);
  return { now: ordered.slice(0, limit), later: ordered.slice(limit) };
}

export function retryPayload(input: ResumeInput, limit: number) {
  const { now } = priorise(recoveryBudget(input), limit);
  if (!now.length) throw Error("empty");
  return portableTasks({ ...input.plan, tasks: now.map((n) => input.plan.tasks.find((t) => t.line === n)!) });
}

const version = "studio.resume.v1";
export const resumeBytes = 16384;
type Link = { line: number; ref: string };
export type Ticket = { format: typeof version; scope: string; side: PortableSide; content: string; links: Link[] };
const digest = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
function allowedLinks(budget: Budget, basis: Basis) {
  const available = budget.tasks.filter((t) => t.restorable && t.key);
  return available.flatMap((task) => {
    const link = basis.inputs.find((r) => r.key === task.key);
    if (!link || !digest(link.ref) || basis.inputs.filter((r) => r.ref === link.ref).length !== 1) return [];
    return [{ line: task.line, ref: link.ref, key: link.key }];
  });
}

// Only share fingerprints and ordinal positions. No raw keys, filenames,
// decisions, model IDs, credentials or executable instructions.
export function makeTicket(budget: Budget, basis?: Basis) {
  if (!basis || !digest(basis.content) || !digest(budget.scope) || basis.scope !== budget.scope) return;
  const links = allowedLinks(budget, basis).map(({ line, ref }) => ({ line, ref }));
  if (!links.length) return;
  return JSON.stringify(
    { format: version, scope: budget.scope, side: budget.side, content: basis.content, links },
    null,
    2,
  );
}

export function readTicket(raw: string): Ticket {
  if (new TextEncoder().encode(raw).length > resumeBytes) throw Error("size");
  const { root } = readLocalDocument(raw);
  if (!root || root.kind !== "object") throw Error("ticket");
  const data = JSON.parse(raw);
  if (
    Object.keys(data).length !== 5 ||
    data.format !== version ||
    !digest(data.scope) ||
    !digest(data.content) ||
    !["A", "B"].includes(data.side) ||
    !Array.isArray(data.links) ||
    data.links.length < 1 ||
    data.links.length > taskLimit
  )
    throw Error("ticket");
  const used = new Set<number>(),
    refs = new Set<string>();
  for (const [i, entry] of data.links.entries()) {
    const token = root.children.get("links")?.children.get(String(i))?.children.get("line")?.token;
    if (
      !entry ||
      Object.keys(entry).length !== 2 ||
      !Number.isSafeInteger(entry.line) ||
      entry.line < 1 ||
      entry.line > taskLimit ||
      token !== String(entry.line) ||
      !digest(entry.ref) ||
      used.has(entry.line) ||
      refs.has(entry.ref)
    )
      throw Error("link");
    used.add(entry.line);
    refs.add(entry.ref);
  }
  return data;
}

export function resumeStatus(ticket: Ticket, budget: Budget, basis?: Basis) {
  const stop = (status: "scope" | "side" | "files" | "mismatch") =>
    ({ status, matched: [], missed: ticket.links.length }) as const;
  if (ticket.scope !== budget.scope) return stop("scope");
  if (ticket.side !== budget.side) return stop("side");
  if (!basis) return stop("files");
  if (ticket.content !== basis.content || basis.scope !== ticket.scope) return stop("mismatch");
  const current = allowedLinks(budget, basis);
  const matched = ticket.links.flatMap((item) => current.filter((r) => r.ref === item.ref && r.line === item.line));
  const missed = ticket.links.length - matched.length;
  return { status: !matched.length ? "none" : missed ? "partial" : "ready", matched, missed } as const;
}
