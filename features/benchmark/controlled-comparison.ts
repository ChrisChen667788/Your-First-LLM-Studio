import type { AgentBenchmarkSample, BenchmarkRuntimeEvidence } from "@/lib/agent/types";
import { ruleGrade, sides, callState, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";

function digest(v: unknown) {
  return typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
}
function delivered(e?: BenchmarkRuntimeEvidence) {
  return !!e && e.inputTruncated === false && !!e.inputTokens && e.submittedInputTokens === e.inputTokens;
}

// Match measured values only. Equal absent fields must not silently establish equivalence.
export function controlGap(
  a: AgentBenchmarkSample | undefined,
  b: AgentBenchmarkSample | undefined,
  axis: "context" | "quantization",
) {
  const x = a?.runtimeEvidence,
    y = b?.runtimeEvidence;
  if (!a || !b || !x || !y || !delivered(x) || !delivered(y)) return "delivery";
  if (
    !digest(x.weightsSha256) ||
    !digest(y.weightsSha256) ||
    (x.weightsSha256 === y.weightsSha256) !== (axis === "context")
  )
    return "weights";
  if (!digest(x.tokenizerSha256) || x.tokenizerSha256 !== y.tokenizerSha256) return "tokenizer";
  if (!digest(x.templateSha256) || x.templateSha256 !== y.templateSha256) return "template";
  if (!digest(x.inputIdsSha256) || x.inputIdsSha256 !== y.inputIdsSha256 || x.inputTokens !== y.inputTokens)
    return "input";
  if (!x.runtimeFingerprint || x.runtimeFingerprint !== y.runtimeFingerprint) return "runtime";
  if (
    x.actualAdapterId !== null ||
    y.actualAdapterId !== null ||
    x.actualAdapterDigest !== null ||
    y.actualAdapterDigest !== null
  )
    return "adapter";
  if (
    !x.actualOutputBudget ||
    x.actualOutputBudget !== y.actualOutputBudget ||
    a.outputBudgetTokens !== x.actualOutputBudget ||
    b.outputBudgetTokens !== y.actualOutputBudget ||
    !x.effectiveThinkingMode ||
    x.effectiveThinkingMode !== y.effectiveThinkingMode
  )
    return "decode";
  if (
    !x.effectiveContextWindow ||
    !y.effectiveContextWindow ||
    (x.effectiveContextWindow !== y.effectiveContextWindow) !== (axis === "context")
  )
    return "window";
  if (
    !x.actualQuantization ||
    !y.actualQuantization ||
    (x.actualQuantization === y.actualQuantization) !== (axis === "context")
  )
    return "precision";
  if (
    axis === "context" &&
    (!x.actualModel ||
      x.actualModel !== y.actualModel ||
      !x.actualArtifactRevision ||
      x.actualArtifactRevision !== y.actualArtifactRevision)
  )
    return "model";
  return null;
}

type Batch = { input: UpgradeReportInput; pairs: UpgradePair[] };
function key(p: UpgradePair) {
  return JSON.stringify([
    p.caseId,
    p.sourceGroupId,
    p.scenario,
    p.stratum,
    p.round,
    p.prompt,
    p.jsonRule,
    p.choiceRule,
    p.language,
    p.critical,
    p.contextProbe,
  ]);
}
function target(b: Batch, s: UpgradeSide) {
  const id = s === "baseline" ? b.input.baselineId : b.input.candidateId;
  const groups = b.input.log.results.filter((g) => g.targetId === id);
  return groups.length === 1 ? groups[0].modelIdentity : undefined;
}
function compare(
  left: UpgradePair | undefined,
  right: UpgradePair,
  a: UpgradeSide,
  b: UpgradeSide,
  axis: "context" | "quantization",
) {
  if (!left || !left.sameCase || !right.sameCase || left.preference || right.preference)
    return { gap: "task" } as const;
  const before = left[a],
    after = right[b];
  const gap = controlGap(before, after, axis);
  if (gap) return { gap } as const;
  const gradeA = ruleGrade(left, a),
    gradeB = ruleGrade(right, b);
  if (
    !before ||
    !after ||
    gradeA === "unverified" ||
    gradeB === "unverified" ||
    [left, right].some((p) => p.problems.length > 0) ||
    before.evaluation?.evaluatorId !== after.evaluation?.evaluatorId ||
    !before.evaluation?.evaluatorVersion ||
    before.evaluation.evaluatorVersion !== after.evaluation?.evaluatorVersion
  )
    return { gap: "grade" } as const;
  const x = before.runtimeEvidence!,
    y = after.runtimeEvidence!;
  const timed = Boolean(
    x.residency &&
    x.residency === y.residency &&
    [before, after].every(
      (s) =>
        callState(s) === "completed" &&
        !s.priorAttempts?.length &&
        Number.isFinite(s.latencyMs) &&
        s.latencyMs > 0,
    ),
  );
  return {
    gap: null,
    id: right.id,
    win: gradeB === "pass",
    was: gradeA === "pass",
    ms: timed ? after.latencyMs - before.latencyMs : null,
    memory: timed && x.mlxPeakBytes && y.mlxPeakBytes ? y.mlxPeakBytes - x.mlxPeakBytes : null,
    from: axis === "context" ? x.effectiveContextWindow : x.actualQuantization,
    to: axis === "context" ? y.effectiveContextWindow : y.actualQuantization,
  };
}
const median = (x: number[]) => {
  const v = x.slice().sort((a, b) => a - b);
  return v.length ? (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2 : null;
};
export function contrast(current: Batch, prior?: Batch) {
  const old = new Map<string, UpgradePair | null>();
  for (const p of prior?.pairs ?? []) {
    const k = key(p);
    old.set(k, old.has(k) ? null : p);
  }
  return (prior ? sides : ["candidate" as const]).map((side) => {
    const model = target(current, side);
    const before = prior
      ? sides.filter((s) => {
          const m = target(prior, s);
          return m && m.provider === model?.provider && m.requestedModel === model.requestedModel;
        })
      : ["baseline" as const];
    const pinned =
      prior ||
      (model?.repository &&
        /@(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(model.repository) &&
        model.repository === target(current, "baseline")?.repository &&
        model.provider === target(current, "baseline")?.provider);
    const rows = current.pairs
      .filter((p) => !p.preference)
      .map((p) =>
        !current.input.frozen || (prior && !prior.input.frozen) || !pinned || before.length !== 1
          ? ({ gap: "model" } as const)
          : compare(
              prior ? (old.get(key(p)) ?? undefined) : p,
              p,
              before[0],
              side,
              prior ? "context" : "quantization",
            ),
      );
    const ok = rows.filter((r) => r.gap === null);
    const first = ok.find((r) => r.was && !r.win) ?? ok.find((r) => r.was !== r.win);
    const timings = ok.flatMap((r) => (r.ms === null ? [] : [r.ms])),
      memory = ok.flatMap((r) => (r.memory === null ? [] : [r.memory]));
    return {
      side,
      total: rows.length,
      verified: ok.length,
      from: ok[0]?.from,
      to: ok[0]?.to,
      gaps: [...new Set(rows.flatMap((r) => (r.gap ? [r.gap] : [])))],
      was: ok.filter((r) => r.was).length,
      win: ok.filter((r) => r.win).length,
      first: first?.id,
      loss: first?.was,
      ms: median(timings),
      timed: timings.length,
      memory: median(memory),
      memoryPairs: memory.length,
    };
  });
}

// Each independent source contributes one median, regardless of translations or repeat count.
export function calibration(pairs: UpgradePair[]) {
  const buckets = new Map<
    string,
    {
      side: UpgradeSide;
      language: string;
      size: string;
      state: string;
      groups: Map<string, number[]>;
      n: number;
      usable: boolean;
    }
  >();
  for (const p of pairs)
    for (const side of sides) {
      const s = p[side],
        e = s?.runtimeEvidence;
      if (
        !s ||
        !e ||
        !p.sameCase ||
        callState(s) !== "completed" ||
        s.priorAttempts?.length ||
        !(side === "baseline" ? p.baselineVerified : p.candidateVerified) ||
        !Number.isFinite(s.latencyMs) ||
        s.latencyMs <= 0 ||
        !delivered(e)
      )
        continue;
      const language = p.language?.input ?? (p.contextProbe ? "zh" : null),
        state = e.residency ?? "unknown";
      const size = e.inputTokens! <= 512 ? "≤512" : e.inputTokens! <= 2048 ? "513–2048" : ">2048";
      const id = JSON.stringify([
        side,
        language,
        p.language?.answer,
        p.scenario,
        size,
        state,
        e.weightsSha256,
        e.tokenizerSha256,
        e.templateSha256,
        e.effectiveContextWindow,
        e.effectiveThinkingMode,
        e.actualOutputBudget,
        e.runtimeFingerprint,
        e.actualAdapterDigest,
      ]);
      const entry = buckets.get(id) ?? {
        side,
        language: language ?? "—",
        size,
        state,
        groups: new Map<string, number[]>(),
        n: 0,
        usable: !!(
          language &&
          p.sourceGroupId &&
          p.sourceGroupId !== "legacy:unassigned" &&
          e.residency &&
          digest(e.weightsSha256) &&
          digest(e.tokenizerSha256) &&
          digest(e.templateSha256) &&
          e.runtimeFingerprint &&
          e.actualOutputBudget &&
          e.actualOutputBudget === s.outputBudgetTokens &&
          e.actualAdapterDigest !== undefined
        ),
      };
      entry.n++;
      const observed = entry.groups.get(p.sourceGroupId) ?? [];
      observed.push(s.latencyMs);
      entry.groups.set(p.sourceGroupId, observed);
      if (!p.sourceGroupId || p.sourceGroupId === "legacy:unassigned") entry.usable = false;
      buckets.set(id, entry);
    }
  return Array.from(buckets.values(), ({ side, language, size, state, groups, n, usable }) => {
    const values = Array.from(groups.values(), (x) => median(x)!).sort((a, b) => a - b);
    const count = values.length,
      valid = usable && count >= 3;
    // Leave the entire source out. Indexing the sorted remainder avoids a quadratic loop.
    const held = valid
      ? values.map((v, i) => {
          const pick = (j: number) => values[j + (j >= i ? 1 : 0)];
          return Math.abs(v - (pick(Math.floor((count - 2) / 2)) + pick(Math.floor((count - 1) / 2))) / 2);
        })
      : [];
    return {
      side,
      language,
      size,
      state,
      n,
      count,
      actual: median(values),
      estimate: valid ? median(values) : null,
      mae: valid ? held.reduce((a, b) => a + b, 0) / count : null,
    };
  });
}
