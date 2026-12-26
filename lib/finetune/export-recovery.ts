import { existsSync } from "node:fs";
import path from "node:path";
import type { AgentFineTuneJob } from "@/lib/agent/types";
import {
  captureFineTuneRecoveryIdentity,
  pinFineTuneRecoveryArtifacts,
  readFineTuneRecoveryBundle,
  readFineTuneRunProvenance,
  RUN_PROVENANCE_FILE,
} from "./recovery-service";
import { readRecipes } from "./repository";
import { VENV_PYTHON, WORKER_SCRIPT } from "./store-internal";
import { listFineTuneTargetOptions, resolveBaseModelRef } from "./target-service";
import { readDatasets } from "./dataset-service";

export function pinFineTuneExportRecovery(job?: AgentFineTuneJob) {
  if (
    !job ||
    !existsSync(path.join(job.bundlePath, RUN_PROVENANCE_FILE)) ||
    !readFineTuneRunProvenance(job.bundlePath, job.id).identity
  ) {
    return undefined;
  }

  const bundle = readFineTuneRecoveryBundle(job.bundlePath);
  const recipe = readRecipes().find((entry) => entry.id === job.recipeId);
  const target = listFineTuneTargetOptions().find(
    (entry) => entry.id === recipe?.baseTargetId,
  );
  const dataset = readDatasets().find(
    (entry) => entry.id === recipe?.datasetId,
  );
  if (!recipe || !target || !dataset || !job.bestCheckpoint?.path || !job.metricsFile) {
    throw new Error(
      "Recovery export requires pinned dependencies, checkpoint, and evaluation artifacts.",
    );
  }

  const checkpointPath = job.bestCheckpoint.path.endsWith(".safetensors")
    ? job.bestCheckpoint.path
    : path.join(job.bestCheckpoint.path, "adapters.safetensors");
  return pinFineTuneRecoveryArtifacts({
    root: job.bundlePath,
    jobId: job.id,
    identity: captureFineTuneRecoveryIdentity({
      bundle: {
        ...bundle,
        recipe,
        dataset,
        plan: {
          ...bundle.plan,
          modelRef: resolveBaseModelRef(target),
        },
      },
      python: VENV_PYTHON,
      worker: WORKER_SCRIPT,
    }),
    checkpointPath,
    step: job.bestCheckpoint.step,
    evaluationPath: job.metricsFile,
    adapterConfigPath: path.join(
      path.dirname(checkpointPath),
      "adapter_config.json",
    ),
  });
}
