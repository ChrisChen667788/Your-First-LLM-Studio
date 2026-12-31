import {
  evaluatePersonalJson, normalizePersonalJsonRule, replayPersonalJson11,
  PERSONAL_JSON_EVALUATOR_VERSION as current,
} from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkResult, AgentBenchmarkSample, PersonalJsonCheck, PersonalJsonRule } from "@/lib/agent/types";
import {
  conditionProblems, conflictsWithPlan, observedAsRequested, outputAvailable, type UpgradePair, type UpgradeReportInput,
} from "./upgrade-report";
import { lengthMismatch } from "./private-length";

const archive = "1.1";
type Gap = "plan" | "answer" | "identity" | "version" | "conflict" | "manual";
type Change = { path: string; amount: boolean; before?: string; after?: string; expected: string };
type Grade = { issue?: never; original: boolean; replay: boolean; version: string; changes: Change[] }
  | { issue: Gap };
export type GradeImpact = {
  id: string; task: number; round: number; critical: boolean;
  grades: [Grade, Grade]; flipped: boolean; fieldsOnly: boolean; pending: boolean; shift: boolean; incomparable: boolean;
};
export const gradeScopes = ["flipped", "fieldsOnly", "pending", "shift", "all"] as const;
export type GradeScope = typeof gradeScopes[number];

export function hasGradeMigration({ log }: UpgradeReportInput) {
  return log.results.some(group => group.samples.some(({ evaluation: e }) =>
    e?.evaluatorId === "personal-json" && e.evaluatorVersion !== current));
}

function sameChecks(a: PersonalJsonCheck[], b?: PersonalJsonCheck[]) {
  if (!b || a.length !== b.length) return false;
  const signatures = (checks: PersonalJsonCheck[]) => checks.map(c => JSON.stringify([
    c.kind, c.key, c.status, c.actual, c.expected, c.differencePath, c.reason,
  ])).sort();
  const expected = signatures(a);
  return signatures(b).every((line, index) => line === expected[index]);
}

function compareGrades(sample: AgentBenchmarkSample, rule: PersonalJsonRule): Grade {
  const e = sample.evaluation;
  // A future scorer needs its own compatibility check before this comparison can be reused.
  if (current !== "1.2" || e?.evaluatorId !== "personal-json" || e.configId !== sample.itemId ||
      !sample.itemId || (e.evaluatorVersion !== archive && e.evaluatorVersion !== current))
    return { issue: "version" };
  if (e.status !== "scored") return { issue: e.status === "manual-review" ? "manual" : "version" };
  try {
    const text = sample.outputText!;
    const normalized = normalizePersonalJsonRule(rule);
    const prior = e.evaluatorVersion === archive ? replayPersonalJson11(text, normalized, sample.itemId)
      : evaluatePersonalJson(text, normalized, sample.itemId);
    const before = prior.evaluation?.checks;
    if (!before || typeof prior.passed !== "boolean" || prior.passed !== sample.passed ||
        sample.score !== undefined && prior.score !== sample.score || !sameChecks(before, e.checks))
      return { issue: "conflict" };
    const next = e.evaluatorVersion === archive ? evaluatePersonalJson(text, normalized, sample.itemId) : prior;
    if (typeof next.passed !== "boolean" || !next.evaluation?.checks) return { issue: "manual" };
    const changes: Change[] = [];
    next.evaluation.checks.forEach((field, index) => {
      const old = before[index];
      if (old.status !== field.status && field.key) changes.push({
        path: field.differencePath ?? old.differencePath ?? "/" + field.key.replace(/~/g, "~0").replace(/\//g, "~1"),
        amount: field.kind === "amount", before: old.actual, after: field.actual, expected: field.expected,
      });
    });
    return { original: prior.passed, replay: next.passed, version: e.evaluatorVersion, changes };
  } catch {
    return { issue: "conflict" };
  }
}

function answerIndex(group?: AgentBenchmarkResult) {
  const rows = new Map<string, AgentBenchmarkSample | null>();
  for (const sample of group?.samples ?? []) {
    const key = JSON.stringify([sample.itemId, sample.run]);
    rows.set(key, rows.has(key) ? null : sample);
  }
  return rows;
}

// The normal report intentionally masks legacy receipts. Use its task and
// round bindings but consult the unchanged source log for the original grade.
export function gradeImpacts(input: UpgradeReportInput, pairs: UpgradePair[]): GradeImpact[] {
  const { log, frozen, baselineId, candidateId } = input;
  const tasks = new Map(input.cases.map((row, index) => [row.caseId, index + 1]));
  const snapshots = new Map(log.personalCaseSnapshot?.map(row => [row.caseId, row]));
  const groups = [baselineId, candidateId].map(id => {
    const matching = log.results.filter(row => row.targetId === id);
    return matching.length === 1 ? matching[0] : undefined;
  });
  function readSide(side: 0 | 1) {
    const group = groups[side];
    const index = answerIndex(group);
    return (pair: UpgradePair): Grade => {
      const snapshot = snapshots.get(pair.caseId);
      if (!frozen || !pair.sameCase || !pair.jsonRule || !snapshot?.jsonRule || snapshot.choiceRule)
        return { issue: "plan" };
      if (baselineId === candidateId || input.baselineVariantKey === input.candidateVariantKey ||
          !group?.modelIdentity?.provider || !(side === 0 ? pair.baseBound : pair.candidateBound) ||
          group.modelIdentity.variantKey !== frozen.identities[side]?.variantKey ||
          group.modelIdentity.provider !== frozen.identities[side]?.provider) return { issue: "identity" };
      const bound = side === 0 ? pair.baseline : pair.candidate;
      const sample = bound && index.get(JSON.stringify([bound.itemId, bound.run]));
      if (!sample || !outputAvailable(sample)) return { issue: "answer" };
      if (lengthMismatch(sample, pair.renderedInput?.[side] ?? undefined) ||
          !observedAsRequested(group, sample) || conflictsWithPlan(frozen, side, group, sample))
        return { issue: "identity" };
      return compareGrades(sample, snapshot.jsonRule);
    };
  }
  const baseline = readSide(0), candidate = readSide(1);
  const rows: GradeImpact[] = [];
  for (const pair of pairs) {
    if (pair.choiceRule || (!pair.jsonRule && !snapshots.get(pair.caseId)?.jsonRule)) continue;
    const a = baseline(pair), b = candidate(pair);
    const grades: GradeImpact["grades"] = [a, b];
    const flipped = grades.some(g => !g.issue && g.original !== g.replay);
    // Individual grade checks can be meaningful even when the two models ran
    // under different conditions. Never infer a relative change in that case.
    const incomparable = !a.issue && !b.issue &&
      conditionProblems(input, groups[0], groups[1], pair.baseline, pair.candidate).length > 0;
    rows.push({
      id: pair.id, task: tasks.get(pair.caseId)!, round: pair.round, critical: pair.critical, grades, flipped,
      fieldsOnly: !flipped && grades.some(g => !g.issue && g.changes.length > 0),
      pending: Boolean(a.issue || b.issue || incomparable), incomparable,
      shift: !a.issue && !b.issue && !incomparable && Number(a.original) - Number(b.original) !== Number(a.replay) - Number(b.replay),
    });
  }
  const rank = (r: GradeImpact) => r.flipped ? (r.critical ? 0 : 1) : r.fieldsOnly ? 2 : r.pending ? 3 : 4;
  return rows.sort((a, b) => rank(a) - rank(b));
}

export function gradeSummary(rows: GradeImpact[]) {
  function counts(side: 0 | 1) {
    const data = {
      verified: 0, originalPassed: 0, replayPassed: 0, current: 0,
      gaps: { plan: 0, answer: 0, identity: 0, version: 0, conflict: 0, manual: 0 },
    };
    for (const row of rows) {
      const grade = row.grades[side];
      if (grade.issue) { data.gaps[grade.issue]++; continue; }
      data.verified++;
      data.originalPassed += Number(grade.original);
      data.replayPassed += Number(grade.replay);
      data.current += Number(grade.version === current);
    }
    return data;
  }
  return {
    schema: "studio.grade-impact.v1", archive, current, pairs: rows.length,
    baseline: counts(0), candidate: counts(1),
    criticalFlips: rows.filter(row => row.critical && row.flipped).length,
    flips: rows.filter(row => row.flipped).length, fieldsOnly: rows.filter(row => row.fieldsOnly).length,
    incomparable: rows.filter(row => row.incomparable).length,
    pending: rows.filter(row => row.pending).length, shifts: rows.filter(row => row.shift).length,
  };
}
