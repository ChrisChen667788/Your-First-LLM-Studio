import { createHash } from "node:crypto";
import type {
  AgentBenchmarkResult, AgentBenchmarkSample, AgentThinkingMode, BenchmarkModelIdentity, BenchmarkRuntimeEvidence, ResolvedTarget,
} from "@/lib/agent/types";

function consensus<K extends keyof BenchmarkRuntimeEvidence>(samples: AgentBenchmarkSample[], key: K) {
  const successful = samples.filter((sample) => sample.ok);
  const first = successful[0]?.runtimeEvidence?.[key];
  return first !== undefined && successful.every((sample) => sample.runtimeEvidence?.[key] === first) ? first : null;
}

export function benchmarkModelIdentity(
  target: ResolvedTarget, requestedContextWindow: number, requestedThinkingMode: AgentThinkingMode, samples: AgentBenchmarkSample[] = [],
): BenchmarkModelIdentity {
  // Keep local paths and endpoint credentials out of history summaries.
  const variantKey = createHash("sha256").update(JSON.stringify([
    target.id, target.resolvedBaseUrl, target.resolvedModel, target.sourcePath, target.sourceRepoId,
    target.quantizationLabel, target.artifactRevision, target.adapterId, target.adapterPath, ...(target.adapterDigest ? [target.adapterDigest] : []),
  ])).digest("hex");
  return {
    legacyUnverifiedSamples: samples.filter((sample) => sample.legacyIdentityUnverified).length,
    variantKey, requestedModel: target.resolvedModel, provider: target.providerLabel,
    repository: target.sourceRepoId, quantization: target.quantizationLabel, artifactRevision: target.artifactRevision,
    adapterId: target.adapterId, adapterDigest: target.adapterDigest, requestedContextWindow, requestedThinkingMode,
    actualModel: consensus(samples, "actualModel"), actualArtifactRevision: consensus(samples, "actualArtifactRevision"),
    actualQuantization: consensus(samples, "actualQuantization"),
    effectiveContextWindow: consensus(samples, "effectiveContextWindow"), effectiveThinkingMode: consensus(samples, "effectiveThinkingMode"),
  };
}

export function sameBenchmarkVariant(left: AgentBenchmarkResult, right: AgentBenchmarkResult) {
  const a = left.modelIdentity;
  const b = right.modelIdentity;
  if (!a || !b || a.legacyUnverifiedSamples || b.legacyUnverifiedSamples || a.variantKey !== b.variantKey || !a.actualModel || a.actualModel !== b.actualModel) return false;
  if (left.execution === "local" && !(a.actualArtifactRevision || a.actualQuantization || a.artifactRevision || a.quantization)) return false;
  return a.requestedContextWindow === b.requestedContextWindow && a.requestedThinkingMode === b.requestedThinkingMode &&
    a.actualArtifactRevision === b.actualArtifactRevision && a.actualQuantization === b.actualQuantization &&
    a.effectiveContextWindow === b.effectiveContextWindow && a.effectiveThinkingMode === b.effectiveThinkingMode;
}
