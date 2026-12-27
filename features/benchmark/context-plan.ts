import { normalizeContextWindow } from "@/lib/agent/metrics";
import { PERSONAL_LOCAL_OUTPUT_LIMIT } from "./contracts";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradeSettings } from "./upgrade-session";

type Pair<T> = [T, T];
type Input = number | null;
export type ContextDraft = {
  limits: Pair<string>;
  template: Pair<string>;
  margin: string;
  budget: string;
  counts: string;
};
export function emptyContext(): ContextDraft {
  return { limits: ["", ""], template: ["0", "0"], margin: "0", budget: "", counts: "" };
}
type Issue = "length" | "columns" | "position" | "duplicate" | "tokens" | "window" | "extra" | "budget" | "settings";
export type ContextIssue = { issue: Issue; line?: number; side?: number };
const limit = 10_000_000;
const integer = (s: string, min: number, max = limit) =>
  /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max ? Number(s) : null;

export function readCounts(text: string, n: number): { values: Pair<Input>[] } | ContextIssue {
  if (text.length > 64_000) return { issue: "length" };
  const values: Pair<Input>[] = Array.from({ length: n }, () => [null, null]);
  const seen = new Set<number>();
  const lines = text.split(/\r\n?|\n/);
  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    if (!raw.trim()) continue;
    const fields = raw.includes(",") ? raw.split(",") : raw.includes("\t") ? raw.split("\t") : raw.trim().split(/\s+/);
    if (fields.length !== 3) return { issue: "columns", line };
    const position = integer(fields[0], 1, n);
    if (position == null) return { issue: "position", line };
    if (seen.has(position)) return { issue: "duplicate", line };
    seen.add(position);
    for (const side of [0, 1]) {
      const value = fields[side + 1].trim();
      if (value === "?") continue;
      const count = integer(value, 1);
      if (count === null) return { issue: "tokens", line, side };
      values[position - 1][side] = count;
    }
  }
  return { values };
}

// Ordinals, never worksheet IDs, form the spreadsheet key. Only valid numeric
// cells or explicit unknowns are emitted, even when the source was a paste.
export function countSheet(counts: Pair<Input>[]) {
  return counts.map(([a, b], i) => [i + 1, a ?? "?", b ?? "?"].join("\t")).join("\n");
}

export function taskFootprint({ selected }: Pick<UpgradePlan, "selected">) {
  const encoder = new TextEncoder();
  const groups = new Map<string, number>();
  for (const row of selected) groups.set(row.sourceGroupId, (groups.get(row.sourceGroupId) ?? 0) + 1);
  return selected.map((row, i) => ({
    position: i + 1,
    bytes: encoder.encode(row.prompt).length,
    siblings: (groups.get(row.sourceGroupId) ?? 1) - 1,
    critical: row.critical,
    holdout: row.partition === "holdout",
    retest: !!row.regressionId,
  }));
}

export type Footprint = ReturnType<typeof taskFootprint>[number];
type Lane = { max: Input; overhead: number };
function capacity(count: Input, lane: Lane, requested: number, output: number, margin: number) {
  const ceiling = Math.min(requested, lane.max ?? requested);
  const input = count == null ? null : count + lane.overhead;
  const required = input == null ? null : input + output + margin;
  const remaining = required == null ? null : ceiling - required;
  // Every prompt takes at least one token. A missing count never confirms fit.
  const status =
    (remaining ?? ceiling - output - lane.overhead - margin - 1) < 0
      ? "over"
      : remaining == null || lane.max == null
        ? "unknown"
        : "fit";
  return {
    input,
    required,
    remaining,
    status,
    ceiling,
    maxOutput: input == null ? null : Math.max(0, ceiling - input - margin),
    serviceShort: lane.max != null && required != null && required > lane.max,
  } as const;
}

function assess(item: Footprint, pair: Pair<Input>, lanes: Pair<Lane>, window: number, output: number, margin: number) {
  const a = capacity(pair[0], lanes[0], window, output, margin);
  const b = capacity(pair[1], lanes[1], window, output, margin);
  const over = a.status === "over" || b.status === "over";
  const fit = a.status === "fit" && b.status === "fit";
  const slack = a.remaining == null || b.remaining == null ? null : Math.min(a.remaining, b.remaining);
  const cost = a.input == null || b.input == null ? null : a.input + b.input + 2 * output;
  return { ...item, a, b, over, fit, slack, cost };
}
export type WindowCheck = ReturnType<typeof assess>;

function scenario(rows: WindowCheck[], lanes: Pair<Lane>, window: number, output: number, margin: number) {
  const states = rows.map((row) =>
    assess(
      row,
      [
        row.a.input == null ? null : row.a.input - lanes[0].overhead,
        row.b.input == null ? null : row.b.input - lanes[1].overhead,
      ],
      lanes,
      window,
      output,
      margin,
    ),
  );
  return {
    window,
    fit: states.filter((r) => r.fit).length,
    over: states.filter((r) => r.over).length,
    recovered: states.filter((r, i) => r.fit && rows[i].over).length,
    lost: states.filter((r, i) => r.over && rows[i].fit).length,
    unsafeRequired: states.filter((r) => !r.fit && (r.critical || r.retest)).length,
  };
}
function total(rows: WindowCheck[], rounds: number, output: number) {
  const calls = rows.length * rounds * 2;
  const lanes = (["a", "b"] as const).map((side) => {
    const missing = rows.filter((row) => row[side].input == null).length;
    const known = rows.reduce((sum, row) => sum + (row[side].input ?? 0), 0) * rounds;
    return { missing, known };
  });
  const outputCap = calls * output;
  const counted = lanes[0].known + lanes[1].known + outputCap;
  const bounded = lanes.every((l) => !l.missing);
  return { calls, lanes, outputCap, counted, max: bounded ? counted : null };
}
export function checkContext(
  rows: Footprint[],
  rounds: number,
  settings: Pick<UpgradeSettings, "contextWindow" | "maxTokens">,
  draft: ContextDraft,
) {
  const { contextWindow, maxTokens } = settings;
  if (
    !Number.isSafeInteger(contextWindow) ||
    contextWindow < 512 ||
    contextWindow > 131072 ||
    !Number.isSafeInteger(maxTokens) ||
    maxTokens < 32 ||
    maxTokens >= contextWindow ||
    maxTokens > PERSONAL_LOCAL_OUTPUT_LIMIT
  )
    return { issue: "settings" } satisfies ContextIssue;
  const request = normalizeContextWindow(contextWindow);
  const count = readCounts(draft.counts, rows.length);
  if ("issue" in count) return count;
  const lanes: Pair<Lane> = [
    { max: null, overhead: 0 },
    { max: null, overhead: 0 },
  ];
  for (const [side, lane] of lanes.entries()) {
    const raw = draft.limits[side];
    lane.max = integer(raw, 1);
    if (raw.trim() && lane.max == null) return { issue: "window", side } satisfies ContextIssue;
    const extra = integer(draft.template[side], 0);
    if (extra == null) return { issue: "extra", side } satisfies ContextIssue;
    lane.overhead = extra;
  }
  const margin = integer(draft.margin, 0);
  if (margin == null) return { issue: "extra" } satisfies ContextIssue;
  const budget = integer(draft.budget, 1, Number.MAX_SAFE_INTEGER);
  if (draft.budget.trim() && budget == null) return { issue: "budget" } satisfies ContextIssue;
  const checks = rows.map((f, i) => assess(f, count.values[i], lanes, request, maxTokens, margin));
  const all = total(checks, rounds, maxTokens);
  const one = total(checks, 1, maxTokens);
  const required = total(
    checks.filter((x) => x.critical || x.retest),
    rounds,
    maxTokens,
  );
  const retest = total(
    checks.filter((x) => x.retest),
    rounds,
    maxTokens,
  );
  const measured = checks.flatMap((r) => [r.a, r.b]);
  const complete = checks.length > 0 && measured.every((r) => r.input != null);
  const caps = lanes.every((l) => l.max != null);
  const minimum = complete ? Math.max(1024, ...measured.map((r) => r.required!)) : null;
  const outputLimit =
    caps && complete
      ? Math.min(PERSONAL_LOCAL_OUTPUT_LIMIT, contextWindow - 1, ...measured.map((r) => r.maxOutput!))
      : null;
  const windows = Array.from(
    new Set([
      1024,
      2048,
      4096,
      8192,
      16384,
      32768,
      request,
      ...lanes.flatMap((l) => (l.max != null && l.max >= 1024 && l.max <= 32768 ? [l.max] : [])),
      ...(minimum != null && minimum <= 32768 ? [minimum] : []),
    ]),
  ).sort((a, b) => a - b);
  const curve = windows.map((w) => scenario(checks, lanes, w, maxTokens, margin));
  const tooExpensive = budget != null && all.counted > budget;
  const shared = caps ? Math.min(request, ...lanes.map((l) => l.max!)) : null;
  const mismatch = request !== contextWindow || (shared != null && shared !== request);
  const ready = checks.length > 0 && checks.every((r) => r.fit) && !tooExpensive && !mismatch;
  return {
    checks,
    request,
    all,
    one,
    required,
    retest,
    lanes,
    minimum,
    outputLimit,
    curve,
    values: count.values,
    budget,
    roundsAffordable: budget != null && one.max ? Math.min(10, Math.floor(budget / one.max)) : null,
    complete,
    caps,
    tooExpensive,
    ready,
    shared,
    mismatch,
    cannotExpand: minimum != null && (minimum > 32768 || measured.some((r) => r.serviceShort)),
  };
}

export type ContextAudit = Exclude<ReturnType<typeof checkContext>, ContextIssue>;
export type ContextFilter = "all" | "unresolved" | "over" | "unknown" | "asymmetric" | "critical" | "retest" | "holdout";
export type ContextOrder = "plan" | "bytes" | "slack" | "cost";

export function selectChecks(rows: WindowCheck[], filter: ContextFilter, order: ContextOrder) {
  const filtered = rows.filter((row) => {
    switch (filter) {
      case "unresolved":
        return !row.fit;
      case "over":
        return row.over;
      case "unknown":
        return !row.fit && !row.over;
      case "asymmetric":
        return row.a.status !== row.b.status;
      default:
        return filter === "all" || row[filter];
    }
  });
  if (order === "bytes") filtered.sort((a, b) => b.bytes - a.bytes);
  if (order === "slack") filtered.sort((a, b) => (a.slack ?? Infinity) - (b.slack ?? Infinity));
  if (order === "cost") filtered.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1));
  return filtered;
}

export type Sizing = { tasks: number; rounds: number; calls: number; cost: number; removedGroups: number };

// Keep execution order. Removing the end of a sampled worksheet must not split
// a source group, an original/translation pair, public material or a retest.
export function sizePlan(plan: UpgradePlan, audit: ContextAudit): Sizing[] {
  if (plan.input.budget.kind !== "calls" || audit.ready || plan.selected.length !== audit.checks.length) return [];
  const options: Sizing[] = [];
  const rows = plan.selected;
  const last = new Map<string, number>();
  let mandatory = 0;
  const index = new Map(rows.map(({ caseId }, i) => [caseId, i]));
  const until: number[] = [];
  for (const [i, row] of rows.entries()) {
    last.set(row.sourceGroupId, i);
    if (row.critical || row.regressionId) mandatory = i + 1;
    if (row.language?.translationOf) {
      const orig = index.get(row.language.translationOf);
      if (orig != null) {
        const start = Math.min(orig, i);
        until[start] = Math.max(until[start] ?? 0, orig, i);
      }
    }
  }
  if (rows.some((r) => r.choiceRule)) mandatory = rows.length;
  let end = 0;
  let cost = 0;
  const kept = new Set<string>();
  for (const [i, check] of audit.checks.entries()) {
    if (!check.fit || check.cost == null) break;
    const id = rows[i].sourceGroupId;
    kept.add(id);
    end = Math.max(end, last.get(id)!, until[i] ?? 0);
    cost += check.cost;
    if (i < end || i + 1 < mandatory) continue;
    const rounds = audit.budget == null ? plan.rounds : Math.min(plan.rounds, Math.floor(audit.budget / cost));
    if (!rounds) break;
    options.push({
      tasks: i + 1,
      rounds,
      calls: (i + 1) * rounds * 2,
      cost: cost * rounds,
      removedGroups: last.size - kept.size,
    });
  }
  const wide = options.at(-1);
  if (!wide || (wide.tasks === rows.length && wide.rounds === plan.rounds)) return [];
  const repeat = options.findLast((o) => o.rounds === options[0].rounds);
  return repeat && repeat !== wide ? [wide, repeat] : [wide];
}

export function sameSelection(plan: UpgradePlan, next: UpgradePlan, option: Sizing) {
  return (
    next.selected.length === option.tasks &&
    next.rounds === option.rounds &&
    next.totalCalls === option.calls &&
    plan.baselineId === next.baselineId &&
    plan.candidateId === next.candidateId &&
    next.selected.every((row, i) => {
      const old = plan.selected[i];
      return (
        row.caseId === old?.caseId &&
        row.prompt === old.prompt &&
        row.partition === old.partition &&
        row.critical === old.critical &&
        row.regressionId === old.regressionId &&
        row.sourceGroupId === old.sourceGroupId
      );
    })
  );
}

// Explicit allow list. Never include raw spreadsheet cells, IDs, text, service
// URLs, filenames, snippets, exact per-task counts or a timestamp.
export function contextSummary(a: ContextAudit) {
  return {
    schema: "studio.context-estimate.v1",
    basis: "manual",
    tasks: a.checks.length,
    fits: a.checks.filter((r) => r.fit).length,
    exceeds: a.checks.filter((r) => r.over).length,
    unknown: a.checks.filter((r) => !r.fit && !r.over).length,
    calls: a.all.calls,
    input: a.complete ? a.all.max! - a.all.outputCap : null,
    outputLimitTotal: a.all.outputCap,
    totalLimit: a.all.max,
    budgetExceeded: a.budget == null ? null : a.tooExpensive ? true : a.complete ? false : null,
    requestWindow: a.request,
    bothLimitsEntered: a.caps,
    windowMismatch: a.mismatch,
  };
}
