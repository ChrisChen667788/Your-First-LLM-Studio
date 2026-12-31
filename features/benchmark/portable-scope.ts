import { assessHistory } from "./portable-history";
import { repairKinds, repairTrial, type RepairKind } from "./portable-repair";
import { portableKey, portableTasks } from "./portable-sheet";
import { readLocalDocument } from "./personal-json-document";
import { parsePortableResponses, stagePortableResponses } from "./portable-responses";
import type { PortablePlan, PortableReply, PortableSide, PortableStage } from "./portable-types";
import type { ScoredReply } from "./portable-review";

export const scopeSides = ["A", "B"] as const;
export type ScopeBudget = Record<PortableSide, number[]> & { total: number };
export type Scope = ScopeBudget & {
  format: "studio.retest-scope.v1";
  issued: string;
  round: number;
  limit: number;
  kinds: RepairKind[];
  scope: string;
};
export function scopeReview(plan: PortablePlan, rows: ScoredReply[], kinds: readonly RepairKind[]) {
  const history = assessHistory(plan, rows);
  const original = { checked: 0, passed: 0 },
    possible = { checked: 0, passed: 0 };
  const tasks = history.tasks
    .map(({ task, latest, unresolved }) => {
      const sides = scopeSides.map((side) => {
        const slot = latest[side];
        const row = slot.answer as ScoredReply | undefined;
        if (slot.conflict) return "conflict" as const;
        if (!row || row.verdict === "pending") return "missing" as const;
        original.checked++;
        if (row.verdict === "pass") original.passed++;
        const result = repairTrial(plan, row, kinds).result;
        if (result.verdict !== "pending") {
          possible.checked++;
          if (result.verdict === "pass") possible.passed++;
        }
        if (row.verdict === "pass") return "pass" as const;
        if (result.verdict === "pass") return "fixed" as const;
        if (result.differences.some((d) => !["keys", "extra", "notation"].includes(d))) return "value" as const;
        return "format" as const;
      });
      const blocked = !["unknown", "comparable"].includes(latest.reason);
      const needed = blocked || sides.some((s) => s !== "pass" && s !== "fixed");
      return { line: task.line, critical: task.draft.critical, sides, needed, unresolved, reason: latest.reason };
    })
    .sort(
      (a, b) =>
        Number(b.critical && b.needed) - Number(a.critical && a.needed) ||
        Number(b.needed) - Number(a.needed) ||
        a.line - b.line,
    );
  return { tasks, original, possible };
}
export function makeBudget(plan: PortablePlan, selected: number[], side: "both" | PortableSide): ScopeBudget {
  const lines = plan.tasks.filter((t) => selected.includes(t.line)).map((t) => t.line);
  if (lines.length !== selected.length) throw Error("selection");
  const A = side === "B" ? [] : [...lines],
    B = side === "A" ? [] : [...lines];
  return { A, B, total: A.length + B.length };
}
const keys = ["format", "issued", "round", "limit", "kinds", "A", "B", "total", "scope"];
const iso = (s: string) => typeof s === "string" && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
function validate(plan: PortablePlan, s: Scope) {
  if (
    Object.keys(s).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(s, k)) ||
    s.format !== "studio.retest-scope.v1" ||
    !iso(s.issued) ||
    !Number.isSafeInteger(s.round) ||
    s.round < 1 ||
    s.round > 9999 ||
    !Number.isSafeInteger(s.limit) ||
    s.limit < 1 ||
    s.limit > plan.tasks.length * 2 ||
    !Array.isArray(s.kinds) ||
    !s.kinds.every((k) => repairKinds.includes(k)) ||
    new Set(s.kinds).size !== s.kinds.length ||
    !scopeSides.every(
      (side) =>
        Array.isArray(s[side]) &&
        s[side].every((line, i) => plan.tasks.some((t) => t.line === line) && (!i || line > s[side][i - 1])),
    ) ||
    (s.A.length > 0 && s.B.length > 0 && JSON.stringify(s.A) !== JSON.stringify(s.B)) ||
    s.total < 1 ||
    s.total > s.limit ||
    s.total !== s.A.length + s.B.length
  )
    throw Error("scope");
}
async function stamp(plan: PortablePlan, s: Scope) {
  // Local change detection. Possession of this file alone never authorizes a run.
  const raw = JSON.stringify([s.format, portableKey(plan), s.issued, s.round, s.limit, s.kinds, s.A, s.B]);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("");
}
export async function freezeScope(
  plan: PortablePlan,
  rows: ScoredReply[],
  budget: ScopeBudget,
  limit: number,
  kinds: RepairKind[],
  issued = new Date().toISOString(),
) {
  const round = 1 + Math.max(0, ...rows.map((r) => r.reply.round));
  const result: Scope = {
    format: "studio.retest-scope.v1",
    issued,
    round,
    limit,
    kinds: [...kinds],
    A: [...budget.A],
    B: [...budget.B],
    total: budget.total,
    scope: "",
  };
  validate(plan, result);
  result.scope = await stamp(plan, result);
  return result;
}
export async function readScope(plan: PortablePlan, text: string): Promise<Scope> {
  if (text.length > 4096) throw Error("size");
  const doc = readLocalDocument(text);
  if (!doc.root || doc.root.kind !== "object") throw Error("scope");
  const s: Scope = JSON.parse(text);
  validate(plan, s);
  // JSON.parse rounds some fractional indices to the nearest integer.
  for (const key of ["limit", "round", "total", "A", "B"]) {
    const node = doc.root.children.get(key)!;
    if (text.slice(node.start, node.end).replace(/\s/g, "") !== JSON.stringify(s[key as keyof Scope]))
      throw Error("integer");
  }
  if (typeof s.scope !== "string" || s.scope !== (await stamp(plan, s))) throw Error("scope");
  return s;
}

export function scopedBatches(plan: PortablePlan, budget: ScopeBudget, cap: number) {
  if (!Number.isSafeInteger(cap) || cap < 1 || cap > 12) throw Error("cap");
  const result: { side: PortableSide; lines: number[]; data: string; bytes: number }[] = [];
  for (const side of scopeSides) {
    const active = plan.tasks.filter((t) => budget[side].includes(t.line));
    if (active.length !== budget[side].length) throw Error("scope");
    for (let i = 0; i < active.length; i += cap) {
      const tasks = active.slice(i, i + cap);
      const data = portableTasks({ ...plan, tasks });
      result.push({ side, lines: tasks.map((t) => t.line), data, bytes: new TextEncoder().encode(data).length });
    }
  }
  return result;
}

export type ReturnIssue =
  "file" | "scope" | "outside" | "prompt" | "old" | "duplicate" | "filled" | "round" | "late" | "size";
export type ScopeReturn =
  | { issue: ReturnIssue; line: number; diff?: { expected: string; actual: string } }
  | { side: PortableSide; stage: PortableStage; manual: number[]; lines: number[] };
export function outstanding(plan: PortablePlan, s: Scope, rows: ScoredReply[]) {
  const pending = (side: PortableSide) =>
    s[side].filter((line) => !rows.some((r) => r.reply.retest === s.scope && r.side === side && r.original === line));
  const A = pending("A"),
    B = pending("B");
  return { A, B, total: A.length + B.length };
}

// Each return file is an atomic subset for exactly one side. Validate the
// entire envelope before exposing even one candidate to the original scorer.
export function reviewReturn(
  plan: PortablePlan,
  s: Scope,
  rows: ScoredReply[],
  raw: string,
  manualAssociations?: ReadonlySet<number>,
): ScopeReturn {
  if (raw.length > 262144 || new TextEncoder().encode(raw).length > 262144) return { issue: "size", line: 1 };
  const items = raw.replace(/\r?\n$/, "").split(/\r?\n/, 13);
  if (items.length > 12) return { issue: "size", line: 13 };
  const manual: number[] = [],
    lines: number[] = [],
    replies: PortableReply[] = [];
  let side: PortableSide | undefined;
  for (let i = 0; i < items.length; i++) {
    const line = i + 1,
      src = items[i];
    const root = readLocalDocument(src).root;
    if (!root || root.kind !== "object" || root.children.size !== 5) return { issue: "file", line };
    const get = (key: string) => root.children.get(key);
    const str = (key: string) => (get(key)?.kind === "string" ? get(key)?.value : undefined);
    const target = str("side"),
      body = get("reply");
    if (!body || body.kind !== "object" || !target || (target !== "A" && target !== "B") || (side && side !== target))
      return { issue: "file", line };
    side = target;
    if (str("scope") !== s.scope) return { issue: "scope", line };
    const task = plan.tasks.find((t) => t.id === str("custom_id"));
    if (!task || !s[side].includes(task.line)) return { issue: "outside", line };
    const associated = manualAssociations?.has(line);
    // Only the local mapping UI can submit an explicit unknown input. The
    // ordinary file importer still requires an exact, observed prompt.
    if (!(associated && get("prompt")?.kind === "null") && str("prompt") !== task.prompt)
      return { issue: "prompt", line, diff: { expected: task.prompt, actual: str("prompt") ?? "" } };
    try {
      const parsed = parsePortableResponses(src.slice(body.start, body.end));
      if (parsed.length !== 1 || parsed[0].choices.length !== 1) return { issue: "file", line };
      const { stage, ready } = stagePortableResponses(plan, parsed, { [parsed[0].info.line]: { id: task.id } });
      const reply = stage.replies[0];
      if (!ready || !reply || reply.id !== task.id || reply.state === "invalid") return { issue: "file", line };
      const declared =
        body.children.get("studio")?.children.has("round") ||
        body.children.get("metadata")?.children.get("studio")?.children.has("round");
      if ((declared || reply.round !== 1) && reply.round !== s.round) return { issue: "round", line };
      if (reply.at && Date.parse(reply.at) < Date.parse(s.issued)) return { issue: "old", line };
      if (reply.at && Date.parse(reply.at) > Date.now() + 60000) return { issue: "late", line };
      if (
        [...rows.map((r) => r.reply), ...replies].some(
          (r) =>
            (reply.responseId && reply.responseId === r.responseId) ||
            (reply.runId && r.runId === reply.runId && r.id === reply.id),
        )
      )
        return { issue: "duplicate", line };
      if (
        lines.includes(task.line) ||
        rows.some((r) => r.original === task.line && r.side === side && r.reply.round >= s.round)
      )
        return { issue: "filled", line };
      if (associated || !reply.runId || !reply.responseId || !reply.at || reply.cache !== "miss") manual.push(line);
      lines.push(task.line);
      replies.push({
        ...reply,
        round: s.round,
        line,
        retest: s.scope,
        ...(manualAssociations ? { association: associated ? ("manual" as const) : ("matched" as const) } : {}),
      });
    } catch {
      return { issue: "file", line };
    }
  }
  return side
    ? { side, manual, lines, stage: { replies, unmatched: 0, conflicts: 0, duplicates: 0 } }
    : { issue: "file", line: 1 };
}
