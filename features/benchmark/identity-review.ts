import type { AgentBenchmarkSample, BenchmarkModelIdentity } from "@/lib/agent/types";
import { bins, inQuestionOrder, type ArchiveItem } from "./archive-review";
import { callState, sides, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradeReportInput } from "./upgrade-report";

export const identityFields = ["model", "revision", "quantization"] as const;
export const conditionFields = ["context", "thinking", "budget"] as const;
export const observedFields = [...identityFields, ...conditionFields] as const;
export type ObservedField = (typeof observedFields)[number];
export const identityFlags = [
  "mixed",
  "sameName",
  "conflict",
  "conditions",
  "unbound",
  "none",
  "partial",
  "reused",
] as const;
export type IdentityFlag = (typeof identityFlags)[number];
type Observations = Partial<Record<ObservedField, string>>;
const label = (value?: string) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const positive = (value?: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : undefined;
const thinking = (value?: string) => (value === "standard" || value === "thinking" ? value : undefined);
const quantization = (value?: string) =>
  label(value)
    ?.toUpperCase()
    .replace(/[\s_-]+/g, "") || undefined;

function observed(sample?: AgentBenchmarkSample): Observations {
  const ev = sample?.runtimeEvidence;
  const state = callState(sample);
  if (!ev || sample?.legacyIdentityUnverified || (state !== "completed" && state !== "reused")) return {};
  return {
    model: label(ev.actualModel),
    revision: label(ev.actualArtifactRevision),
    quantization: quantization(ev.actualQuantization),
    context: positive(ev.effectiveContextWindow),
    thinking: thinking(ev.effectiveThinkingMode),
    budget: positive(ev.actualOutputBudget),
  };
}

// Only explicit declarations can disagree. Never fill missing observations
// using the identity consensus or a requested value.
function declared(identity?: BenchmarkModelIdentity, budget?: number): Observations {
  return {
    model: label(identity?.requestedModel),
    revision: label(identity?.artifactRevision),
    quantization: quantization(identity?.quantization),
    context: positive(identity?.requestedContextWindow),
    thinking: thinking(identity?.requestedThinkingMode),
    budget: positive(budget),
  };
}

function checkTarget(items: ArchiveItem[], input: UpgradeReportInput, side: UpgradeSide) {
  const base = side === "baseline";
  const id = base ? input.baselineId : input.candidateId;
  const groups = input.log.results.filter((g) => g.targetId === id);
  const group = groups.length === 1 ? groups[0].modelIdentity : undefined;
  const frozen = input.frozen?.identities[base ? 0 : 1];
  const plan = declared(frozen, input.frozen?.maxTokens);
  const variant = base ? input.baselineVariantKey : input.candidateVariantKey;
  const ambiguous = input.baselineId === input.candidateId;
  const unbound =
    ambiguous || !variant || group?.variantKey !== variant || !!(frozen && frozen.variantKey !== variant);
  const readings = items.map(({ pair }) => (ambiguous ? ({} as Observations) : observed(pair[side])));
  const distinct = new Map<ObservedField, Set<string>>(observedFields.map((field) => [field, new Set<string>()]));
  const revisions = new Map<string, Set<string>>();
  const covered = bins(observedFields);
  const conflicts = bins(observedFields);
  for (const values of readings) {
    for (const field of observedFields) {
      const actual = values[field];
      if (actual === undefined) continue;
      covered[field]++;
      distinct.get(field)!.add(actual);
    }
    if (values.model && values.revision) {
      const versions = revisions.get(values.model) ?? new Set<string>();
      versions.add(values.revision);
      revisions.set(values.model, versions);
    }
  }
  const unique = bins(observedFields);
  for (const field of observedFields) unique[field] = distinct.get(field)!.size;
  const flags = bins(identityFlags);
  const result = items.map(({ pair }, index) => {
    const actual = readings[index];
    const sample = pair[side];
    const request = declared(group, sample?.outputBudgetTokens);
    const fields = observedFields.filter((field) => {
      const claims = new Set([actual[field], request[field], plan[field]].filter((value) => value !== undefined));
      if (claims.size <= 1 || ambiguous || !sample) return false;
      conflicts[field]++;
      return true;
    });
    const missing = identityFields.filter((field) => !actual[field]);
    const mixed = identityFields.filter((field) => actual[field] !== undefined && unique[field] > 1);
    const varying = conditionFields.filter((field) => actual[field] !== undefined && unique[field] > 1);
    const sameName = !!(actual.model && actual.revision && (revisions.get(actual.model)?.size ?? 0) > 1);
    const issues: Record<IdentityFlag, boolean> = {
      mixed: mixed.length > 0,
      sameName,
      conflict: fields.length > 0,
      conditions: varying.length > 0 || conditionFields.some((field) => fields.includes(field)),
      unbound: unbound || !(base ? pair.baseBound : pair.candidateBound),
      none: missing.length === identityFields.length,
      partial: missing.length > 0 && missing.length < identityFields.length,
      reused: callState(sample) === "reused",
    };
    for (const flag of identityFlags) if (issues[flag]) flags[flag]++;
    return { issues, missing, mixed, varying, conflicts: fields };
  });
  return {
    result,
    counts: { complete: items.length - flags.none - flags.partial, covered, unique, conflicts, flags },
  };
}

export function identityReview(items: readonly ArchiveItem[], input: UpgradeReportInput) {
  const ordered = inQuestionOrder(items);
  const baseline = checkTarget(ordered, input, "baseline"),
    candidate = checkTarget(ordered, input, "candidate");
  const rows = ordered.map(({ pair, number }, index) => ({
    id: pair.id,
    number,
    round: pair.round,
    baseline: baseline.result[index],
    candidate: candidate.result[index],
  }));
  return { rows, counts: { total: rows.length, baseline: baseline.counts, candidate: candidate.counts } };
}

export type IdentityRow = ReturnType<typeof identityReview>["rows"][number];
export type IdentityView = IdentityFlag | "all" | "affected" | "uncovered";
export function filterIdentity(rows: IdentityRow[], side: UpgradeSide | "either", view: IdentityView) {
  return rows.filter((row) =>
    sides.some((target) => {
      if (side !== "either" && side !== target) return false;
      const { issues } = row[target];
      if (view === "all") return true;
      if (view === "affected") return issues.mixed || issues.conflict || issues.conditions || issues.unbound;
      if (view === "uncovered") return issues.none || issues.partial;
      return issues[view];
    }),
  );
}
