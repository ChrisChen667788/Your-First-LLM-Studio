import type { FineTuneEvaluationInput } from "@/features/finetune/contracts";
import crypto from "crypto";
import { mkdirSync } from "fs";
import { withTelemetrySpan } from "@/features/telemetry/trace-adapter";
import { readDatasets } from "./dataset-service";
import { getOperationPaths } from "./repository";
import {
  readFineTuneSamples,
  resolveFineTuneAdapter,
} from "./operation-shared";
import { attachFineTuneAdapterRuntime } from "./runtime-service";
import { evaluateFineTuneSamples } from "./evaluation-predictions";
import { writeFineTuneEvaluationArtifacts } from "./evaluation-artifacts";
import { completeFineTuneOperation } from "./operation-lifecycle";

export async function runFineTuneEvaluation(input: FineTuneEvaluationInput) {
  return withTelemetrySpan(
    "finetune.evaluation",
    {
      "finetune.adapter.id": input.adapterId,
      "finetune.dataset.id": input.datasetId,
      "finetune.max.samples": Math.max(1, input.maxSamples || 24),
    },
    () => runFineTuneEvaluationOperation(input),
  );
}

async function runFineTuneEvaluationOperation(input: FineTuneEvaluationInput) {
  const { adapter, job } = resolveFineTuneAdapter(input.adapterId);
  const dataset = readDatasets().find((entry) => entry.id === input.datasetId);
  if (!dataset) {
    throw new Error("Evaluation dataset not found.");
  }
  const samples = readFineTuneSamples(dataset, input.maxSamples || 24);
  if (!samples.length) {
    throw new Error("Evaluation dataset has no usable samples.");
  }
  const id = `ft-op-eval-${crypto.randomUUID()}`;
  const paths = getOperationPaths("evaluation", id);
  mkdirSync(paths.outputDir, { recursive: true });
  const mounted = await attachFineTuneAdapterRuntime({
    adapterId: adapter.id,
    checkpointPath: input.checkpointPath,
  });
  const resolvedCheckpointPath = mounted.attachment.adapterPath;
  const { predictions, requestedMetrics, metricSummary, metrics } =
    await evaluateFineTuneSamples({
      targetId: mounted.target.id,
      samples,
      generation: {
        maxNewTokens: input.maxNewTokens,
        temperature: input.temperature,
        topP: input.topP,
      },
      metrics: input.metrics,
    });
  const generatedAt = new Date().toISOString();
  const artifacts = writeFineTuneEvaluationArtifacts({
    paths,
    predictions,
    savePredictions: Boolean(input.savePredictions),
    adapter,
    jobId: job?.id,
    dataset,
    generatedAt,
    checkpointPath: resolvedCheckpointPath,
    checkpointSelectionSource: mounted.selectionSource,
    requestedMetrics,
    metricSummary,
    metrics,
  });

  const operation = completeFineTuneOperation({
    operation: {
      id,
      kind: "evaluation",
      status: "completed",
      title: `Evaluation · ${adapter.adapterName}`,
      adapterId: adapter.id,
      jobId: adapter.jobId,
      datasetId: dataset.id,
      outputDir: paths.outputDir,
      summary: `${metrics.sampleCount}/${metrics.requestedSampleCount} real adapter predictions · overlap F1 ${metrics.tokenOverlapF1}`,
      metrics,
      artifacts,
      metadata: {
        checkpointPath: resolvedCheckpointPath,
        checkpointSelectionSource: mounted.selectionSource,
        requestedMetrics,
        savePredictions: Boolean(input.savePredictions),
      },
    },
    event: {
      title: "Adapter evaluation completed",
      targetIds: [mounted.target.id],
      metadata: {
        adapterId: adapter.id,
        datasetId: dataset.id,
        outputDir: paths.outputDir,
      },
    },
  });
  return operation;
}
