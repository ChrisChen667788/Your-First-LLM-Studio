import type { UpgradeSession } from "./upgrade-session";
import type { UpgradeCase } from "./upgrade-planner";
import type { ChangedField } from "./retest-history";

export const trailStops = ["root", "depth", "missing", "scope", "loop", "stale", "incomplete", "invalid"] as const;
export type TrailStop = (typeof trailStops)[number];
export const gaps = ["absent", "revised", "ambiguous", "blind", "conditions", "checkpoint", "unverified"] as const;
export type Gap = (typeof gaps)[number];
export type TrailCell = Gap | { pass: boolean[]; elapsed: (number | null)[]; baseline: number };
export type TrailColumn = {
  runs: number;
  // Anonymous configuration numbers are scoped to this response.
  model: number;
  changes: (ChangedField | "rounds" | "baseline" | "build")[];
  cells: TrailCell[];
};
export type Trail = { manifest: string; logId: string; stop: TrailStop; columns: TrailColumn[] };
export const patterns = ["again", "lost", "fixed", "failed", "steady", "unstable", "gap", "manual"] as const;
export type Pattern = (typeof patterns)[number];

export function evaluateCell(cell: TrailCell, deadline: number | null) {
  if (typeof cell === "string") return cell;
  const good = cell.pass.filter(Boolean).length;
  const timed = cell.elapsed.filter((n): n is number => n !== null);
  const known = cell.pass.every((ok, i) => !ok || cell.elapsed[i] !== null);
  const kept =
    deadline === null ? good : known ? cell.pass.filter((p, i) => p && cell.elapsed[i]! <= deadline).length : null;
  const state = kept === null ? "unknown" : kept === 0 ? "fail" : kept === cell.pass.length ? "pass" : "mixed";
  return {
    good,
    kept,
    total: cell.pass.length,
    baseline: cell.baseline,
    late:
      kept === null
        ? cell.pass.filter((ok, i) => ok && cell.elapsed[i] !== null && cell.elapsed[i]! > deadline!).length || null
        : good - kept,
    state,
    slowest: timed.length === cell.pass.length ? Math.max(...timed) : null,
  };
}
export type Point = ReturnType<typeof evaluateCell>;

function track(points: Point[]) {
  const states = points.map((p) => (typeof p === "string" ? p : p.state));
  if (states.includes("blind")) return "manual";
  if (states.some((s) => s !== "pass" && s !== "fail" && s !== "mixed") || states.length < 2) return "gap";
  if (states.includes("mixed")) return "unstable";
  const last = states.at(-1);
  if (states.every((s) => s === last)) return last === "pass" ? "steady" : "failed";
  if (last === "fail")
    return states[0] === "fail" || states.filter((s, i) => s === "pass" && states[i + 1] === "fail").length > 1
      ? "again"
      : "lost";
  return "fixed";
}

export function traceRows(trail: Trail, tasks: UpgradeCase[], start: number, deadline: number | null) {
  const selected = trail.columns.slice(start);
  return tasks.map((task, index) => {
    const cells = selected.map((col) => col.cells[index]);
    const points = cells.map((cell) => evaluateCell(cell, deadline));
    const now = points.at(-1)!;
    let streak = 0,
      flips = 0;
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      if (typeof p === "string" || p.state === "unknown" || p.state === "mixed") continue;
      if (typeof now !== "string" && i === points.length - 1 - streak && p.state === now.state) streak++;
      const before = points[i - 1];
      if (
        before &&
        typeof before !== "string" &&
        (before.state === "pass" || before.state === "fail") &&
        p.state !== before.state
      )
        flips++;
    }
    const raw = track(cells.map((cell) => evaluateCell(cell, null)));
    const pattern: Pattern = track(points);
    const risk =
      typeof now === "string"
        ? null
        : now.state === "unknown"
          ? now.late || now.good < now.total
            ? true
            : null
          : now.kept !== now.total;
    return {
      index,
      task,
      points,
      pattern,
      streak,
      flips,
      risk,
      deadlineChanged: raw !== pattern,
      source: (task.regressionId ? "old" : task.choiceRule ? "public" : "other") as "old" | "public" | "other",
      lostToBaseline: typeof now !== "string" && now.good < now.baseline,
      late: typeof now !== "string" ? now.late : null,
      worst: typeof now !== "string" ? now.slowest : null,
    };
  });
}
export type TrailRow = ReturnType<typeof traceRows>[number];
export const priorities = ["required", "changes", "slow"] as const;
export const scopes = ["all", "required", "old", "public", "other", "slower", "baseline", "changed", "risk"] as const;
export type Scope = (typeof scopes)[number];
export function filterRows(
  rows: TrailRow[],
  scope: Scope,
  pattern: Pattern | "all",
  sort: (typeof priorities)[number],
) {
  const riskOrder = (r: TrailRow) => (r.risk === true ? 0 : r.risk === null ? 1 : 2);
  return rows
    .filter(
      (row) =>
        (pattern === "all" || row.pattern === pattern) &&
        (scope === "all" ||
          row.source === scope ||
          (scope === "required" && row.task.critical) ||
          (scope === "slower" && !!row.late) ||
          (scope === "baseline" && row.lostToBaseline) ||
          (scope === "changed" && row.deadlineChanged) ||
          (scope === "risk" && row.risk === true)),
    )
    .sort((a, b) => {
      const primary =
        sort === "changes"
          ? b.flips - a.flips
          : sort === "slow"
            ? (b.worst ?? -1) - (a.worst ?? -1)
            : Number(b.task.critical) - Number(a.task.critical);
      return (
        primary ||
        riskOrder(a) - riskOrder(b) ||
        patterns.indexOf(a.pattern) - patterns.indexOf(b.pattern) ||
        a.index - b.index
      );
    });
}

// Cover unseen sources first, never silently displace a required risk with
// an optional task, and don't treat incomparable questions as failures.
export function shortlist(rows: TrailRow[], calls: number, rounds: number) {
  const chosen: TrailRow[] = [];
  const seen = new Set<string>();
  const misses = rows.filter((row) => row.risk === true);
  for (const required of [true, false]) {
    const candidates = misses.filter((row) => row.task.critical === required);
    const repeats: TrailRow[] = [];
    for (const row of candidates) {
      if (seen.has(row.task.sourceGroupId)) repeats.push(row);
      else {
        seen.add(row.task.sourceGroupId);
        chosen.push(row);
      }
    }
    chosen.push(...repeats);
  }
  const cost = 2 * rounds;
  const picked = chosen.slice(0, Math.floor(calls / cost));
  return {
    picked,
    used: picked.length * cost,
    remaining: calls - picked.length * cost,
    requiredShortage: Math.max(0, chosen.filter((row) => row.task.critical).length * cost - calls),
    cost: chosen.length * cost,
    sources: new Set(picked.map((x) => x.task.sourceGroupId)).size,
  };
}

export function trailSummary(rows: TrailRow[], runs: number, deadline: number | null) {
  return {
    schema: "first-llm-studio.switch-trail.v1",
    basis: "current-selected-tasks",
    runCount: runs,
    deadlineMs: deadline,
    tasks: rows.length,
    sources: new Set(rows.map((row) => row.task.sourceGroupId)).size,
    patterns: Object.fromEntries(patterns.map((k) => [k, rows.filter((r) => r.pattern === k).length])),
    requiredAtRisk: rows.filter((row) => row.risk && row.task.critical).length,
    changedByDeadline: rows.filter((row) => row.deadlineChanged).length,
    unknownCurrent: rows.filter((row) => row.risk === null).length,
  };
}

export function validTrail(data: Trail, session: UpgradeSession, logId: string, depth: number) {
  if (!data || !logId || !session.plan.manifestDigest) return false;
  const { columns } = data;
  return (
    data.manifest === session.plan.manifestDigest &&
    data.logId === logId &&
    trailStops.includes(data.stop) &&
    Array.isArray(columns) &&
    columns.length > 0 &&
    columns.length <= depth &&
    columns.every((col, i) => {
      if (!col) return false;
      const last = i === columns.length - 1;
      return (
        Number.isInteger(col.runs) &&
        col.runs >= 1 &&
        col.runs <= 10 &&
        Number.isInteger(col.model) &&
        col.model >= 1 &&
        col.model <= columns.length &&
        Array.isArray(col.changes) &&
        col.changes.every((key) =>
          ["contextWindow", "maxTokens", "changeKind", "thinkingMode", "baseline", "rounds", "build"].includes(key),
        ) &&
        col.changes.includes("rounds") === (col.runs !== session.plan.rounds) &&
        (!last || (!col.changes.length && col.model === 1 && col.runs === session.plan.rounds)) &&
        Array.isArray(col.cells) &&
        col.cells.length === session.plan.selected.length &&
        col.cells.every((cell, index) => {
          const task = session.plan.selected[index];
          if (!task.jsonRule && !task.choiceRule) return cell === "blind";
          return typeof cell === "string"
            ? [
                "ambiguous",
                ...(last ? [] : ["absent", "revised"]),
                ...(col.changes.length ? ["conditions"] : ["checkpoint", "unverified"]),
              ].includes(cell)
            : !col.changes.length &&
                Array.isArray(cell?.elapsed) &&
                cell.elapsed.length === col.runs &&
                cell.elapsed.every((x) => x === null || (Number.isFinite(x) && x >= 0)) &&
                Array.isArray(cell.pass) &&
                cell.pass.length === col.runs &&
                cell.pass.every((x) => typeof x === "boolean") &&
                Number.isInteger(cell.baseline) &&
                cell.baseline >= 0 &&
                cell.baseline <= col.runs;
        })
      );
    })
  );
}

// A filtered review queue isn't a runnable worksheet. Calculate the floor
// for preserving mandatory tasks and translation partners against the full
// current selection, not just the visible misses.
export function replayFloor(tasks: UpgradeCase[], picked: TrailRow[], rounds: number) {
  const publicSet = tasks.some((r) => r.choiceRule) && tasks.every((r) => r.choiceRule || r.regressionId);
  const families = new Set(
    tasks
      .filter((row) => row.critical || row.regressionId || publicSet)
      .map((r) => r.language?.translationOf ?? r.caseId),
  );
  for (const row of picked) families.add(row.task.language?.translationOf ?? row.task.caseId);
  const needed = tasks.filter((row) => families.has(row.language?.translationOf ?? row.caseId));
  return needed.length * 2 * rounds;
}
