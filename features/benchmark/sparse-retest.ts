import { assessBatch, BatchError, pairBatch, type BatchAnalysis } from "./personal-json-batch";
import type { SwitchReplayResult } from "./switch-replay";

export const retestSides = ["baseline", "candidate"] as const;
export type RetestSide = (typeof retestSides)[number];
export const retestOrder = ["incomplete", "history", "unstable", "regressed", "repeated", "fixed", "held"] as const;
export type Outcome = (typeof retestOrder)[number];
type Prior = SwitchReplayResult["rows"][number];
type Reply = BatchAnalysis["rows"][number];
type Issue = { side: RetestSide; reason: "conflict" | "foreign" | "unreadable"; span: NonNullable<Reply["observed"]> };

export class RetestInputError extends BatchError {
  constructor(
    readonly side: RetestSide,
    cause: BatchError,
  ) {
    super(cause.code);
  }
}

function inspectSide(subset: string, text: string, side: RetestSide) {
  let data: BatchAnalysis;
  try {
    data = assessBatch(pairBatch(subset, text));
  } catch (err) {
    if (err instanceof BatchError) throw new RetestInputError(side, err);
    throw err;
  }
  const issues: Issue[] = [];
  const matched: Reply[] = [];
  for (const reply of data.rows) {
    if (reply.expected) matched.push(reply);
    else if (reply.observed)
      issues.push({
        side,
        span: reply.observed,
        reason: reply.state === "duplicate" ? "conflict" : reply.state === "extra" ? "foreign" : "unreadable",
      });
  }
  return { matched, issues, reviewed: data.counts.reviewed };
}

export function previewRetest(
  review: SwitchReplayResult,
  selection: readonly number[],
  baseline: string,
  candidate: string,
) {
  if (!review.canReuse) return null;
  const subset = review.subset(selection);
  if (!subset) return null;
  const selected = new Set(selection);
  const prior = review.rows.filter((r) => selected.has(r.line));
  if (prior.length !== selection.length) return null;
  const b = inspectSide(subset, baseline, "baseline");
  const c = inspectSide(subset, candidate, "candidate");
  return {
    rows: prior.map((before, i) => ({ before, baseline: b.matched[i], candidate: c.matched[i] })),
    issues: [...b.issues, ...c.issues],
    reviewed: { baseline: b.reviewed, candidate: c.reviewed },
    total: review.rows.length,
  };
}
export type RetestPreview = NonNullable<ReturnType<typeof previewRetest>>;

function grade(reply: Reply) {
  return reply.state === "graded" && reply.result?.base !== "pending" ? reply.result?.base : undefined;
}

function outcome(before: Prior, baseline: Reply, candidate: Reply): Outcome {
  const b = grade(baseline),
    c = grade(candidate);
  if (!b || !c) return "incomplete";
  const first = grade(before.sides.B),
    last = grade(before.sides.repeat),
    old = grade(before.sides.C);
  if (!first || !last || !old) return "history";
  if (first !== last || last !== b) return "unstable";
  if (old === "pass") return c === "pass" ? "held" : "regressed";
  return c === "pass" ? "fixed" : "repeated";
}

// Paths identify reported symptoms, not root causes. A change at the parent
// can hide a previously failing child, so an absent path is not a fix.
export function changedPaths(before: Reply, after: Reply) {
  if (!grade(before) || !grade(after)) return null;
  function failures(row: Reply) {
    return new Set(row.result!.rows.filter((r) => !r.base).map((r) => (r.expected ?? r.observed)!.path));
  }
  const was = failures(before),
    now = failures(after);
  return {
    both: [...was].filter((p) => now.has(p)),
    previous: [...was].filter((p) => !now.has(p)),
    current: [...now].filter((p) => !was.has(p)),
  };
}

export function confirmRetest(preview: RetestPreview) {
  if (preview.issues.length) return null;
  const groups = { incomplete: 0, history: 0, unstable: 0, regressed: 0, repeated: 0, fixed: 0, held: 0 };
  const rows = preview.rows.map(({ before, baseline, candidate }) => {
    const group = outcome(before, baseline, candidate);
    groups[group]++;
    return { line: before.line, group, before, baseline, candidate };
  });
  const pending = rows.filter((r) => r.group !== "held" && r.group !== "fixed").map((r) => r.line);
  const summary = {
    schema: "studio.sparse-retest-counts.v1",
    total: preview.total,
    selected: rows.length,
    reviewed: { baseline: preview.reviewed.baseline, candidate: preview.reviewed.candidate },
    groups,
    pending: pending.length,
    requests: 2 * pending.length,
    saved: 2 * (preview.total - pending.length),
  };
  return { rows, pending, summary };
}
export type RetestResult = NonNullable<ReturnType<typeof confirmRetest>>;
export function retestView(result: RetestResult, filter: Outcome | "all") {
  return result.rows
    .filter((r) => filter === "all" || r.group === filter)
    .sort((a, b) => retestOrder.indexOf(a.group) - retestOrder.indexOf(b.group) || a.line - b.line);
}
