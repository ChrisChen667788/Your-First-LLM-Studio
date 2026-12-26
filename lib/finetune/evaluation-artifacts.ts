import { artifactFor } from "./repository";
import { writeFileSync } from "node:fs";
import type {
  AgentFineTuneAdapterArtifact,
  AgentFineTuneDataset,
  AgentFineTuneOperation,
} from "@/lib/agent/types";
import { truncatePreview } from "./store-internal";

type EvaluationArtifactPaths = Pick<
  ReturnType<typeof import("./repository").getOperationPaths>,
  "predictionsFile" | "reportFile" | "manifestFile"
>;

type EvaluationPrediction = {
  index: number;
  prompt: string;
  reference: string;
  prediction: string;
  latencyMs: number;
  metricResults: unknown[];
  targetId?: string;
  resolvedModel: string | null;
  usage: unknown;
  error: string | null;
};

type EvaluationMetricSummary = Array<{
  id: string;
  status: string;
  value: number | null;
  evaluatorIds: string[];
}>;

export function writeFineTuneEvaluationArtifacts(input: {
  paths: EvaluationArtifactPaths;
  predictions: EvaluationPrediction[];
  savePredictions: boolean;
  adapter: AgentFineTuneAdapterArtifact;
  jobId?: string;
  dataset: AgentFineTuneDataset;
  generatedAt: string;
  checkpointPath: string;
  checkpointSelectionSource: string;
  requestedMetrics: string[];
  metricSummary: EvaluationMetricSummary;
  metrics: NonNullable<AgentFineTuneOperation["metrics"]>;
}) {
  if (input.savePredictions) {
    writeFileSync(
      input.paths.predictionsFile,
      `${input.predictions.map((row) => JSON.stringify(row)).join("\n")}\n`,
      "utf8",
    );
  }
  const report = [
    `# Adapter Evaluation: ${input.adapter.adapterName}`,
    "",
    `Generated: ${input.generatedAt}`,
    "",
    `- Adapter: ${input.adapter.id}`,
    `- Dataset: ${input.dataset.label}`,
    `- Samples: ${input.metrics.sampleCount}`,
    `- Checkpoint: ${input.checkpointPath}`,
    `- Checkpoint selection: ${input.checkpointSelectionSource}`,
    `- Metric contract: ${input.metrics.evaluationMetricSchemaVersion}`,
    ...input.metricSummary.map(
      (metric) =>
        `- ${metric.id}: ${metric.status === "scored" ? metric.value : "unavailable"} (${metric.evaluatorIds.join(", ")})`,
    ),
    "",
    "## Sample predictions",
    "",
    ...(input.savePredictions
      ? input.predictions
          .slice(0, 8)
          .flatMap((row) => [
            `### ${row.index + 1}`,
            "",
            `Prompt: ${truncatePreview(row.prompt, 220)}`,
            "",
            row.error
              ? `Skipped: ${truncatePreview(row.error, 260)}`
              : `Prediction: ${truncatePreview(row.prediction, 260)}`,
            "",
          ])
      : ["Prediction retention was disabled for this evaluation."]),
  ].join("\n");
  writeFileSync(input.paths.reportFile, report, "utf8");
  const manifest = {
    kind: "first-llm-studio-finetune-operation",
    operationKind: "evaluation",
    generatedAt: input.generatedAt,
    adapter: input.adapter,
    jobId: input.jobId,
    dataset: input.dataset,
    checkpoint: {
      path: input.checkpointPath,
      selectionSource: input.checkpointSelectionSource,
    },
    requestedMetrics: input.requestedMetrics,
    metricSummary: input.metricSummary,
    metrics: input.metrics,
  };
  writeFileSync(
    input.paths.manifestFile,
    JSON.stringify(manifest, null, 2),
    "utf8",
  );
  return [
    artifactFor(input.paths.reportFile, "Evaluation report", "text/markdown"),
    ...(input.savePredictions
      ? [
          artifactFor(
            input.paths.predictionsFile,
            "Predictions JSONL",
            "application/jsonl",
          ),
        ]
      : []),
    artifactFor(
      input.paths.manifestFile,
      "Operation manifest",
      "application/json",
    ),
  ];
}
