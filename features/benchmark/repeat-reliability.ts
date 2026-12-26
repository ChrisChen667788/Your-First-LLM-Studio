import type { UpgradeDecisionRow, UpgradePair } from "./upgrade-report";
import { outputAvailable } from "./upgrade-report";
import { materialKind } from "./upgrade-score-breakdown";

type Point = {
  id: string;
  round: number;
  baseline: boolean;
  candidate: boolean;
  valid: boolean;
  latency: number | null;
};
type Task = {
  ordinal: number;
  caseId: string;
  prompt: string;
  critical: boolean;
  source: string;
  material: ReturnType<typeof materialKind>;
  points: Point[];
  invalid: boolean;
  protocol: string;
};
const sides = ["baseline", "candidate"] as const;
type Side = (typeof sides)[number];

// Fraction of all size-k subsets, sampled without replacement. No assumption
// of independent reruns or extrapolation beyond the observed rounds.
function allOf(n: number, hits: number, k: number) {
  let fraction = 1;
  for (let i = 0; i < k; i++) fraction *= (hits - i) / (n - i);
  return fraction;
}
export function observedSubsets(n: number, passes: number, k: number) {
  if (![n, passes, k].every(Number.isInteger) || k < 1 || n < k || n > 10 || passes < 0 || passes > n)
    throw new RangeError("Invalid repeat counts");
  return { all: allOf(n, passes, k), any: 1 - allOf(n, n - passes, k) };
}

export function repeatTasks(rows: UpgradeDecisionRow[], pairs: ReadonlyMap<string, UpgradePair>, runs: number) {
  if (!Number.isInteger(runs) || runs < 2 || runs > 10) return [];
  const groups = new Map<string, Task>();
  for (const row of rows) {
    const p = pairs.get(row.pairId);
    // A preference is not a pass. Old failures have their own per-round history.
    if (!p || p.preference || p.regressionId) continue;
    // Older archives may have internally consistent pairs but different
    // graders or generation settings from one repetition to the next.
    const protocol = JSON.stringify(sides.map(side => {
      const answer = p[side], grade = answer?.evaluation;
      return [grade?.evaluatorId, grade?.evaluatorVersion, grade?.configId, answer?.outputBudgetTokens,
        answer?.runtimeEvidence?.actualModel, answer?.runtimeEvidence?.actualArtifactRevision,
        answer?.runtimeEvidence?.actualQuantization, answer?.runtimeEvidence?.effectiveContextWindow,
        answer?.runtimeEvidence?.effectiveThinkingMode];
    }));
    let task = groups.get(p.caseId);
    if (!task) {
      task = {
        ordinal: groups.size + 1,
        caseId: p.caseId,
        prompt: p.prompt,
        source: p.sourceGroupId,
        material: materialKind(p),
        critical: p.critical,
        points: [],
        invalid: false, protocol,
      };
      groups.set(p.caseId, task);
    }
    const baseline = row.outcome === "tied" || row.outcome === "regressed";
    const candidate = row.outcome === "tied" || row.outcome === "improved";
    if (
      task.protocol !== protocol || task.material !== materialKind(p) ||
      task.source !== p.sourceGroupId ||
      task.prompt !== p.prompt ||
      row.caseId !== p.caseId ||
      row.sourceGroupId !== p.sourceGroupId ||
      row.round !== p.round ||
      task.points.some((q) => q.round === p.round) ||
      p.round < 1 ||
      p.round > runs ||
      !Number.isInteger(p.round)
    )
      task.invalid = true;
    const valid =
      row.outcome !== "unknown" &&
      !row.human &&
      p.sameCase &&
      p.baselineVerified &&
      p.candidateVerified &&
      !p.problems.length &&
      !p.baseline?.resumedFromCheckpoint && !p.candidate?.resumedFromCheckpoint &&
      outputAvailable(p.baseline) &&
      outputAvailable(p.candidate) &&
      p.baseline?.passed === baseline &&
      p.candidate?.passed === candidate;
    task.points.push({ id: p.id, round: p.round, baseline, candidate, valid, latency: row.latencyDeltaMs });
  }
  return Array.from(groups.values(), (task) => {
    const points = task.points.sort((a, b) => a.round - b.round);
    const complete = !task.invalid && points.length === runs && points.every((q) => q.valid);
    function observations(side: Side) {
      const passes = points.filter((q) => q.valid && q[side]).length;
      const texts = new Set(points.filter((q) => q.valid).map((q) => pairs.get(q.id)![side]!.outputText));
      return { passes, varied: complete && passes > 0 && passes < runs, texts: complete ? texts.size : null };
    }
    const a = observations("baseline"),
      b = observations("candidate");
    const improved = points.find((q) => q.valid && !q.baseline && q.candidate);
    const regression = points.find((q) => q.valid && q.baseline && !q.candidate);
    // Compare latency only on pairs that both models actually passed.
    const latency = complete
      ? points
          .filter((q) => q.baseline && q.candidate && q.latency !== null)
          .map((q) => q.latency as number)
          .sort((x, y) => x - y)
      : [];
    return {
      ...task,
      complete,
      baseline: a,
      candidate: b,
      regression: complete ? regression?.id : undefined,
      reversal: complete && !!improved && !!regression,
      slowerAndFaster: latency.length > 1 && latency[0] < 0 && latency[latency.length - 1] > 0,
      latency,
      runs,
    };
  });
}

export type RepeatTask = ReturnType<typeof repeatTasks>[number];
export function summarizeRepeats(items: RepeatTask[], k: number) {
  const complete = items.filter((t) => t.complete);
  const sources = new Set(complete.map((t) => t.source).filter((s) => s && s !== "legacy:unassigned"));
  const estimates = sides.map((side) => {
    let all = 0,
      any = 0,
      perfect = 0,
      variable = 0;
    for (const t of complete) {
      const sample = observedSubsets(t.runs, t[side].passes, k);
      all += sample.all;
      any += sample.any;
      perfect += Number(t[side].passes === t.runs);
      variable += Number(t[side].varied);
    }
    return {
      side,
      perfect,
      variable,
      all: complete.length ? all / complete.length : null,
      any: complete.length ? any / complete.length : null,
    };
  });
  return {
    estimates,
    sources: sources.size,
    complete: complete.length,
    missing: items.length - complete.length,
    critical: complete.filter((t) => t.critical && t.candidate.passes < t.runs).length,
    gained: complete.filter((t) => t.baseline.passes < t.runs && t.candidate.passes === t.runs).length,
    lost: complete.filter((t) => t.baseline.passes === t.runs && t.candidate.passes < t.runs).length,
  };
}
