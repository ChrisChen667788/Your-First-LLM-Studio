import { writeFileSync } from "node:fs";
import path from "node:path";
import type { AgentFineTuneAdapterArtifact } from "@/lib/agent/types";

export type FineTuneExportPublishChecklist = {
  licenseReviewed: boolean;
  datasetAttributionReviewed: boolean;
  secretScanStatus: string;
  samplePromptCount: number;
  knownLimitationsRecorded: boolean;
};

export function writeFineTuneExportDocuments(input: {
  exportDir: string;
  adapter: AgentFineTuneAdapterArtifact;
  datasetId?: string;
  generatedAt: string;
  exportFormat: string;
  quantization: string;
  publishTarget: string;
  hubId?: string;
  includeDatasetCard: boolean;
  licenseReviewed: boolean;
  datasetAttributionReviewed: boolean;
  secretScanStatus: string;
  samplePrompts: string[];
  knownLimitations: string;
  knownLimitationsRecorded: boolean;
}) {
  const modelCardFile = path.join(input.exportDir, "MODEL_CARD.md");
  const datasetCardFile = path.join(input.exportDir, "DATASET_CARD.md");
  const publishChecklistFile = path.join(input.exportDir, "PUBLISH_CHECKLIST.md");
  const exportManifestFile = path.join(
    input.exportDir,
    "adapter-export-manifest.json",
  );
  writeFileSync(
    modelCardFile,
    [
      `# ${input.adapter.adapterName}`,
      "",
      "This export was prepared by First LLM Studio.",
      "",
      `- Base target: ${input.adapter.baseTargetLabel || input.adapter.baseTargetId || "--"}`,
      `- Adapter source: ${input.adapter.outputDir}`,
      `- Export format: ${input.exportFormat}`,
      `- Quantization: ${input.quantization}`,
      `- Publish target: ${input.publishTarget}`,
      `- Hub ID: ${input.hubId?.trim() || "--"}`,
      "",
      "## Sample prompts",
      "",
      ...(input.samplePrompts.length
        ? input.samplePrompts.map((prompt) => `- ${prompt}`)
        : ["- Add at least one representative prompt before publishing."]),
      "",
      "## Known limitations",
      "",
      input.knownLimitations,
      "",
      "## Recommended validation",
      "",
      "Run Compare against the base lane, then Benchmark with the same output contract before publishing.",
      "",
    ].join("\n"),
    "utf8",
  );
  if (input.includeDatasetCard) {
    writeFileSync(
      datasetCardFile,
      [
        `# Dataset card for ${input.adapter.adapterName}`,
        "",
        `Source job: ${input.adapter.jobId}`,
        `Dataset ID: ${input.datasetId || "--"}`,
        "",
        "Review license, PII, duplication, and schema conversion notes before sharing.",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  const publishChecklist: FineTuneExportPublishChecklist = {
    licenseReviewed: input.licenseReviewed,
    datasetAttributionReviewed: input.datasetAttributionReviewed,
    secretScanStatus: input.secretScanStatus,
    samplePromptCount: input.samplePrompts.length,
    knownLimitationsRecorded: input.knownLimitationsRecorded,
  };
  const publishChecklistStatus =
    publishChecklist.licenseReviewed &&
    publishChecklist.datasetAttributionReviewed &&
    publishChecklist.secretScanStatus === "passed" &&
    publishChecklist.samplePromptCount > 0 &&
    publishChecklist.knownLimitationsRecorded
      ? "PASS"
      : "HOLD";
  writeFileSync(
    publishChecklistFile,
    [
      `# Publish Checklist: ${input.adapter.adapterName}`,
      "",
      `Generated: ${input.generatedAt}`,
      "",
      `- Publish target: ${input.publishTarget}`,
      `- License reviewed: ${publishChecklist.licenseReviewed ? "yes" : "no"}`,
      `- Dataset attribution reviewed: ${publishChecklist.datasetAttributionReviewed ? "yes" : "no"}`,
      `- Secret scan status: ${publishChecklist.secretScanStatus}`,
      `- Sample prompts: ${publishChecklist.samplePromptCount}`,
      `- Known limitations recorded: ${publishChecklist.knownLimitationsRecorded ? "yes" : "no"}`,
      "",
      "## Release gate",
      "",
      publishChecklistStatus === "PASS"
        ? "PASS: Ready for a publication rehearsal."
        : "HOLD: Complete the missing publish checklist items before public release.",
      "",
    ].join("\n"),
    "utf8",
  );
  return {
    modelCardFile,
    datasetCardFile,
    publishChecklistFile,
    exportManifestFile,
    publishChecklist,
    publishChecklistStatus,
  };
}

export function writeFineTuneExportPackageManifest(input: {
  filePath: string;
  generatedAt: string;
  adapter: AgentFineTuneAdapterArtifact;
  outputDir: string;
  exportFormat: string;
  quantization: string;
  maxShardSizeGb: number;
  hubId?: string;
  includeDatasetCard: boolean;
  publishTarget: string;
  publishChecklist: FineTuneExportPublishChecklist;
  samplePrompts: string[];
  knownLimitations: string;
  packageReceipt: unknown;
}) {
  writeFileSync(
    input.filePath,
    JSON.stringify(
      {
        kind: "first-llm-studio-adapter-export",
        generatedAt: input.generatedAt,
        adapter: input.adapter,
        outputDir: input.outputDir,
        exportFormat: input.exportFormat,
        quantization: input.quantization,
        maxShardSizeGb: input.maxShardSizeGb,
        hubId: input.hubId?.trim() || null,
        includeDatasetCard: input.includeDatasetCard,
        publishTarget: input.publishTarget,
        publishChecklist: input.publishChecklist,
        samplePrompts: input.samplePrompts,
        knownLimitations: input.knownLimitations,
        package: input.packageReceipt,
      },
      null,
      2,
    ),
    "utf8",
  );
}
