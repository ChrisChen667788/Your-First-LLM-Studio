import { assessHistory, type HistoryRound } from "./portable-history";
import type { PortablePlan, PortableSide } from "./portable-types";
import type { ScoredReply } from "./portable-review";

type Judgement = "verdict" | "strict";
type Pair = {
  line: number;
  critical: boolean;
  latest: HistoryRound;
  A?: ScoredReply;
  B?: ScoredReply;
};
type Outcome = "win" | "tie" | "loss" | "unknown";
type Decision = "switch" | "keep" | "insufficient";
type Why = "same" | "mixed" | "none" | "regression" | "required" | "threshold" | "below" | "missing" | "sensitive";
const methods = ["verdict", "strict"] as const;
const sides = ["A", "B"] as const;
const name = (model: string) => model.trim().normalize("NFKC").toLowerCase();

// Each row may individually be comparable while different tasks were actually
// run against different candidates. Never pool those into a single result.
function identity(pairs: Pair[]) {
  const models: Record<PortableSide, Set<string>> = { A: new Set(), B: new Set() };
  const templates = new Set<string>(),
    modes = new Set<string>();
  for (const { latest } of pairs)
    for (const side of sides) {
      for (const {
        observation: { reply },
      } of latest[side].entries) {
        if (reply.model) models[side].add(reply.model);
        if (reply.template) templates.add(reply.template);
        if (reply.mode !== "unknown") modes.add(reply.mode);
      }
    }
  if (models.A.size > 1 || models.B.size > 1 || templates.size > 1 || modes.size > 1) return "mixed";
  const [a] = models.A,
    [b] = models.B;
  if (a && b && name(a) === name(b)) return "same";
}

function outcome(item: Pair, method: Judgement): Outcome {
  const a = item.A?.[method],
    b = item.B?.[method];
  if (!item.latest.comparable || !a || !b || a === "pending" || b === "pending") return "unknown";
  return a === b ? "tie" : b === "pass" ? "win" : "loss";
}

function counts(pairs: Pair[], method: Judgement, exclude: boolean) {
  const c = { win: 0, tie: 0, loss: 0, unknown: 0, regressions: 0, requiredOpen: 0 };
  for (const pair of pairs) {
    const delta = exclude ? "unknown" : outcome(pair, method);
    c[delta]++;
    if (pair.critical) {
      if (delta === "loss") c.regressions++;
      if (delta === "unknown" || pair.B?.[method] !== "pass") c.requiredOpen++;
    }
  }
  const net = c.win - c.loss;
  return { ...c, covered: pairs.length - c.unknown, net, min: net - c.unknown, max: net + c.unknown };
}

type Counts = ReturnType<typeof counts>;
type Trial = { decision: Decision; why: Why };
function decide(c: Counts, n: number, threshold: number): Trial {
  if (!c.covered) return { decision: "insufficient", why: "none" };
  if (c.regressions) return { decision: "keep", why: "regression" };
  if (c.requiredOpen) return { decision: "insufficient", why: "required" };
  // Compare integer products. Rounding a display percentage must not change a decision.
  if (c.min * 100 >= n * threshold) return { decision: "switch", why: "threshold" };
  if (c.max * 100 < n * threshold) return { decision: "keep", why: "below" };
  return { decision: "insufficient", why: "missing" };
}
function trial(pairs: Pair[], threshold: number) {
  const blocked = identity(pairs);
  const evaluate = (method: Judgement) => {
    const score = counts(pairs, method, !!blocked);
    return { ...score, ...decide(score, pairs.length, threshold) };
  };
  const personal = evaluate("verdict"),
    strict = evaluate("strict");
  const sensitive = personal.decision !== strict.decision;
  const combined: Trial = blocked
    ? { decision: "insufficient", why: blocked }
    : personal.regressions || strict.regressions
      ? { decision: "keep", why: "regression" }
      : sensitive
        ? { decision: "insufficient", why: "sensitive" }
        : personal;
  return {
    decision: combined.decision,
    why: combined.why,
    personal,
    strict,
    sensitive,
    blocked,
    worst: Math.min(personal.min, strict.min),
    total: pairs.length,
  };
}

// Omit one task at a time without rewriting any round, scoring rule, provenance
// or linked history. Only changes between two decisive calls are reversals.
export function impactReview(plan: PortablePlan, rows: ScoredReply[], threshold = 1) {
  if (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > 100) throw Error("threshold");
  const history = assessHistory(plan, rows);
  const pairs: Pair[] = history.tasks.map(({ task, latest }) => ({
    line: task.line,
    critical: task.draft.critical,
    latest,
    A: latest.A.answer as ScoredReply | undefined,
    B: latest.B.answer as ScoredReply | undefined,
  }));
  const all = trial(pairs, threshold);
  const tasks = pairs.map((pair) => {
    const without = trial(
      pairs.filter((other) => other !== pair),
      threshold,
    );
    const changed = without.decision !== all.decision;
    const coverage = changed && (without.decision === "insufficient" || all.decision === "insufficient");
    const reversal = changed && !coverage;
    const pending = !!all.blocked || methods.some((method) => outcome(pair, method) === "unknown");
    const differs = !pending && sides.some((side) => pair[side]?.verdict !== pair[side]?.strict);
    const required = pair.critical && methods.some((method) => pair.B?.[method] !== "pass");
    return {
      ...pair,
      without: without.decision,
      reversal,
      coverage,
      pending,
      differs,
      required,
      key: changed || pending || differs || required,
      personal: all.blocked ? ("unknown" as const) : outcome(pair, "verdict"),
      strict: all.blocked ? ("unknown" as const) : outcome(pair, "strict"),
    };
  });
  const lines = tasks.filter((x) => x.key).map((x) => x.line);
  return { ...all, tasks, lines, threshold };
}

export function impactCounts(report: ReturnType<typeof impactReview>) {
  const values = (c: Counts) => ({
    win: c.win,
    tie: c.tie,
    loss: c.loss,
    unknown: c.unknown,
    regressions: c.regressions,
    requiredOpen: c.requiredOpen,
  });
  return JSON.stringify(
    {
      tasks: report.total,
      personal: values(report.personal),
      strict: values(report.strict),
      reversal: report.tasks.filter((t) => t.reversal).length,
      coverageChange: report.tasks.filter((t) => t.coverage).length,
      sensitivity: report.tasks.filter((t) => t.differs).length,
      key: report.lines.length,
    },
    null,
    2,
  );
}
