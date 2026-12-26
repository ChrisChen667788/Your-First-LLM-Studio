import { replayChoice } from "@/lib/agent/benchmark-choice";
import { captureMath500Binding } from "./math500-item-binding";
import { evaluateBenchmarkDatasetOutput } from "@/lib/agent/benchmark-evaluation";
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import type { PlannedSampleTask } from "./run-plan";

// This is the boundary between the complete in-memory model response and
// the bounded text saved in checkpoints, history and the API response.
export async function scoreAndRecordBenchmarkSample(sample: AgentBenchmarkSample, task: PlannedSampleTask): Promise<AgentBenchmarkSample> {
  const output = sample.outputText;
  const result = task.evaluator?.kind === "choice-v1"
    ? replayChoice({...sample, outputTruncated:sample.outputTruncated || (output?.length ?? 0)>BENCHMARK_OUTPUT_LIMIT}, task.evaluator.rule, task.evaluator.configId)
    : sample.ok && task.evaluator && typeof output === "string"
    ? await evaluateBenchmarkDatasetOutput({ id: task.itemId, prompt: task.prompt, evaluator: task.evaluator,
        expectedAnswerPreview: task.expectedAnswerPreview }, output)
    : undefined;
  return {
    ...sample,
    dispatched: sample.dispatched ?? !sample.skipped,
    ...(typeof output === "string" && {
      outputText: output.slice(0, BENCHMARK_OUTPUT_LIMIT),
      outputTruncated: sample.outputTruncated || output.length > BENCHMARK_OUTPUT_LIMIT,
    }),
    finishReason: sample.finishReason || "unknown",
    run: task.sampleRun,
    workloadId: task.workloadId,
    workloadLabel: task.workloadLabel,
    itemId: task.itemId,
    ...captureMath500Binding(task),
    expectedAnswerPreview: task.expectedAnswerPreview,
    requiredModalities: task.requiredModalities,
    score: result?.score ?? null,
    passed: result?.passed ?? null,
    evaluation: result?.evaluation,
    warning: sample.warning || (result?.passed === false ? result.rationale : undefined),
  };
}
