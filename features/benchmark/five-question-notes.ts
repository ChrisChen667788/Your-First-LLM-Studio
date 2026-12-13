import type { BenchmarkQuestionNote } from "@/lib/agent/types";

export function normalizeFiveQuestionNotes(
  prompts: unknown,
  value: unknown,
  isEnglish = true,
): BenchmarkQuestionNote[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length !== 5 || !Array.isArray(prompts) || prompts.length !== 5 ||
      prompts.some((prompt) => typeof prompt !== "string" || !prompt.trim()) ||
      new Set(prompts.map((p: string) => p.trim())).size !== 5) {
    throw new Error(isEnglish ? "Enter five different, non-empty questions." : "请填写五道不同的问题，每道都要有题目。");
  }
  let flagged = false;
  return value.map((entry, index) => {
    const scenario = typeof entry?.scenario === "string" ? entry.scenario.trim() : "";
    const source = typeof entry?.source === "string" ? entry.source.trim() : "";
    if (!scenario || !source) {
      throw new Error(isEnglish ? `Enter the scenario and source for question ${index + 1}.` : `请补充第 ${index + 1} 题的场景和来源。`);
    }
    if (entry.concern === undefined) return { scenario, source };
    const { kind, note } = entry.concern || {};
    if ((kind !== "observed" && kind !== "anticipated") || typeof note !== "string" || !note.trim() || flagged) {
      throw new Error(isEnglish ? "Flag at most one question and describe the observed or anticipated mistake." : "最多标记一道题，并填写曾经出现或担心出现的错误。");
    }
    flagged = true;
    return { scenario, source, concern: { kind, note: note.trim() } };
  });
}
