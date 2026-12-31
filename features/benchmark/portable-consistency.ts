import { assessHistory, type HistorySlot } from "./portable-history";
import { comparePaths, type LocalPath } from "./portable-context";
import { compareDocuments } from "./personal-json-check";
import { readLocalDocument } from "./personal-json-document";
import type { PortableObservation, PortablePlan, PortableSide } from "./portable-types";

type Drift = "flip" | "layout" | "value" | "unparsed";
type Change = { from: number; to: number; kind: Drift };
type Group = { model: string; template: string; mode: string; history: number; rounds: number[]; changes: Change[] };
type Exclusions = {
  manual: number;
  cached: number;
  incomplete: number;
  unknown: number;
  conflict: number;
  duplicates: number;
};

function exclusion(slot: HistorySlot): keyof Exclusions | undefined {
  const { answer, entries } = slot;
  if (slot.conflict) return "conflict";
  if (!answer && entries.length && entries.every((e) => e.duplicate)) return "duplicates";
  if (!answer || answer.verdict === "pending" || answer.reply.state !== "complete") return "incomplete";
  const reply = answer.reply;
  if (reply.association === "manual" || reply.association === "paired") return "manual";
  if (reply.cache === "hit" || (reply.context?.cached ?? 0) > 0) return "cached";
  if (!slot.backed || slot.path.issue || !reply.model?.trim() || !reply.template?.trim() || reply.mode === "unknown")
    return "unknown";
}

// Personal verdicts are authoritative. For equal scores compare parsed values
// without rounding long decimals or accepting ambiguous duplicate fields.
function change(a: PortableObservation, b: PortableObservation): Drift | undefined {
  if (a.verdict !== b.verdict) return "flip";
  if (a.reply.text === b.reply.text) return;
  const before = readLocalDocument(a.reply.text).root;
  const after = readLocalDocument(b.reply.text).root;
  if (!before || !after) return "unparsed";
  return compareDocuments(before, after).every((c) => ["match", "keys", "notation"].includes(c.issue))
    ? "layout"
    : "value";
}

function sideReport(slots: HistorySlot[]) {
  const excluded: Exclusions = { manual: 0, cached: 0, incomplete: 0, unknown: 0, conflict: 0, duplicates: 0 };
  const contexts: LocalPath[] = [];
  const groups: Group[] = [];
  const byConfig = new Map<string, { group: Group; last: PortableObservation }>();
  for (const slot of slots) {
    const reason = exclusion(slot);
    if (reason) {
      excluded[reason]++;
      continue;
    }
    const next = slot.answer!;
    const { model, template, mode, round } = next.reply;
    const found = contexts.findIndex((path) => comparePaths(path, slot.path).status === "aligned");
    const history = found < 0 ? contexts.push(slot.path) : found + 1;
    const key = JSON.stringify([model, template, mode, history]);
    const prev = byConfig.get(key);
    if (!prev) {
      const group: Group = { model: model!, template: template!, mode, history, rounds: [round], changes: [] };
      groups.push(group);
      byConfig.set(key, { group, last: next });
      continue;
    }
    const kind = change(prev.last, next);
    if (kind) prev.group.changes.push({ kind, from: prev.last.reply.round, to: round });
    prev.group.rounds.push(round);
    prev.last = next;
  }
  const independent = groups.reduce((n, g) => n + g.rounds.length, 0);
  const changes = groups.flatMap((g) => g.changes).sort((a, b) => a.to - b.to);
  const unstable = changes.some((c) => c.kind !== "layout");
  const status: "unstable" | "insufficient" | "layout" | "same" = unstable
    ? "unstable"
    : independent !== slots.length || groups.length !== 1 || independent < 2
      ? "insufficient"
      : changes.length
        ? "layout"
        : "same";
  return { groups, independent, excluded, changes, status };
}

export function consistencyReport(plan: PortablePlan, rows: readonly PortableObservation[]) {
  const history = assessHistory(plan, rows);
  const tasks = history.tasks.map(({ task, rounds }) => {
    const A = sideReport(rounds.map((r) => r.A));
    const B = sideReport(rounds.map((r) => r.B));
    const unstable = A.status === "unstable" || B.status === "unstable";
    return { line: task.line, critical: task.draft.critical, A, B, unstable };
  });
  const picks = tasks
    .filter((t) => t.unstable)
    .sort((a, b) => Number(b.critical) - Number(a.critical) || a.line - b.line)
    .map((t) => t.line);
  const count = (side: PortableSide) => {
    const changes = tasks.flatMap((t) => t[side].changes);
    return {
      independent: tasks.reduce((n, t) => n + t[side].independent, 0),
      repeatedGroups: tasks.flatMap((t) => t[side].groups).filter((g) => g.rounds.length >= 2).length,
      flips: changes.filter((c) => c.kind === "flip").length,
      layout: changes.filter((c) => c.kind === "layout").length,
      values: changes.filter((c) => c.kind === "value").length,
      unparsed: changes.filter((c) => c.kind === "unparsed").length,
    };
  };
  const summary = {
    format: "studio.consistency.v1",
    tasks: tasks.length,
    unstable: picks.length,
    A: count("A"),
    B: count("B"),
  };
  return { tasks, picks, summary, raw: JSON.stringify(summary, null, 2) };
}
