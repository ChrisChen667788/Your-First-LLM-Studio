import type { AgentTarget } from "@/lib/agent/types";
import type { FineTuneInferenceOptions } from "./inference-service";
import {
  mapFineTuneInferenceWithConcurrency,
  runFineTuneTeacherInference,
} from "./inference-service";

export async function generateFineTuneDistillationRows(input: {
  target: Pick<AgentTarget, "id" | "label">;
  generatedAt: string;
  sampleCount?: number;
  seedPrompt?: string;
  includeReasoningTrace?: boolean;
  generation: FineTuneInferenceOptions;
}) {
  const { target, generatedAt } = input;
  const sampleCount = Math.max(1, Math.min(input.sampleCount || 16, 256));
  const seedPrompt =
    input.seedPrompt?.trim() ||
    "Create concise instruction tuning examples for local LLM workflow tasks.";
  const requests = Array.from({ length: sampleCount }, (_, index) => {
    const topic = [
      "compare two model outputs",
      "summarize benchmark evidence",
      "explain a local runtime warning",
      "draft a grounded release note",
      "prepare a fine-tune dataset quality checklist",
    ][index % 5];
    return {
      instruction: `${seedPrompt} Example ${index + 1}: ${topic}.`,
      topic,
    };
  });
  const generatedRows = await mapFineTuneInferenceWithConcurrency(
    requests,
    2,
    async (request, index) => {
      try {
        const prompt = input.includeReasoningTrace
          ? `${request.instruction}\nReturn a concise reasoning summary followed by the final answer. Do not reveal hidden chain-of-thought.`
          : `${request.instruction}\nReturn only the final answer.`;
        const response = await runFineTuneTeacherInference({
          teacherTargetId: target.id,
          prompt,
          options: input.generation,
        });
        if (!response.content.trim())
          throw new Error("Teacher returned an empty response.");
        return {
          index,
          row: {
            instruction: request.instruction,
            input: "",
            output: response.content.trim(),
            metadata: {
              teacherTarget: target.label,
              teacherTargetId: target.id,
              resolvedModel: response.resolvedModel,
              generatedAt,
              synthetic: true,
              usage: response.usage || null,
            },
          },
          error: null as string | null,
        };
      } catch (error) {
        return {
          index,
          row: null,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  );
  const rows = generatedRows.flatMap((entry) => (entry.row ? [entry.row] : []));
  const failures = generatedRows.flatMap((entry) =>
    entry.error ? [{ index: entry.index, row: null, error: entry.error }] : [],
  );
  if (!rows.length) {
    throw new Error(
      `Teacher inference produced no usable rows. ${failures[0]?.error || "Check provider configuration."}`,
    );
  }
  return { rows, failures, sampleCount };
}
