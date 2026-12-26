import type { FineTuneAdapterExportInput } from "@/features/finetune/contracts";
import crypto from "crypto";
import { mkdirSync } from "fs";
import path from "path";
import { writeFineTuneExportArtifacts } from "./export-artifacts";
import { getOperationPaths } from "./repository";
import { normalizeUserPathInput } from "./store-internal";
import { resolveFineTuneAdapter } from "./operation-shared";
import { buildFineTuneAdapterPackage } from "./export-package-service";
import { pinFineTuneExportRecovery } from "./export-recovery";
import {
  writeFineTuneExportDocuments,
  writeFineTuneExportPackageManifest,
} from "./export-documents";
import { completeFineTuneOperation } from "./operation-lifecycle";

export function runFineTuneAdapterExport(input: FineTuneAdapterExportInput) {
  const { adapter, job } = resolveFineTuneAdapter(input.adapterId);
  const recovery = pinFineTuneExportRecovery(job);
  const id = `ft-op-export-${crypto.randomUUID()}`;
  const paths = getOperationPaths("export-adapter", id);
  const exportDir = input.outputDir?.trim()
    ? path.resolve(normalizeUserPathInput(input.outputDir))
    : path.join(paths.outputDir, "adapter-export");
  mkdirSync(paths.outputDir, { recursive: true });
  mkdirSync(exportDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  const exportFormat = input.exportFormat?.trim() || "adapter-bundle";
  const quantization = input.quantization?.trim() || "none";
  if (exportFormat !== "adapter-bundle" || quantization !== "none") {
    throw new Error(
      `Real ${exportFormat}/${quantization} export is unavailable. Use adapter-bundle/none, or configure a verified merge and quantization executor.`,
    );
  }
  const requestedPublishTarget = input.publishTarget?.trim() || "local";
  const publishTarget = ["huggingface", "modelscope", "local"].includes(
    requestedPublishTarget,
  )
    ? requestedPublishTarget
    : "local";
  const requestedSecretScanStatus = input.secretScanStatus?.trim() || "not-run";
  const secretScanStatus = ["not-run", "passed", "needs-review"].includes(
    requestedSecretScanStatus,
  )
    ? requestedSecretScanStatus
    : "not-run";
  const samplePrompts = (input.samplePrompts || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 12);
  const knownLimitations =
    input.knownLimitations?.trim() ||
    "No limitations were recorded in the export wizard.";
  const exportDocuments = writeFineTuneExportDocuments({
    exportDir,
    adapter,
    datasetId: job?.datasetId,
    generatedAt,
    exportFormat,
    quantization,
    publishTarget,
    hubId: input.hubId,
    includeDatasetCard: Boolean(input.includeDatasetCard),
    licenseReviewed: Boolean(input.licenseReviewed),
    datasetAttributionReviewed: Boolean(input.datasetAttributionReviewed),
    secretScanStatus,
    samplePrompts,
    knownLimitations,
    knownLimitationsRecorded: Boolean(input.knownLimitations?.trim()),
  });
  const {
    modelCardFile,
    datasetCardFile,
    publishChecklistFile,
    exportManifestFile,
    publishChecklist,
    publishChecklistStatus,
  } = exportDocuments;
  const packageReceipt = buildFineTuneAdapterPackage({
    adapterName: adapter.adapterName,
    baseTargetId: adapter.baseTargetId,
    outputDir: adapter.outputDir,
    bestCheckpointPath: adapter.bestCheckpoint?.path,
    trainingConfigPath: adapter.configFile,
    destinationDir: exportDir,
    recovery,
    extraFiles: [
      {
        source: modelCardFile,
        relativePath: "MODEL_CARD.md",
        role: "card",
      },
      {
        source: publishChecklistFile,
        relativePath: "PUBLISH_CHECKLIST.md",
        role: "evidence",
      },
      ...(input.includeDatasetCard
        ? [
            {
              source: datasetCardFile,
              relativePath: "DATASET_CARD.md",
              role: "card" as const,
            },
          ]
        : []),
    ],
  });
  writeFineTuneExportPackageManifest({
    filePath: exportManifestFile,
    generatedAt,
    adapter,
    outputDir: exportDir,
    exportFormat,
    quantization,
    maxShardSizeGb: Math.max(1, Math.min(input.maxShardSizeGb || 5, 100)),
    hubId: input.hubId,
    includeDatasetCard: Boolean(input.includeDatasetCard),
    publishTarget,
    publishChecklist,
    samplePrompts,
    knownLimitations,
    packageReceipt,
  });
  const artifacts = writeFineTuneExportArtifacts({
    paths,
    adapter,
    generatedAt,
    exportDir,
    exportFormat,
    quantization,
    publishTarget,
    includeDatasetCard: Boolean(input.includeDatasetCard),
    documents: exportDocuments,
    packageReceipt,
  });
  const verificationMetadata = {
    publishChecklistStatus,
    licenseReviewed: publishChecklist.licenseReviewed,
    datasetAttributionReviewed: publishChecklist.datasetAttributionReviewed,
    secretScanStatus: publishChecklist.secretScanStatus,
    samplePromptCount: publishChecklist.samplePromptCount,
    knownLimitationsRecorded: publishChecklist.knownLimitationsRecorded,
    selectedCheckpointFile: packageReceipt.source.selectedCheckpointFile,
    packageArchive: packageReceipt.archivePath,
    packageArchiveSha256: packageReceipt.archiveSha256,
    packageReadBackVerified: packageReceipt.readBack.verified,
    packageRollbackVerified: packageReceipt.readBack.rollbackVerified,
  };
  const operation = completeFineTuneOperation({
    operation: {
      id,
      kind: "export-adapter",
      status: "completed",
      title: `Export · ${adapter.adapterName}`,
      adapterId: adapter.id,
      jobId: adapter.jobId,
      outputDir: paths.outputDir,
      summary: `Exported and verified ${exportFormat} bytes in ${exportDir}.`,
      metrics: {
        maxShardSizeGb: Math.max(1, Math.min(input.maxShardSizeGb || 5, 100)),
      },
      artifacts,
      metadata: {
        ...verificationMetadata,
        exportDir,
        exportFormat,
        quantization,
        hubId: input.hubId?.trim() || "",
        publishTarget,
        checkpointSelection: packageReceipt.source.selection,
        packageArchiveBytes: packageReceipt.archiveBytes,
        packagePayloadDigest: packageReceipt.payloadDigest,
        recoveryStatus: packageReceipt.recovery?.status || "hold-unpinned",
        recoveryManifestDigest: packageReceipt.recovery?.manifestDigest || "",
        recoveryScope: packageReceipt.recovery?.scope || "none",
        recoveryNextAction: packageReceipt.recovery
          ? ""
          : "Legacy/unpinned export only. Keep these artifacts; rerun as a new job with a local pinned model and export its exact evaluated checkpoint before requesting recovery verification.",
        resumeExecuted: false,
      },
    },
    event: {
      title: "Adapter export verified",
      metadata: {
        adapterId: adapter.id,
        exportDir,
        publishTarget,
        ...verificationMetadata,
      },
    },
  });
  return operation;
}
