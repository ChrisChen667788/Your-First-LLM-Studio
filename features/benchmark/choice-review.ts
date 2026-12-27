import { callState, sides } from "./upgrade-accounting";
import { countsForDecision, materialKind } from "./upgrade-score-breakdown";
import {
  outputAvailable,
  type UpgradeDecisionRow,
  type UpgradeDecisionSettings,
  type UpgradePair,
  type UpgradeReportInput,
  type UpgradeScenarioReport,
  type UpgradeVote,
  prepareUpgradeReview,
} from "./upgrade-report";

export type ChoiceEvidence = {
  scene: UpgradeScenarioReport;
  pairs: ReadonlyMap<string, UpgradePair>;
  runs: number;
  criteria: UpgradeDecisionSettings;
};
export type ChoiceTrial = ChoiceEvidence & {
  prepared: ReturnType<typeof prepareUpgradeReview>;
  votes: UpgradeVote[];
};

// A task is a set of rounds, never a new independent source on each repeat.
// Do not infer a zero duration or a pass from a successful transport alone.
function observation(row: UpgradeDecisionRow, pair: UpgradePair | undefined) {
  const timing = row.latencyDeltaMs;
  const bound =
    pair &&
    pair.sameCase &&
    pair.baselineVerified &&
    pair.candidateVerified &&
    pair.caseId === row.caseId &&
    pair.round === row.round &&
    pair.sourceGroupId === row.sourceGroupId &&
    pair.prompt === row.prompt &&
    pair.critical === row.critical &&
    !pair.problems.length;
  const delivery = sides.map((side) => callState(pair?.[side]));
  const pending = delivery.includes("unknown");
  const reused = delivery.includes("reused");
  const paired = !!bound && !pending && sides.every((side) => outputAvailable(pair[side]));
  const valid =
    paired && row.outcome !== "unknown" && row.qualityDelta !== null && (pair.preference ? row.human : !row.human);
  const speed = valid && !reused && timing !== null && Number.isFinite(timing) ? timing : null;
  const passed = valid && (row.outcome === "tied" || row.outcome === "improved");
  const needs = !valid || row.delta === null || row.problems.length > 0;
  return {
    row,
    valid,
    pending,
    reused,
    speed,
    passed,
    needs,
    failed: valid && !passed,
    manual: !!pair?.preference,
    reason: pending
      ? ("pending" as const)
      : delivery.includes("missing") || (!paired && delivery.some((s) => s !== "completed" && s !== "reused"))
        ? ("request" as const)
        : !paired
          ? ("binding" as const)
          : pair.preference && !row.human
            ? ("manual" as const)
            : needs
              ? ("grade" as const)
              : reused
                ? ("reuse" as const)
                : null,
    // Direction is baseline minus candidate. A fast wrong answer is a loss.
    fasterLoss: valid && row.outcome === "regressed" && speed !== null && speed > 0,
    slowerWin: valid && row.outcome === "improved" && speed !== null && speed < 0,
    saved: valid && row.outcome === "tied" && speed !== null && speed > 0,
    waited: valid && row.outcome === "tied" && speed !== null && speed < 0,
  };
}
type Point = ReturnType<typeof observation>;
export function choiceTasks({ scene, pairs, runs, criteria }: ChoiceEvidence) {
  const grouped = new Map<string, Point[]>();
  const sources = new Map<string, number>();
  for (const row of scene.rows) {
    const items = grouped.get(row.caseId) ?? [];
    items.push(observation(row, pairs.get(row.pairId)));
    grouped.set(row.caseId, items);
  }
  return Array.from(grouped, ([id, points], index) => {
    points.sort((a, b) => a.row.round - b.row.round);
    const row = points[0].row;
    const first = pairs.get(row.pairId);
    const material = first ? materialKind(first) : "unknown";
    const source = row.sourceGroupId;
    if (source && source !== "legacy:unassigned" && !sources.has(source)) sources.set(source, sources.size + 1);
    const aligned =
      points.length === runs &&
      runs >= 1 &&
      runs <= 10 &&
      points.every((p, i) => {
        const pair = pairs.get(p.row.pairId);
        return (
          pair &&
          pair.scenario === scene.scenario &&
          p.row.round === i + 1 &&
          pair.round === i + 1 &&
          pair.caseId === id &&
          pair.sourceGroupId === source &&
          pair.prompt === row.prompt &&
          pair.critical === row.critical &&
          pair.preference === first?.preference &&
          materialKind(pair) === material
        );
      });
    const currentFails = points.filter((p) => p.failed);
    const missing = points.filter((p) => p.needs);
    const hard = points.filter((p) => p.row.candidateHard);
    const direction = points.filter((p) => p.fasterLoss || p.slowerWin);
    const fastest = points.some((p) => p.saved);
    const slowest = points.some((p) => p.waited);
    const swings = fastest && slowest;
    const notable =
      points.find((p) => p.pending) ??
      hard[0] ??
      missing[0] ??
      currentFails[0] ??
      direction[0] ??
      points.find((p) => p.waited) ??
      points.find((p) => p.saved) ??
      points[0];
    const critical = material !== "public" && row.critical;
    return {
      ordinal: index + 1,
      source: sources.get(source) ?? null,
      id,
      aligned,
      material,
      row,
      critical,
      points,
      eligible: !!first && countsForDecision(first, criteria.requireHoldout),
      pending: points.some((p) => p.pending),
      reused: points.some((p) => p.reused),
      notable,
      fasterLoss: points.filter((p) => p.fasterLoss).length,
      slowerWin: points.filter((p) => p.slowerWin).length,
      saved: points.filter((p) => p.saved).length,
      waited: points.filter((p) => p.waited).length,
      timed: points.filter((p) => p.speed !== null).length,
      swings,
      unknown: !aligned || !!missing.length,
      hard: !!hard.length,
      failed: !!currentFails.length,
      passed: points.filter((p) => p.passed).length,
    };
  });
}
export type ChoiceTask = ReturnType<typeof choiceTasks>[number];
export const filters = [
  "all",
  "fasterLoss",
  "slowerWin",
  "saved",
  "waited",
  "swings",
  "missingTime",
  "unknown",
  "reuse",
  "protected",
  "privateScore",
  "reference",
] as const;
export type TaskFilter = (typeof filters)[number];

export function filterTasks(
  tasks: ChoiceTask[],
  filter: TaskFilter,
  required: ReadonlySet<string>,
  source: number | null,
) {
  return tasks.filter((t) => {
    if (source !== null && t.source !== source) return false;
    switch (filter) {
      case "all":
        return true;
      case "unknown":
        return t.unknown;
      case "protected":
        return t.critical || required.has(t.id);
      case "privateScore":
        return t.eligible;
      case "reference":
        return !t.eligible;
      case "missingTime":
        return t.timed < t.points.length;
      case "reuse":
        return t.reused;
      default:
        return t.aligned && !!t[filter];
    }
  });
}

// A personal safeguard can add evidence requirements, never remove existing gates.
export function mayProtect(t: ChoiceTask) {
  return !t.critical && t.material !== "public" && t.material !== "unknown" && t.aligned;
}
export function safetyCheck(tasks: ChoiceTask[], required: ReadonlySet<string>, excluded: number) {
  const selected = tasks.filter((t) => t.critical || (mayProtect(t) && required.has(t.id)));
  const failed = selected.filter((t) => t.aligned && (t.failed || t.hard));
  const unknown = selected.filter((t) => t.unknown || t.reused);
  const passed = selected.filter((t) => !t.failed && !t.hard && !t.unknown && !t.reused);
  const gaps = unknown.length + excluded;
  const state: "failed" | "unknown" | "passed" | "empty" = failed.length
    ? "failed"
    : gaps
      ? "unknown"
      : passed.length
        ? "passed"
        : "empty";
  return { selected, failed, unknown, passed, excluded, state } as const;
}

export function omissionBlock(t: ChoiceTask, criteria: UpgradeDecisionSettings, required: ReadonlySet<string>) {
  if (criteria.decisionScope === "confirmation") return "confirmation";
  if (t.critical || required.has(t.id) || t.material === "regression") return "locked";
  if (!t.eligible) return "reference";
  if (t.unknown || t.reused) return "missing";
  return null;
}

// Remove only a chosen task, never a bad round. Keep the immutable log and
// sample ordinals. Preserve required strata even when the last case disappears.
export function omitTask(evidence: ChoiceTrial, input: UpgradeReportInput, t: ChoiceTask, required: ReadonlySet<string>) {
  const { scene, criteria, votes } = evidence;
  if (omissionBlock(t, criteria, required)) return null;
  const scoped = input.cases.filter((c) => c.scenario === scene.scenario && c.caseId === t.id);
  if (
    scoped.length !== 1 ||
    scoped[0].critical ||
    scoped[0].regressionId ||
    !countsForDecision(scoped[0], criteria.requireHoldout)
  )
    return null;
  const scenario = scene.scenario;
  const reduced: UpgradeReportInput = {
    ...input,
    cases: input.cases.filter((c) => c.scenario !== scenario || c.caseId !== t.id),
    requiredStrata: [...(input.requiredStrata ?? []), { scenario, stratum: scoped[0].stratum }],
  };
  const preview = prepareUpgradeReview(reduced).preview(scenario, criteria, votes);
  const retained = new Map(scene.rows.filter((r) => r.caseId !== t.id).map((r) => [r.pairId, r]));
  if (
    preview.rows.length !== scene.rows.length - evidence.runs ||
    retained.size !== preview.rows.length ||
    preview.rows.some((r) => retained.get(r.pairId)?.delta !== r.delta)
  )
    return null;
  const lostStratum = !preview.rows.some(
    (r) =>
      r.stratum === scoped[0].stratum &&
      r.delta !== null &&
      countsForDecision(evidence.pairs.get(r.pairId)!, criteria.requireHoldout),
  );
  const lostSource = preview.sources < criteria.minSources;
  const gap = lostSource || lostStratum || preview.gaps.length > 0 || preview.verdict === "insufficient";
  const status =
    lostSource || lostStratum
      ? "coverage"
      : scene.gaps.length || scene.verdict === "insufficient"
        ? "unresolved"
        : gap
          ? "coverage"
          : scene.verdict !== preview.verdict
            ? "flip"
            : "stable";
  return {
    status,
    lostSource,
    lostStratum,
    score: preview.score,
    sources: preview.sources,
    verdict: preview.verdict,
    gaps: preview.gaps.length,
    rounds: t.points.length,
    delta: scene.score === null || preview.score === null ? null : preview.score - scene.score,
  } as const;
}
export type Omission = NonNullable<ReturnType<typeof omitTask>>;

export function sensitivity(evidence: ChoiceTrial, deadline: string) {
  const { scene, prepared, criteria, votes } = evidence;
  if (criteria.decisionScope === "confirmation") return null;
  if (!/^[1-9]\d{0,7}$/.test(deadline) || Number(deadline) > 86400000) return null;
  const custom = Number(deadline);
  const original = (100 * criteria.qualityWeight) / (criteria.qualityWeight + criteria.latencyWeight);
  // Preserve exact original weights even if their sum isn't 100.
  const weights = Array.from(new Set([0, 25, 50, 75, 100, original])).sort((a, b) => a - b);
  const limits = Array.from(new Set([criteria.maxLatencyMs, custom]));
  const points = limits.flatMap((maxLatencyMs) =>
    weights.map((weight) => {
      const settings =
        weight === original
          ? { ...criteria, maxLatencyMs }
          : { ...criteria, maxLatencyMs, qualityWeight: weight, latencyWeight: 100 - weight };
      const result = prepared.preview(scene.scenario, settings, votes);
      const triggered = result.rows.filter(
        (r) => r.candidateHard && materialKind(evidence.pairs.get(r.pairId)!) !== "public",
      );
      const changed = result.rows.filter(
        (r, i) => r.candidateHard !== scene.rows[i].candidateHard || r.baselineHard !== scene.rows[i].baselineHard,
      );
      return {
        weight,
        maxLatencyMs,
        score: result.score,
        verdict: result.verdict,
        gaps: result.gaps.length,
        hard: triggered.length,
        changed: changed.map((r) => r.pairId),
        focus: changed[0]?.pairId ?? triggered[0]?.pairId ?? result.decidingIds[0],
        base: weight === original && maxLatencyMs === criteria.maxLatencyMs,
      };
    }),
  );
  const anchor = points.find((p) => p.base);
  if (anchor?.score !== scene.score || anchor.verdict !== scene.verdict) return null;
  const nearest = points
    .filter((p) => p.maxLatencyMs === criteria.maxLatencyMs && p.verdict !== scene.verdict)
    .sort((a, b) => Math.abs(a.weight - original) - Math.abs(b.weight - original))[0];
  return { points, nearest, original, custom, changes: points.filter((p) => p.verdict !== scene.verdict).length };
}

export const reasons = ["dispatch", "critical", "evidence", "failure", "trade", "timing", "swing", "coverage"] as const;
export type ReviewReason = (typeof reasons)[number];
export function reviewQueue(tasks: ChoiceTask[], required: ReadonlySet<string>, pivots: ReadonlySet<string>) {
  const rows = tasks.flatMap((task) => {
    if (task.material === "public") return [];
    const protectedTask = task.critical || (mayProtect(task) && required.has(task.id));
    const reason: ReviewReason | null = task.pending
      ? "dispatch"
      : protectedTask && (task.unknown || task.failed || task.hard || task.reused)
        ? "critical"
        : task.unknown || task.reused
          ? "evidence"
          : task.failed || task.hard
            ? "failure"
            : pivots.has(task.id)
              ? "coverage"
              : task.fasterLoss || task.slowerWin
                ? "trade"
                : task.swings
                  ? "swing"
                  : task.waited
                    ? "timing"
                    : null;
    if (!reason) return [];
    return [{ task, reason, focus: task.notable.row.pairId }];
  });
  return rows.sort((a, b) => reasons.indexOf(a.reason) - reasons.indexOf(b.reason) || a.task.ordinal - b.task.ordinal);
}
export type ReviewQueue = ReturnType<typeof reviewQueue>;

export function followupCounts(
  queue: ReviewQueue,
  checked: ReadonlySet<string>,
  excluded: number,
  minSources: number,
  sources: number,
) {
  const open = queue.filter((r) => !checked.has(r.task.id));
  return {
    schema: "studio.choice-review.v1",
    exploratory: true,
    total: queue.length,
    checked: queue.length - open.length,
    remaining: open.length,
    excluded,
    sourceShortfall: Math.max(0, minSources - sources),
    byAction: Object.fromEntries(reasons.map((reason) => [reason, open.filter((q) => q.reason === reason).length])),
  };
}
