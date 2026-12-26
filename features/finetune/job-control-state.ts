import type { AgentFineTuneJob, AgentFineTuneOperation } from "@/lib/agent/types";

export function getFineTuneJobControls(job: AgentFineTuneJob, pending = false) {
  const active = job.status === "queued" || job.status === "running";
  const fresh = (job.status === "draft" || job.status === "staged") &&
    !job.startedAt && !job.completedAt && !job.launcherPid && !job.workerHeartbeatAt &&
    !job.bestCheckpoint && !job.checkpointEvents?.length && !job.curve?.length &&
    !(job.progress?.currentStep && job.progress.currentStep > 0);
  return {
    canStart: fresh && !pending,
    canRerun: !fresh && !active && !pending,
    showRerun: !fresh && !active,
    canResume: false as const,
  };
}

export function getFineTuneRecoveryStatus(operation: AgentFineTuneOperation) {
  if (operation.kind !== "export-adapter") return null;
  const metadata = operation.metadata;
  if (operation.status === "completed" && metadata?.recoveryStatus === "completed" &&
      metadata.recoveryScope === "local-artifact-recovery" && metadata.resumeExecuted === false &&
      typeof metadata.recoveryManifestDigest === "string" && /^[a-f0-9]{64}$/u.test(metadata.recoveryManifestDigest)) {
    return "recoveryArtifactsVerified" as const;
  }
  return metadata?.recoveryStatus === "hold-unpinned"
    ? "recoveryUnpinned" as const : "recoveryUnverified" as const;
}
