import type { FineTuneNormalizedSample } from "./operation-shared";
import type { FineTuneInferenceOptions } from "./inference-service";
import {
  mapFineTuneInferenceWithConcurrency,
  runMountedAdapterInference,
} from "./inference-service";
import {
  FINETUNE_EVALUATION_METRIC_SCHEMA_VERSION,
  evaluateFineTuneMetricSet,
  normalizeFineTuneMetricIds,
  summarizeFineTuneMetricResults,
} from "@/features/finetune/evaluation-metric-registry";

export async function evaluateFineTuneSamples(input: {
  targetId: string;
  samples: FineTuneNormalizedSample[];
  generation: FineTuneInferenceOptions;
  metrics?: string[];
}) {
  const requestedMetrics = normalizeFineTuneMetricIds(input.metrics);

  const predictions = await mapFineTuneInferenceWithConcurrency(
    input.samples,
    2,
    async (sample, index) => {
      const startedAt = Date.now();
      try {
        const response = await runMountedAdapterInference({
          targetId: input.targetId,
          prompt: sample.prompt,
          options: input.generation,
        });
        const prediction = response.content.trim();
        if (!prediction) throw new Error("Adapter returned an empty response.");
        const latencyMs = Date.now() - startedAt;
        return {
          index,
          prompt: sample.prompt,
          reference: sample.reference,
          prediction,
          latencyMs,
          metricResults: await evaluateFineTuneMetricSet({
            reference: sample.reference,
            prediction,
            latencyMs,
            metrics: requestedMetrics,
          }),
          targetId: input.targetId,
          resolvedModel: response.resolvedModel,
          usage: response.usage || null,
          error: null as string | null,
        };
      } catch (error) {
        return {
          index,
          prompt: sample.prompt,
          reference: sample.reference,
          prediction: "",
          latencyMs: Date.now() - startedAt,
          metricResults: [],
          targetId: input.targetId,
          resolvedModel: null,
          usage: null,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  );
  const successfulPredictions = predictions.filter((row) => !row.error);
  if (!successfulPredictions.length) {
    throw new Error(
      `Adapter evaluation produced no usable predictions. ${predictions[0]?.error || "Check the attached runtime."}`,
    );
  }
  const metricSummary = summarizeFineTuneMetricResults(
    successfulPredictions.map((row) => row.metricResults),
  );
  const metricValue = (id: string) =>
    metricSummary.find((metric) => metric.id === id)?.value ?? null;
  const metrics = {
    evaluationMetricSchemaVersion: FINETUNE_EVALUATION_METRIC_SCHEMA_VERSION,
    sampleCount: successfulPredictions.length,
    requestedSampleCount: predictions.length,
    failedSampleCount: predictions.length - successfulPredictions.length,
    exactMatchRate: metricValue("exact-match"),
    tokenOverlapF1: metricValue("token-overlap-f1"),
    rougeL: metricValue("rouge-l"),
    bleu1: metricValue("bleu-1"),
    latencyMs: metricValue("latency-ms"),
    mathEquivalence: metricValue("math-equivalence"),
    jsonValidity: metricValue("json-validity"),
    maxNewTokens: Math.max(
      16,
      Math.min(input.generation.maxNewTokens || 256, 4096),
    ),
    temperature: Number(
      Math.max(0, Math.min(input.generation.temperature ?? 0.2, 2)).toFixed(3),
    ),
    topP: Number(
      Math.max(0.01, Math.min(input.generation.topP ?? 0.9, 1)).toFixed(3),
    ),
  };

  return { predictions, requestedMetrics, metricSummary, metrics };
}
