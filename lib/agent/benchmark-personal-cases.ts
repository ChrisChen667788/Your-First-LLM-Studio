import { normalizeChoiceRule } from "./benchmark-choice";
import { normalizePersonalJsonRule } from "./benchmark-personal-json";
import type { AgentBenchmarkPromptSet, BenchmarkPersonalCase } from "@/lib/agent/types";

export const UNASSIGNED_LEGACY_SOURCE_GROUP = "legacy:unassigned";

export function getPersonalCases(set: AgentBenchmarkPromptSet): BenchmarkPersonalCase[] | undefined {
  if (set.personalCases) return set.personalCases;
  const notes = set.fiveQuestionNotes;
  if (notes?.length !== 5 || set.prompts.length !== 5) return undefined;
  // Old sets identified cases by position and did not record independent source groups.
  return notes.map((note, index) => ({
    caseId: `${set.id}:${index + 1}`,
    sourceGroupId: UNASSIGNED_LEGACY_SOURCE_GROUP,
    prompt: set.prompts[index],
    ...note,
  }));
}

function requiredText(value: unknown, field: string, index: number): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Question ${index + 1} requires a non-empty ${field}.`);
  }
  return value.trim();
}

export function normalizePersonalCases(prompts: unknown, value: unknown): BenchmarkPersonalCase[] {
  if (!Array.isArray(value) || !value.length || !Array.isArray(prompts) || value.length !== prompts.length) {
    throw new Error("Provide one personal case per prompt, with at least one case.");
  }
  const ids = new Set<string>();
  return value.map((row, index) => {
    const caseId = requiredText(row?.caseId, "caseId", index);
    if (ids.has(caseId)) throw new Error(`Duplicate caseId in question ${index + 1}.`);
    ids.add(caseId);
    const sourceGroupId = requiredText(row?.sourceGroupId, "sourceGroupId", index);
    const prompt = requiredText(row?.prompt, "prompt", index);
    if (prompt !== requiredText(prompts[index], "matching prompt", index)) {
      throw new Error(`Question ${index + 1} does not match its prompt.`);
    }
    const scenario = requiredText(row?.scenario, "scenario", index);
    const source = requiredText(row?.source, "source", index);
    if (row.contextProbe !== undefined && row.contextProbe !== "verbatim-v1") throw new Error("Unknown context probe.");
    if (row.choiceRule !== undefined && (row.jsonRule !== undefined || row.contextProbe !== undefined))
      throw new Error("Only one grading protocol is allowed for a choice item.");
    if (row.localOnly !== undefined && row.localOnly !== true) throw new Error("Invalid local-only restriction.");
    const entry = { caseId, sourceGroupId, prompt, scenario, source,
      ...(row.localOnly === true && { localOnly: true as const }),
      ...(row.contextProbe === "verbatim-v1" && { contextProbe: "verbatim-v1" as const }),
      ...(row.choiceRule !== undefined && { choiceRule: normalizeChoiceRule(row.choiceRule) }),
      ...(row.jsonRule !== undefined && { jsonRule: normalizePersonalJsonRule(row.jsonRule) }) };
    if (row.concern === undefined) return entry;
    const kind = row.concern?.kind;
    if (kind !== "observed" && kind !== "anticipated") {
      throw new Error(`Unknown concern kind in question ${index + 1}.`);
    }
    const note = requiredText(row.concern.note, "concern note", index);
    return { ...entry, concern: { kind, note } };
  });
}
