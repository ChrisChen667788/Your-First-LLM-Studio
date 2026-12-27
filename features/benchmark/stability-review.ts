import { inQuestionOrder, type ArchiveItem } from "./archive-review";
import { inspectJson, object } from "./contract-json";
import { deliveryReason, reasons } from "./delivery-review";
import { callState, ruleGrade, sides, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradePair } from "./upgrade-report";

type PointState = "fresh" | "reused" | "unsent" | "failed" | "invalid" | "missing";
function point(pair: UpgradePair, side: UpgradeSide) {
  const sample = pair[side],
    state = callState(sample),
    reason = deliveryReason(sample);
  let status: PointState;
  if (state === "reused" || sample?.resumedFromCheckpoint) status = "reused";
  else if (state === "skipped") status = "unsent";
  else if (state !== "completed") status = state === "missing" || state === "unknown" ? "missing" : "failed";
  else if (reasons[reason] !== "available") status = reasons[reason] === "unknown" ? "missing" : "invalid";
  else status = "fresh";
  const grade = status === "fresh" ? ruleGrade(pair, side) : "unverified";
  return {
    status,
    grade: grade === "preference" ? ("unverified" as const) : grade,
    retries: sample?.priorAttempts?.length ?? 0,
    failure: status === "failed" || status === "invalid" || grade === "wrong",
  };
}

function rule(pair: UpgradePair) {
  return JSON.stringify([pair.jsonRule, pair.choiceRule, pair.contextProbe, pair.language]);
}

// Validate limits, duplicate keys and unsafe numbers first. Preserve primitive
// lexemes and array order. Sorting object members must be the only semantic edit.
function jsonOrder(text: string) {
  if (inspectJson(text).issue) return null;
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^{}[\]:,\s"]+/gu)!;
  let i = 0;
  function visit(): string {
    const token = tokens[i++];
    if (token !== "{" && token !== "[") return token;
    const parts: string[] = [];
    const end = token === "{" ? "}" : "]";
    while (tokens[i] !== end) {
      if (tokens[i] === ",") i++;
      const key = token === "{" ? tokens[i++] + tokens[i++] : "";
      parts.push(key + visit());
    }
    i++;
    if (token === "{") parts.sort();
    return token + parts.join(",") + end;
  }
  return { canonical: visit(), ordered: tokens.join("") };
}
function classifyText(texts: string[]) {
  const unique = [...new Set(texts)];
  if (unique.length === 1) return "same";
  const parsed = unique.map(jsonOrder);
  if (
    parsed.every((row) => row !== null) &&
    new Set(parsed.map((row) => row.canonical)).size === 1 &&
    new Set(parsed.map((row) => row.ordered)).size > 1
  )
    return "keyOrder";
  return "text";
}

type Reading = ReturnType<typeof point>;
export type StabilityPoint = { number: number; round: number; id: string; baseline: Reading; candidate: Reading };
type TextChange = "paused" | "insufficient" | "same" | "keyOrder" | "text";
function inspectTarget(items: ArchiveItem[], points: StabilityPoint[], side: UpgradeSide, taskChanged: boolean) {
  const fresh = items.filter((_, i) => points[i][side].status === "fresh");
  const graders = new Set<string>();
  const settings = new Set<string>();
  for (const { pair } of fresh) {
    const s = pair[side]!,
      ev = s.runtimeEvidence,
      grade = s.evaluation;
    if (grade) graders.add(JSON.stringify([grade.evaluatorId, grade.evaluatorVersion, grade.configId]));
    settings.add(
      JSON.stringify([
        s.outputBudgetTokens,
        ev?.actualOutputBudget,
        ev?.actualModel,
        ev?.actualArtifactRevision,
        ev?.actualQuantization,
        ev?.effectiveContextWindow,
        ev?.effectiveThinkingMode,
        ev?.templateSha256,
        ev?.weightsSha256,
        ev?.actualAdapterId,
        ev?.actualAdapterDigest,
      ]),
    );
  }
  const ruleChanged = taskChanged || graders.size > 1;
  const conditionsChanged = settings.size > 1;
  const change: TextChange =
    ruleChanged || conditionsChanged
      ? "paused"
      : fresh.length < 2
        ? "insufficient"
        : classifyText(fresh.map((item) => item.pair[side]!.outputText!));
  const scored = points.filter((p) => p[side].grade !== "unverified");
  const wrong = scored.find((p) => p[side].grade === "wrong");
  const flip =
    change !== "paused" && change !== "insufficient" && !!wrong && scored.some((p) => p[side].grade === "pass");
  return {
    fresh: fresh.length,
    scored: scored.length,
    change,
    flip,
    ruleChanged,
    conditionsChanged,
    firstWrong: wrong?.id,
  };
}

export function stabilityTasks(items: readonly ArchiveItem[]) {
  const groups = new Map<string, ArchiveItem[]>();
  for (const item of inQuestionOrder(items)) {
    const { caseId, sourceGroupId, prompt, scenario } = item.pair;
    const key = JSON.stringify([caseId, sourceGroupId, prompt, scenario]);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => {
      const { pair } = group[0];
      const rounds = new Set(group.map((item) => item.pair.round));
      const duplicate = rounds.size !== group.length || [...rounds].some((n) => !Number.isSafeInteger(n) || n < 1);
      const changed = new Set(group.map((item) => rule(item.pair))).size > 1;
      const points = group.map(({ pair, number }) => ({
        id: pair.id,
        number,
        round: pair.round,
        baseline: point(pair, "baseline"),
        candidate: point(pair, "candidate"),
      }));
      const baseline = inspectTarget(group, points, "baseline", changed || duplicate);
      const candidate = inspectTarget(group, points, "candidate", changed || duplicate);
      const failure = points.some((p) => sides.some((side) => p[side].failure));
      const again = !!pair.regressionId && points.some((p) => sides.some((side) => p[side].grade === "wrong"));
      return {
        caseId: pair.caseId,
        points,
        baseline,
        candidate,
        failure,
        again,
        flip: baseline.flip || candidate.flip,
      };
    })
    .sort(
      (a, b) =>
        Number(b.again) - Number(a.again) ||
        Number(b.flip) - Number(a.flip) ||
        a.points[0].number - b.points[0].number,
    );
}
export type StabilityTask = ReturnType<typeof stabilityTasks>[number];
export type StabilityFilter =
  "all" | "failed" | "flip" | "again" | "keyOrder" | "text" | "paused" | "insufficient" | "missing";
export function filterStability(tasks: StabilityTask[], filter: StabilityFilter) {
  return tasks.filter((task) => {
    if (filter === "all") return true;
    if (filter === "failed") return task.failure;
    if (filter === "flip" || filter === "again") return task[filter];
    if (filter === "missing") return task.points.some((p) => sides.some((s) => p[s].status === "missing"));
    return sides.some((s) => task[s].change === filter);
  });
}

function blank() {
  return {
    fresh: 0,
    reused: 0,
    unsent: 0,
    failed: 0,
    invalid: 0,
    missing: 0,
    priorAttempts: 0,
    scored: 0,
    wrong: 0,
    same: 0,
    text: 0,
    keyOrder: 0,
    paused: 0,
    insufficient: 0,
    flips: 0,
  };
}
export function stabilityCounts(tasks: StabilityTask[]) {
  const counts = {
    tasks: tasks.length,
    rounds: 0,
    flippedTasks: 0,
    repeatedFailures: 0,
    baseline: blank(),
    candidate: blank(),
  };
  for (const task of tasks) {
    counts.rounds += task.points.length;
    if (task.flip) counts.flippedTasks++;
    if (task.again) counts.repeatedFailures++;
    for (const side of sides) {
      const sum = counts[side];
      sum[task[side].change]++;
      if (task[side].flip) sum.flips++;
      sum.scored += task[side].scored;
      for (const p of task.points) {
        sum[p[side].status]++;
        sum.priorAttempts += p[side].retries;
        if (p[side].grade === "wrong") sum.wrong++;
      }
    }
  }
  return counts;
}
export type StabilityCounts = ReturnType<typeof stabilityCounts>;

// Validate the entire fixed count vocabulary before showing any contents.
// This is anonymous self-report data. It has no power to alter a verdict.
export function readStabilityCounts(text: string): StabilityCounts | null {
  if (text.length > 8192) return null;
  const raw = inspectJson(text);
  if (raw.issue || !object(raw.value)) return null;
  const value = raw.value;
  const expected = stabilityCounts([]);
  const sameKeys = (a: object, b: object) =>
    JSON.stringify(Object.keys(a).sort()) === JSON.stringify(Object.keys(b).sort());
  function count(v: unknown) {
    return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 100_000_000 && !Object.is(v, -0);
  }
  if (
    !sameKeys(value, expected) ||
    ![value.tasks, value.rounds, value.flippedTasks, value.repeatedFailures].every(count)
  )
    return null;
  const data = value as StabilityCounts;
  if (
    !data.tasks ||
    data.rounds < data.tasks ||
    data.rounds > data.tasks * 10 ||
    data.flippedTasks > data.tasks ||
    data.repeatedFailures > data.tasks
  )
    return null;
  for (const side of sides) {
    const s = data[side];
    if (!object(s) || !sameKeys(s, blank()) || !Object.values(s).every(count)) return null;
    const compared = s.same + s.text + s.keyOrder;
    if (
      s.fresh + s.reused + s.unsent + s.failed + s.invalid + s.missing !== data.rounds ||
      compared + s.paused + s.insufficient !== data.tasks ||
      2 * compared > s.fresh ||
      s.scored > s.fresh ||
      s.wrong > s.scored ||
      s.flips > Math.min(compared, s.wrong, s.scored - s.wrong, data.flippedTasks)
    )
      return null;
  }
  if (
    data.flippedTasks > data.baseline.flips + data.candidate.flips ||
    data.repeatedFailures > data.baseline.wrong + data.candidate.wrong
  )
    return null;
  return data;
}
