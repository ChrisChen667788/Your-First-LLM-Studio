import type { BenchmarkEvaluationResult } from "./benchmark-evaluation";
import type { AgentBenchmarkSample, ChoiceRule } from "./types";
import { isClippedAnswer } from "@/features/benchmark/answer-completeness";

export function normalizeChoiceRule(value: unknown): ChoiceRule {
  const v = value as Partial<ChoiceRule> | null;
  if (
    !v ||
    v.version !== "choice-v1" ||
    typeof v.answer !== "string" ||
    !/^[ABCD]$/.test(v.answer) ||
    typeof v.shardId !== "string" ||
    !/^[a-z][a-z0-9-]{1,63}$/.test(v.shardId) ||
    typeof v.locale !== "string" ||
    !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(v.locale) ||
    typeof v.itemKey !== "string" ||
    !/^[a-zA-Z0-9_.:-]{1,140}$/.test(v.itemKey)
  ) {
    throw new Error("Invalid choice-v1 item, locale or answer key.");
  }
  return { version: v.version, answer: v.answer, locale: v.locale, itemKey: v.itemKey, shardId: v.shardId };
}

export function optionLetter(output: string) {
  const text = output.trim();
  return /^[A-Da-dＡ-Ｄａ-ｄ]$/u.test(text) ? text.normalize("NFKC").toUpperCase() : "";
}
export function scoreChoice(output: string | null, rule: ChoiceRule, configId: string): BenchmarkEvaluationResult {
  const letter = output === null ? "" : optionLetter(output);
  const passed = output === null ? null : rule.answer === letter;
  const rationale =
    passed === null
      ? "Complete answer unavailable."
      : passed
        ? "Correct option."
        : !letter
          ? "Expected one letter (A–D)."
          : "Incorrect option.";
  return {
    score: passed === null ? null : passed ? 100 : 0,
    passed,
    rationale,
    evaluation: {
      evaluatorId: "choice-v1",
      evaluatorVersion: "1",
      configId,
      status: passed === null ? "unavailable" : "scored",
      rationale,
      extractedPrediction: letter ? [letter] : [],
      extractedGold: [rule.answer],
    },
  };
}
export function replayChoice(sample: AgentBenchmarkSample, rule: ChoiceRule, configId: string) {
  return scoreChoice(sample.ok && !isClippedAnswer(sample) ? (sample.outputText ?? null) : null, rule, configId);
}

export function sameChoice(a?: ChoiceRule, b?: ChoiceRule) {
  return !a || !b
    ? a === b
    : a.version === b.version &&
        a.answer === b.answer &&
        a.locale === b.locale &&
        a.itemKey === b.itemKey &&
        a.shardId === b.shardId;
}
