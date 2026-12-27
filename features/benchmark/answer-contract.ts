import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import { callState, ruleGrade, sides, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";
import { isClippedAnswer } from "./answer-completeness";
import { drift } from "./contract-drift";
import { inspectEnvelope, object, type ContractIssue, type WrapperPolicy } from "./contract-json";
import { fieldContract, readContract, validateAnswer, type Contract } from "./contract-schema";

export function contractTasks(items: { pair: UpgradePair; number: number }[], input: UpgradeReportInput) {
  const snapshots = new Map(input.log.personalCaseSnapshot?.map(t => [t.caseId, t.jsonRule]));
  return items.flatMap(({ pair, number }) => {
    if (pair.preference || pair.choiceRule) return [];
    const rule = pair.jsonRule ?? (!input.frozen && pair.sameCase ? snapshots.get(pair.caseId) : undefined);
    if (!rule) return [];
    // The same subset validator applies to generated and user-specified rules.
    // A malformed legacy entry cannot weaken the default into an open schema.
    let schema: Contract | undefined;
    try {
      schema = readContract(JSON.stringify(fieldContract(rule))).schema;
    } catch { /* Preserve this planned task as unverified. */ }
    return [{ number, pair, schema }];
  });
}
type Task = ReturnType<typeof contractTasks>[number];
type Skipped = "unverified" | "absent" | "unsent" | "request" | "uncertain" | "clipped" | "preview" | "empty";
export type ContractRowSide = {
  accepted: boolean | null;
  reason?: Skipped | ContractIssue["code"];
  path?: string;
  recovered?: boolean;
  grade?: "pass" | "wrong" | "unverified" | "preference";
};

function examine(task: Task, side: UpgradeSide, policy: WrapperPolicy, custom?: Contract):
  { result: ContractRowSide; payload?: Record<string, unknown> } {
  const blocked = (reason: Skipped) => ({ result: { accepted: null, reason } });
  const { pair } = task;
  const s = pair[side];
  if (!pair.sameCase || pair.preference || pair.choiceRule || !task.schema) return blocked("unverified");
  if (!s) return blocked("absent");
  const state = callState(s);
  if (state === "skipped") return blocked("unsent");
  if (state === "unknown") return blocked("uncertain");
  if (state !== "completed" && state !== "reused") return blocked("request");
  if (isClippedAnswer(s) || (s.outputTruncated !== false && (s.outputText?.length ?? 0) >= BENCHMARK_OUTPUT_LIMIT))
    return blocked("clipped");
  if (typeof s.outputText !== "string" || !s.outputText.trim()) return blocked(s.outputPreview ? "preview" : "empty");
  if (side === "baseline" ? !pair.baseBound || !pair.baselineVerified : !pair.candidateBound || !pair.candidateVerified)
    return blocked("unverified");
  const read = inspectEnvelope(s.outputText, policy);
  const fault = read.issue ?? validateAnswer(custom ?? task.schema, read.value);
  const accepted = !fault;
  const recovered = accepted && policy !== "strict" && inspectEnvelope(s.outputText, "strict").issue?.code === policy;
  // Old archives may be readable but do not establish the original grader.
  const grade = !pair.jsonRule || s.evaluation?.evaluatorId !== "personal-json" ? "unverified" : ruleGrade(pair, side);
  return {
    result: { accepted, reason: fault?.code, path: fault?.path, grade, recovered },
    payload: object(read.value) ? read.value : undefined,
  };
}

export function replayContract(tasks: Task[], policy: WrapperPolicy, custom?: Contract) {
  const seen = { baseline: new Map<string, Set<boolean>>(), candidate: new Map<string, Set<boolean>>() };
  const rows = tasks.map(task => {
    const { pair, number } = task;
    const left = examine(task, "baseline", policy, custom);
    const right = examine(task, "candidate", policy, custom);
    const baseline = left.result;
    const candidate = right.result;
    const comparable = !pair.problems.length && baseline.accepted !== null && candidate.accepted !== null;
    if (comparable) {
      for (const side of sides) {
        const states = seen[side].get(pair.caseId) ?? new Set<boolean>();
        states.add((side === "baseline" ? baseline : candidate).accepted!);
        seen[side].set(pair.caseId, states);
      }
    }
    const outcome = !comparable ? "unknown" : baseline.accepted ? (candidate.accepted ? "both" : "loss")
      : candidate.accepted ? "gain" : "neither";
    return {
      number, id: pair.id, round: pair.round, critical: pair.critical, retest: !!pair.regressionId,
      baseline, candidate, outcome, variable: { baseline: false, candidate: false },
      changes: comparable && left.payload && right.payload ? drift(left.payload, right.payload) : undefined,
    };
  });
  for (const [i, row] of rows.entries()) {
    if (row.outcome === "unknown") continue;
    for (const side of sides) row.variable[side] = seen[side].get(tasks[i].pair.caseId)?.size === 2;
  }
  return rows;
}
export type ContractRow = ReturnType<typeof replayContract>[number];
export const views = [
  "all", "gain", "loss", "critical", "both", "neither", "unknown",
  "recovered", "unchecked", "wrong", "drift", "variable",
] as const;
export type ContractView = typeof views[number];
export type Origin = "all" | "retests" | "other";
export function filterContract(rows: ContractRow[], view: ContractView, origin: Origin, reason = "") {
  return rows.filter(row => {
    if (origin !== "all" && (origin === "retests") !== row.retest) return false;
    if (reason && !sides.some(side => row[side].reason === reason)) return false;
    switch (view) {
      case "all": return true;
      case "critical": return row.critical && row.outcome === "loss";
      case "variable": return row.variable.baseline || row.variable.candidate;
      case "drift": return !!row.changes?.total;
      case "recovered": return sides.some(side => row[side].recovered);
      case "wrong": return sides.some(side => row[side].accepted && row[side].grade === "wrong");
      case "unchecked": return sides.some(side => row[side].accepted && row[side].grade === "unverified");
      default: return row.outcome === view;
    }
  });
}

export function countContract(rows: ContractRow[]) {
  function tally(side: UpgradeSide) {
    const reasons: Partial<Record<NonNullable<ContractRowSide["reason"]>, number>> = {};
    let checked = 0, accepted = 0, recovered = 0, correct = 0, wrong = 0;
    for (const row of rows) {
      const r = row[side];
      if (r.reason) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
      if (r.accepted !== null) checked++;
      if (r.accepted) {
        accepted++;
        if (r.recovered) recovered++;
        if (r.grade === "pass") correct++;
        if (r.grade === "wrong") wrong++;
      }
    }
    return { checked, accepted, recovered, correct, wrong, ungraded: accepted - correct - wrong, reasons };
  }
  const count = (view: ContractView) => filterContract(rows, view, "all").length;
  return {
    planned: rows.length, retests: rows.filter(r => r.retest).length,
    baseline: tally("baseline"), candidate: tally("candidate"),
    gain: count("gain"), loss: count("loss"), criticalLoss: count("critical"), both: count("both"),
    neither: count("neither"), unverified: count("unknown"), changed: count("drift"), variable: count("variable"),
  };
}

// No user-controlled fields, schema literals, IDs or raw answers in the file.
export function contractDownload(rows: ContractRow[], policy: WrapperPolicy, custom: boolean) {
  return JSON.stringify({
    kind: "studio.json-contract-counts.v1", scope: "scenario-json-task-rounds", policy,
    contract: custom ? "custom" : "per-task-fields", counts: countContract(rows),
  }, null, 2);
}
