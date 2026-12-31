import { comparePaths, contextIndex, type LocalPath } from "./portable-context";
import type { PortableObservation, PortablePlan, PortableReply, PortableSide } from "./portable-types";

export type HistoryEntry = {
  observation: PortableObservation;
  duplicate: boolean;
  conflict: boolean;
  sameText: boolean;
};
export type HistorySlot = {
  path: LocalPath;
  entries: HistoryEntry[];
  answer?: PortableObservation;
  drift: boolean;
  conflict: boolean;
  backed: boolean;
};
export type HistoryRound = {
  round: number;
  A: HistorySlot;
  B: HistorySlot;
  comparable: boolean;
  context: ReturnType<typeof comparePaths>;
  reason: ReturnType<typeof comparison>;
};

const sides = ["A", "B"] as const;
const active = (s?: string) => !!s?.trim();
const graded = ({ reply, verdict }: PortableObservation) =>
  reply.state === "complete" && !!reply.text.trim() && verdict !== "pending";

function compatible(a: PortableReply, b: PortableReply) {
  return (
    a.model === b.model &&
    a.template === b.template &&
    a.mode === b.mode &&
    a.cache === b.cache &&
    a.state === b.state &&
    JSON.stringify(a.context) === JSON.stringify(b.context) &&
    a.text === b.text
  );
}

// A response ID belongs to a single reply. A run ID may legitimately span
// several tasks. Do not let a re-labelled round count the same reply again.
function identify(entries: HistoryEntry[]) {
  const claims = new Map<string, HistoryEntry[]>();
  const texts = new Map<string, Set<string>>();
  for (const entry of entries) {
    const { side, reply: r } = entry.observation;
    if (r.text) {
      const key = JSON.stringify([r.id, side]);
      const seen = texts.get(key) ?? new Set<string>();
      entry.sameText = seen.has(r.text);
      seen.add(r.text);
      texts.set(key, seen);
    }
    const keys: string[] = [];
    if (active(r.responseId)) keys.push(JSON.stringify(["reply", r.responseId]));
    if (active(r.runId)) keys.push(JSON.stringify(["run", r.id, r.runId]));
    // Missing provenance never creates an independent run. Within one
    // round, also collapse repeated anonymous imports of the same answer.
    if (!keys.length) keys.push(JSON.stringify(["anonymous", r.id, side, r.round, r.state, r.text]));
    for (const key of keys) {
      const group = claims.get(key);
      if (group) group.push(entry);
      else claims.set(key, [entry]);
    }
  }
  for (const group of claims.values()) {
    if (group.length === 1) continue;
    const { side, reply, verdict } = group[0].observation;
    const conflict = group.some(
      ({ observation: o }) =>
        o.side !== side || o.reply.id !== reply.id || !compatible(o.reply, reply) || o.verdict !== verdict,
    );
    if (conflict) for (const item of group) item.conflict = true;
    else for (const item of group.slice(1)) item.duplicate = true;
  }
}

type Settings = Partial<Pick<PortableReply, "model" | "template" | "mode">>;
function slot(entries: HistoryEntry[], baseline: Settings): HistorySlot {
  let drift = false;
  for (const {
    observation: { reply: r },
  } of entries) {
    for (const key of ["model", "template", "mode"] as const) {
      const value = r[key];
      if (!active(value) || (key === "mode" && value === "unknown")) continue;
      if (baseline[key] !== undefined && baseline[key] !== value) drift = true;
      else Object.assign(baseline, { [key]: value });
    }
  }
  const finished = entries.filter((e) => graded(e.observation));
  const usable = finished.filter((e) => !e.duplicate);
  // A new, completed attempt fills an interrupted slot. Two different
  // complete responses under a single round/side are ambiguous.
  if (
    finished.some(
      ({ observation: o }) =>
        !compatible(finished[0].observation.reply, o.reply) ||
        finished[0].observation.reply.runId !== o.reply.runId ||
        finished[0].observation.reply.responseId !== o.reply.responseId ||
        finished[0].observation.verdict !== o.verdict,
    )
  ) {
    for (const e of finished) e.conflict = true;
  }
  const conflict = entries.some((e) => e.conflict);
  // A personal rule may require manual review even when the independent
  // strict checker can score the text. Keep a single such original answer
  // for that denominator, never for recovered or comparable coverage.
  const pending = entries.filter(
    (e) => !e.duplicate && e.observation.reply.state === "complete" && !!e.observation.reply.text.trim(),
  );
  const answer = conflict
    ? undefined
    : (usable[0]?.observation ?? (pending.length === 1 ? pending[0].observation : undefined));
  const backed =
    !!answer &&
    graded(answer) &&
    // Manual scope association is not a fresh run when its timestamp is absent.
    answer.reply.association !== "manual" &&
    answer.reply.association !== "paired" &&
    (!answer.reply.retest || active(answer.reply.at)) &&
    answer.reply.cache === "miss" &&
    active(answer.reply.responseId) &&
    active(answer.reply.runId);
  return { entries, answer, drift, conflict, backed, path: { messages: [], linked: false, rounds: [] } };
}

function comparison(a: HistorySlot, b: HistorySlot, context: ReturnType<typeof comparePaths>) {
  if (a.conflict || b.conflict) return "conflict";
  if (a.drift || b.drift) return "drift";
  if (!a.answer || !b.answer || !graded(a.answer) || !graded(b.answer)) return "missing";
  if (context.status !== "aligned") return "history";
  const left = a.answer.reply,
    right = b.answer.reply;
  if (left.mode !== "unknown" && right.mode !== "unknown" && left.mode !== right.mode) return "mode";
  if (active(left.template) && active(right.template) && left.template !== right.template) return "template";
  if (left.cache === "hit" || right.cache === "hit") return "cache";
  if (
    !a.backed ||
    !b.backed ||
    left.mode === "unknown" ||
    right.mode === "unknown" ||
    !active(left.template) ||
    !active(right.template) ||
    !active(left.model) ||
    !active(right.model)
  )
    return "unknown";
  return "comparable";
}

function timeline(entries: HistoryEntry[], resolve: ReturnType<typeof contextIndex>) {
  const groups = new Map<number, Record<PortableSide, HistoryEntry[]>>();
  for (const entry of entries) {
    const {
      side,
      reply: { round },
    } = entry.observation;
    if (!groups.has(round)) groups.set(round, { A: [], B: [] });
    groups.get(round)![side].push(entry);
  }
  const baseline: Record<PortableSide, Settings> = { A: {}, B: {} };
  function build(round: number): HistoryRound {
    const group = groups.get(round);
    const A = slot(group?.A ?? [], baseline.A),
      B = slot(group?.B ?? [], baseline.B);
    A.path = resolve(A, "A");
    B.path = resolve(B, "B");
    const context = comparePaths(A.path, B.path);
    const reason = comparison(A, B, context);
    return { round, A, B, reason, context, comparable: reason === "comparable" };
  }
  const rounds = [...groups.keys()].map(build);
  const latest = rounds.at(-1) ?? build(1);
  // Imported answers without run metadata can pass their personal checks.
  // They never count as evidence for the independent paired coverage.
  const unresolved =
    (latest.reason !== "comparable" && latest.reason !== "unknown") ||
    latest.A.answer?.verdict !== "pass" ||
    latest.B.answer?.verdict !== "pass";
  return { rounds, latest, unresolved };
}

export function assessHistory(plan: PortablePlan, rows: readonly PortableObservation[]) {
  const byTask = new Map<string, HistoryEntry[]>();
  for (const task of plan.tasks) byTask.set(task.id, []);
  const entries: HistoryEntry[] = [];
  for (const observation of rows) {
    const { id, round } = observation.reply;
    if (byTask.has(id) && Number.isSafeInteger(round) && round >= 1 && round <= 9999)
      entries.push({ observation, duplicate: false, conflict: false, sameText: false });
  }
  // Supplied round numbers, never upload order or service timestamps,
  // determine the comparison. Within one round keep the import order.
  entries.sort((a, b) => a.observation.reply.round - b.observation.reply.round);
  identify(entries);
  for (const entry of entries) byTask.get(entry.observation.reply.id)!.push(entry);
  const resolve = contextIndex(plan, entries);
  const tasks = plan.tasks.map((task) => ({ task, ...timeline(byTask.get(task.id)!, resolve) }));
  const rounds = tasks.flatMap((t) => t.rounds);
  const unresolved = tasks.filter((t) => t.unresolved).map((t) => t.task.id);
  const slots = rounds.flatMap((r) => sides.map((s) => r[s]));
  const counts = {
    tasks: tasks.length,
    observations: entries.length,
    ignored: rows.length - entries.length,
    rounds: rounds.length,
    duplicates: entries.filter((e) => e.duplicate && !e.conflict).length,
    conflicts: entries.filter((e) => e.conflict).length,
    cached: entries.filter((e) => e.observation.reply.cache === "hit").length,
    misses: entries.filter((e) => e.observation.reply.cache === "miss").length,
    unknown: entries.filter((e) => e.observation.reply.cache === "unknown").length,
    sameText: entries.filter((e) => e.sameText && !e.duplicate && !e.conflict).length,
    backed: slots.filter((s) => s.backed).length,
    comparable: rounds.filter((r) => r.comparable).length,
    covered: tasks.filter((t) => t.rounds.some((r) => r.comparable)).length,
    repeated: tasks.filter((t) => t.rounds.filter((r) => r.comparable).length >= 2).length,
    drift: rounds.filter((r) => r.A.drift || r.B.drift).length,
    unresolved: unresolved.length,
  };
  return { tasks, unresolved, counts };
}

export type History = ReturnType<typeof assessHistory>;
export const budgetModes = ["gaps", "A", "B", "both", "all"] as const;
export type BudgetMode = (typeof budgetModes)[number];

export function historyBudget(history: History, mode: BudgetMode) {
  function requests(side: PortableSide) {
    return history.tasks
      .filter((t) => {
        if (mode === "all") return true;
        if (mode === "both") return t.unresolved;
        // Conflicting receipts or changed settings require a new comparison.
        // They cannot be repaired by attaching another answer to this slot.
        const answer = t.latest[side].answer;
        return (mode === "gaps" || mode === side) && (!answer || !graded(answer)) && t.latest.reason === "missing";
      })
      .map((t) => t.task.line);
  }
  const A = requests("A"),
    B = requests("B");
  return { A, B, total: A.length + B.length };
}
