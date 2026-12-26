import type { FineTuneDistillationInput } from "@/features/finetune/contracts";
import crypto from "crypto";
import { mkdirSync } from "fs";
import path from "path";
import { listServerAgentTargets } from "@/lib/agent/server-targets";
import { withTelemetrySpan } from "@/features/telemetry/trace-adapter";
import {
  saveFineTuneDataset,
  validateFineTuneDatasetFromPath,
} from "./dataset-service";
import { getOperationPaths } from "./repository";
import { normalizeUserPathInput } from "./store-internal";
import { generateFineTuneDistillationRows } from "./distillation-generation";
import {
  writeFineTuneDistillationArtifacts,
  writeFineTuneDistillationDatasetRows,
} from "./distillation-artifacts";
import { completeFineTuneOperation } from "./operation-lifecycle";

export async function runFineTuneDistillation(
  input: FineTuneDistillationInput,
) {
  return withTelemetrySpan(
    "finetune.distillation",
    {
      "finetune.teacher.target.id": input.teacherTargetId,
      "finetune.requested.samples": Math.max(1, input.sampleCount || 16),
      "finetune.reasoning.summary.enabled":
        input.includeReasoningTrace === true,
    },
    () => runFineTuneDistillationOperation(input),
  );
}

async function runFineTuneDistillationOperation(
  input: FineTuneDistillationInput,
) {
  const target = listServerAgentTargets().find(
    (entry) => entry.id === input.teacherTargetId,
  );
  if (!target) {
    throw new Error("Teacher target not found.");
  }
  const id = `ft-op-distill-${crypto.randomUUID()}`;
  const paths = getOperationPaths("distillation", id);
  mkdirSync(paths.outputDir, { recursive: true });
  const outputPath = input.outputPath?.trim()
    ? path.resolve(normalizeUserPathInput(input.outputPath))
    : paths.datasetFile;
  mkdirSync(path.dirname(outputPath), { recursive: true });
  const generatedAt = new Date().toISOString();
  const { rows, failures, sampleCount } =
    await generateFineTuneDistillationRows({
      target,
      generatedAt,
      sampleCount: input.sampleCount,
      seedPrompt: input.seedPrompt,
      includeReasoningTrace: input.includeReasoningTrace,
      generation: {
        maxNewTokens: input.maxNewTokens,
        temperature: input.temperature,
        topP: input.topP,
      },
    });
  writeFineTuneDistillationDatasetRows({ outputPath, rows });
  const validation = validateFineTuneDatasetFromPath(
    outputPath,
    "instruction-jsonl",
  );
  const dataset = saveFineTuneDataset({
    label: `Distilled teacher data · ${target.label}`,
    sourcePath: outputPath,
    format: "instruction-jsonl",
    sourceType: "community-import",
    sourceLabel: `Distillation builder · ${target.label}`,
    qualityWarnings: [
      "Teacher-generated synthetic data. Review factuality, licensing, diversity, and domain fit before training.",
    ],
    quality: {
      score: 76,
      licenseRisk: "unknown",
      downloadedRows: rows.length,
      convertedRows: rows.length,
      sampledRows: rows.length,
      duplicateRows: 0,
      skippedRows: 0,
      piiRiskRows: 0,
      schemaConversion: "generated instruction-jsonl starter rows",
      recommendedSteps: {
        min: Math.max(100, rows.length),
        max: Math.max(400, rows.length * 4),
        label:
          "Teacher data should be manually reviewed before a promotion run.",
      },
    },
  });
  const artifacts = writeFineTuneDistillationArtifacts({
    paths,
    outputPath,
    rows,
    failures,
    target,
    dataset,
    validation,
    generatedAt,
    sampleCount,
  });
  const operation = completeFineTuneOperation({
    operation: {
      id,
      kind: "distillation",
      status: "completed",
      title: `Teacher distillation · ${target.label}`,
      datasetId: dataset.id,
      targetId: target.id,
      outputDir: paths.outputDir,
      summary: `Generated ${rows.length}/${sampleCount} real teacher instruction rows for ${target.label}.`,
      metrics: {
        sampleCount: rows.length,
        requestedSampleCount: sampleCount,
        failedSampleCount: failures.length,
        validationOk: validation.ok,
        temperature: Math.max(0, Math.min(input.temperature ?? 0.7, 2)),
        topP: Math.max(0.01, Math.min(input.topP ?? 0.9, 1)),
        maxNewTokens: Math.max(64, Math.min(input.maxNewTokens || 512, 4096)),
      },
      artifacts,
      metadata: {
        teacherTargetId: target.id,
        outputPath,
        includeReasoningTrace: Boolean(input.includeReasoningTrace),
      },
    },
    event: {
      title: "Teacher distillation dataset generated",
      targetIds: [target.id],
      metadata: {
        datasetId: dataset.id,
        outputPath,
      },
    },
  });
  return { operation, dataset, validation };
}
