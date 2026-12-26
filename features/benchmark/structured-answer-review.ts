import {
  BENCHMARK_OUTPUT_LIMIT,
  PERSONAL_JSON_EVALUATOR_VERSION,
  normalizePersonalJsonRule,
  rescorePersonalAnswer,
} from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample, PersonalJsonRule } from "@/lib/agent/types";
import { isClippedAnswer } from "./answer-completeness";

function complete(sample?: AgentBenchmarkSample) {
  return (
    !!sample?.ok &&
    !sample.skipped &&
    !sample.dispatchUnknown &&
    sample.dispatched !== false &&
    !isClippedAnswer(sample) &&
    typeof sample.outputText === "string" &&
    (sample.outputTruncated === false || sample.outputText.length < BENCHMARK_OUTPUT_LIMIT)
  );
}

// Only recheck the same grader with a full answer. Old versions remain readable;
// they must not be silently reinterpreted as a fresh pass.
export function matchesJsonReceipt(sample: AgentBenchmarkSample | undefined, rule: PersonalJsonRule, id: string) {
  if (!sample?.ok || sample.skipped || sample.evaluation?.status !== "scored") return true;
  if (
    !complete(sample) ||
    sample.evaluation.evaluatorId !== "personal-json" ||
    sample.evaluation.configId !== id ||
    sample.evaluation.evaluatorVersion !== PERSONAL_JSON_EVALUATOR_VERSION
  )
    return false;
  try {
    const replay = rescorePersonalAnswer(sample, normalizePersonalJsonRule(rule), id);
    if (replay.evaluation?.status !== "scored" || replay.passed !== sample.passed) return false;
    const checks = sample.evaluation.checks;
    const verified = replay.evaluation.checks;
    if (!checks || !verified || checks.length !== verified.length) return false;
    const signature = (rows: typeof checks) =>
      rows
        .map((row) =>
          JSON.stringify([
            row.kind,
            row.key,
            row.status,
            row.actual,
            row.kind === "keys" && row.status === "pass" ? null : row.expected,
            row.differencePath,
            row.reason,
          ]),
        )
        .sort();
    const wanted = signature(verified);
    return signature(checks).every((value, index) => value === wanted[index]);
  } catch {
    return false;
  }
}

// Explanatory only. Permit exactly one fenced block, never repair or extract an
// arbitrary JSON substring. Keep the original grade, bytes and export unchanged.
export function reviewFencedAnswer(sample: AgentBenchmarkSample, rule: PersonalJsonRule) {
  if (
    !complete(sample) ||
    sample.passed !== false ||
    sample.evaluation?.status !== "scored" ||
    sample.evaluation.evaluatorId !== "personal-json" ||
    sample.evaluation.evaluatorVersion !== PERSONAL_JSON_EVALUATOR_VERSION ||
    !sample.itemId ||
    sample.evaluation.configId !== sample.itemId
  )
    return;
  const block = /^`{3}(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n`{3}$/i.exec(sample.outputText!.trim());
  if (!block || block[1].includes("```")) return;
  try {
    const ruleCopy = normalizePersonalJsonRule(rule);
    const result = rescorePersonalAnswer({ ...sample, outputText: block[1] }, ruleCopy, sample.itemId);
    const checks = result.evaluation?.checks;
    if (!checks || checks[0]?.status !== "pass" || result.evaluation?.status !== "scored") return;
    if (result.passed) return { kind: "wrapper" } as const;
    const failed = checks.filter((check) => check.status === "fail");
    if (!failed.length) return;
    const wrong = ruleCopy.fields.filter(
      (field) =>
        "equals" in field &&
        field.equals === null &&
        failed.some((c) => c.key === field.key && c.kind === "type" && c.actual && c.actual !== "missing"),
    );
    return { kind: wrong.length ? "invented" : "fields", checks: failed } as const;
  } catch {
    return;
  }
}
