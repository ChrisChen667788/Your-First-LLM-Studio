import type { AgentBenchmarkSample } from "@/lib/agent/types";

type Answer = Pick<AgentBenchmarkSample, "outputTruncated" | "finishReason" | "runtimeEvidence">;

// A server may return a successful HTTP response and even a parseable JSON prefix at its token limit.
export function generationClipped(sample?: Answer | null): boolean {
  return Boolean(sample?.runtimeEvidence?.inputTruncated ||
    ["length", "max_tokens", "max_output_tokens"].includes(sample?.finishReason?.trim().toLowerCase() ?? ""));
}

// Archival can shorten text *after* the original scorer ran. Preserve the original
// score but never replay, vote on, or collect a partial copy as a complete answer.
export function isClippedAnswer(sample?: Answer | null): boolean {
  return Boolean(sample?.outputTruncated || generationClipped(sample));
}
