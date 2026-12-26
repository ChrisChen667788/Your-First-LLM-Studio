import { isClippedAnswer } from "./answer-completeness";
import { createHash } from "node:crypto";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { AgentBenchmarkSample as Sample } from "@/lib/agent/types";
import { math500Binding, math500Prompt } from "./math500-item-binding";
import { inspectMath500Bindings } from "./math500-run-analysis";
import { MATH500_EVALUATOR_CONFIG_ID, MATH_VERIFY_EVALUATOR_ID, MATH_VERIFY_VERSION } from "./math-evaluator-port";

export type ReviewRow = { unique_id: string; subject: string; level: number; answer: string; problem?: string };
type Issue = "truncated" | "identity" | "budget" | "missing" | "duplicate" | "foreign" | "runtime" | "scorer" | "question" | "gold" | "unknown";
type Change = "regression" | "improvement" | "both-pass" | "both-fail" | "unpaired" | "baseline";

function configuration(log: StoredBenchmarkLog) {
  const r = log.results[0], m = r.modelIdentity;
  return {
    runId: log.runId || log.id,
    model: m?.requestedModel || r.resolvedModel,
    requestedContext: m?.requestedContextWindow ?? r.contextWindow ?? log.contextWindow ?? null,
    requestedThinking: m?.requestedThinkingMode ?? r.thinkingMode ?? log.thinkingMode ?? null,
    actualModel: m?.actualModel ?? null,
    quantization: m?.actualQuantization ?? null,
    revision: m?.actualArtifactRevision ?? null,
    context: m?.effectiveContextWindow ?? null,
    thinking: m?.effectiveThinkingMode ?? null,
    adapter: m?.adapterDigest ?? null,
  };
}

function index(log: StoredBenchmarkLog, rows: ReviewRow[]) {
  const samples = log.results[0].samples;
  const invalid = new Set(inspectMath500Bindings(samples, rows).invalidItemIds);
  const byId = new Map<string, Sample[]>();
  for (const sample of samples) {
    const id = sample.itemId || "<missing-id>";
    const matches = byId.get(id) ?? [];
    matches.push(sample);
    byId.set(id, matches);
  }
  return { byId, invalid, config: configuration(log) };
}

function inspectSide(indexed: ReturnType<typeof index>, id: string, row?: ReviewRow) {
  const samples = indexed.byId.get(id) ?? [];
  const issues = new Set<Issue>();
  if (!row) issues.add("foreign");
  if (!samples.length) issues.add("missing");
  if (samples.length > 1) issues.add("duplicate");
  for (const sample of samples) {
    const ev = sample.evaluation;
    const frozen = sample.math500Binding;
    if (!sample.ok || sample.skipped || !sample.outputText?.trim()) issues.add("runtime");
    if (isClippedAnswer(sample))
      issues.add("truncated");
    const measured = sample.runtimeEvidence;
    if (measured?.actualModel && indexed.config.model && measured.actualModel!==indexed.config.model)
      issues.add("identity");
    if (measured?.actualOutputBudget && sample.outputBudgetTokens && measured.actualOutputBudget!==sample.outputBudgetTokens)
      issues.add("budget");
    if (sample.legacyIdentityUnverified || !frozen || !row?.problem) issues.add("unknown");
    if (sample.ok && (ev?.status !== "scored" || ev.evaluatorId !== MATH_VERIFY_EVALUATOR_ID ||
        ev.evaluatorVersion !== MATH_VERIFY_VERSION || ev.configId !== MATH500_EVALUATOR_CONFIG_ID ||
        typeof sample.passed !== "boolean")) issues.add("scorer");
    if (row && sample.expectedAnswerPreview !== undefined && sample.expectedAnswerPreview !== row.answer)
      issues.add("gold");
    if (frozen && row?.problem) {
      const expected = math500Binding(id, math500Prompt(row.problem), row.answer);
      if (frozen.prompt !== expected.prompt) issues.add("question");
      if (frozen.gold !== expected.gold) issues.add("gold");
      if (frozen.revision !== expected.revision) issues.add("scorer");
      if (frozen.sha256 !== expected.sha256 && !issues.size) issues.add("unknown");
    }
  }
  if (indexed.invalid.has(id) && !issues.size) issues.add("unknown");
  const unknownRuntime = samples.some(s => s.ok && (!s.runtimeEvidence?.actualModel ||
    !s.runtimeEvidence.actualArtifactRevision || !s.runtimeEvidence.actualQuantization ||
    !s.runtimeEvidence.effectiveContextWindow || !s.runtimeEvidence.effectiveThinkingMode));
  return { issues: [...issues], unknownRuntime, passed: issues.size ? null : (samples[0].passed ?? null) };
}

function answer(sample: Sample) {
  return {
    prompt: sample.math500Binding?.prompt ?? null,
    gold: sample.math500Binding?.gold ?? sample.expectedAnswerPreview ?? null,
    text: sample.outputText ?? sample.outputPreview ?? null,
    excerpt: !!sample.outputTruncated || !sample.outputText,
    score: sample.score ?? null,
    passed: sample.passed ?? null,
    evaluator: sample.evaluation ? [sample.evaluation.evaluatorId, sample.evaluation.evaluatorVersion,
      sample.evaluation.configId, sample.math500Binding?.revision].filter(Boolean).join(" · ") : null,
    status: sample.skipped ? "skipped" : !sample.ok ? "failed" : sample.evaluation?.status ?? "unscored",
    model: sample.runtimeEvidence?.actualModel ?? null,
    quantization: sample.runtimeEvidence?.actualQuantization ?? null,
    latencyMs: sample.latencyMs,
    finish: sample.finishReason ?? null,
    inputTokens: sample.runtimeEvidence?.inputTokens ?? null,
    budget: sample.outputBudgetTokens ?? null,
    effectiveBudget: sample.runtimeEvidence?.actualOutputBudget ?? null,
    template: sample.runtimeEvidence?.templateSha256 ?? null,
    revision: sample.runtimeEvidence?.actualArtifactRevision ?? null,
  };
}

// Each item appears once, including missing and extra IDs. Never pair the last of several duplicate answers.
export function buildMath500ItemReview(baseline: StoredBenchmarkLog, candidate: StoredBenchmarkLog | null,
  rows: ReviewRow[], detailId?: string) {
  const a = index(baseline, rows);
  const b = candidate ? index(candidate, rows) : null;
  const questions = new Map(rows.map(row => [row.unique_id, row]));
  const ids = new Set([...questions.keys(), ...a.byId.keys(), ...(b?.byId.keys() ?? [])]);
  const collator = new Intl.Collator("en", { numeric: true });
  const items = [...ids].sort(collator.compare).map(id => {
    const row = questions.get(id);
    const left = inspectSide(a, id, row);
    const right = b && inspectSide(b, id, row);
    const issues = [...new Set([...left.issues, ...(right?.issues ?? [])])];
    const leftSample=a.byId.get(id)?.[0], rightSample=b?.byId.get(id)?.[0];
    if (leftSample?.outputBudgetTokens && rightSample?.outputBudgetTokens &&
        leftSample.outputBudgetTokens!==rightSample.outputBudgetTokens && !issues.includes("budget")) issues.push("budget");
    const change: Change = issues.length ? "unpaired" : !right ? "baseline" :
      left.passed ? (right.passed ? "both-pass" : "regression") :
        right.passed ? "improvement" : "both-fail";
    return { id, subject: row?.subject, left, right, issues, change };
  });
  const digest = createHash("sha256");
  for (const { id } of items) {
    const row = questions.get(id);
    digest.update(JSON.stringify([id, row?.problem, row?.answer, row?.subject]));
  }
  for (const side of [a, b]) {
    if (!side) continue;
    digest.update(JSON.stringify(side.config));
    for (const item of items) digest.update(JSON.stringify(side.byId.get(item.id) ?? []));
  }
  const detail = detailId && ids.has(detailId) ? {
    id: detailId,
    problem: questions.get(detailId)?.problem ?? null,
    answer: questions.get(detailId)?.answer ?? null,
    left: (a.byId.get(detailId) ?? []).map(answer),
    right: (b?.byId.get(detailId) ?? []).map(answer),
  } : null;
  return { baseline: a.config, candidate: b?.config ?? null, items, detail, digest: digest.digest("hex") };
}

export type Math500ItemReview = ReturnType<typeof buildMath500ItemReview>;
