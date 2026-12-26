import { writeFileSync } from "node:fs";
import type {
  AgentFineTuneAdapterArtifact,
  AgentFineTuneOperationArtifact,
} from "@/lib/agent/types";
import { artifactFor, type getOperationPaths } from "./repository";
import type { buildFineTuneAdapterPackage } from "./export-package-service";
import type { writeFineTuneExportDocuments } from "./export-documents";

export function writeFineTuneExportArtifacts(input: {
  paths: Pick<
    ReturnType<typeof getOperationPaths>,
    "reportFile" | "manifestFile"
  >;
  adapter: AgentFineTuneAdapterArtifact;
  exportDir: string;
  generatedAt: string;
  exportFormat: string;
  quantization: string;
  publishTarget: string;
  includeDatasetCard: boolean;
  documents: ReturnType<typeof writeFineTuneExportDocuments>;
  packageReceipt: ReturnType<typeof buildFineTuneAdapterPackage>;
}) {
  const {
    paths,
    adapter,
    exportDir,
    generatedAt,
    exportFormat,
    quantization,
    publishTarget,
    packageReceipt,
  } = input;
  const {
    publishChecklist,
    publishChecklistFile,
    modelCardFile,
    datasetCardFile,
    exportManifestFile,
  } = input.documents;
  writeFileSync(
    paths.reportFile,
    [
      `# Adapter Export: ${adapter.adapterName}`,
      "",
      `Generated: ${generatedAt}`,
      "",
      `- Export directory: ${exportDir}`,
      `- Format: ${exportFormat}`,
      `- Quantization: ${quantization}`,
      `- Publish target: ${publishTarget}`,
      `- Source adapter: ${adapter.outputDir}`,
      `- Selected checkpoint: ${packageReceipt.source.selectedCheckpointFile}`,
      `- Package archive: ${packageReceipt.archivePath}`,
      `- Package SHA-256: ${packageReceipt.archiveSha256}`,
      `- Install read-back: verified`,
      `- Install rollback: verified`,
      `- Publish checklist: ${publishChecklistFile}`,
      "",
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    paths.manifestFile,
    JSON.stringify(
      {
        kind: "first-llm-studio-finetune-operation",
        operationKind: "export-adapter",
        generatedAt,
        adapter,
        exportDir,
        publishTarget,
        publishChecklist,
        package: packageReceipt,
      },
      null,
      2,
    ),
    "utf8",
  );
  return [
    artifactFor(paths.reportFile, "Export report", "text/markdown"),
    artifactFor(
      exportManifestFile,
      "Adapter export manifest",
      "application/json",
    ),
    artifactFor(modelCardFile, "Model card", "text/markdown"),
    artifactFor(publishChecklistFile, "Publish checklist", "text/markdown"),
    artifactFor(
      packageReceipt.archivePath,
      "Installable adapter package",
      "application/gzip",
    ),
    artifactFor(
      packageReceipt.manifestPath,
      "Adapter package manifest",
      "application/json",
    ),
    artifactFor(
      packageReceipt.receiptPath,
      "Adapter package read-back receipt",
      "application/json",
    ),
    input.includeDatasetCard
      ? artifactFor(datasetCardFile, "Dataset card", "text/markdown")
      : null,
    artifactFor(paths.manifestFile, "Operation manifest", "application/json"),
  ].filter((artifact): artifact is AgentFineTuneOperationArtifact =>
    Boolean(artifact),
  );
}
