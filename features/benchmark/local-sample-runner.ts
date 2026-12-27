import { privateLoopback } from "@/features/runtime/private-loopback";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT as DEFAULT_SYSTEM_PROMPT } from "./contracts";
import { readMlxMeasurement } from "./upgrade-performance";
import { runUserManagedChat } from "@/features/runtime/user-managed-chat";
import { modelReferenceDigest } from "@/lib/agent/model-reference";
import { probeLocalGateway } from "@/lib/agent/local-gateway";
import { getBenchmarkRunSignal } from "@/lib/agent/benchmark-run-control";
import { calculateTokenThroughputTps } from "@/lib/agent/metrics";
import { resolveSuggestedMaxTokens } from "@/lib/agent/providers";
import {
  ensureLocalBenchmarkGateway,
  restartLocalBenchmarkGateway,
} from "@/features/benchmark/run-local-prewarm";
import {
  fetchWithTimeout,
  streamTimingSource,
  readNdjsonStream,
} from "@/features/benchmark/run-network";
import { assertBenchmarkRunActive } from "@/features/benchmark/run-control";
import type {
  AgentBenchmarkSample,
  BenchmarkRuntimeEvidence,
  AgentProviderProfile,
  AgentThinkingMode,
  ResolvedTarget,
} from "@/lib/agent/types";

const MATH_SYSTEM_PROMPT = "Solve the problem directly in at most six concise sentences. Always finish with exactly one LaTeX final-answer line using \\boxed{...}.";


const LOCAL_BENCHMARK_STREAM_TIMEOUT_MS = 300000;

type LocalBenchmarkSampleRunnerOptions = {
  privateRun?: boolean;
  legacyOllama?: boolean;
  singleAttempt?: boolean;
  ensureGateway?: boolean;
  personalOutputBudget?: boolean;
  workloadId?: string;
  thinkingMode?: AgentThinkingMode;
  runId?: string;
};

function buildLocalBenchmarkExtraBody(
  target: ResolvedTarget,
  thinkingMode: AgentThinkingMode = "standard",
) {
  if (target.execution !== "local") {
    return undefined;
  }
  if (
    target.id !== "local-qwen35-4b-4bit" &&
    target.id !== "local-qwen35-0.8b-4bit" && !(target.adapterId && /qwen3/i.test(target.sourceRepoId || ""))
  ) {
    return undefined;
  }
  return {
    chat_template_kwargs: {
      enable_thinking: thinkingMode === "thinking",
    },
  };
}

function buildLocalBenchmarkRequest(input: {
  personalOutputBudget?: boolean;
  target: ResolvedTarget;
  prompt: string;
  maxTokens: number;
  contextWindow: number;
  thinkingMode: AgentThinkingMode;
  workloadId?: string;
}) {
  const localExtraBody = buildLocalBenchmarkExtraBody(input.target, input.thinkingMode);

  return {
    url: `${input.target.resolvedBaseUrl.replace(/\/v1$/, "")}/v1/chat/completions/stream`,
    init: {
      method: "POST",
      // A 307/308 could otherwise forward private prompts beyond the verified gateway.
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: input.target.resolvedModel,
        messages: [
          {
            role: "system",
            content:
              input.workloadId === "math-500-qualified"
                ? MATH_SYSTEM_PROMPT
                : DEFAULT_SYSTEM_PROMPT,
          },
          { role: "user", content: input.prompt },
        ],
        max_tokens: input.maxTokens,
        ...(input.personalOutputBudget && { personal_benchmark: true }),
        context_window: input.contextWindow,
        ...(localExtraBody ? { extra_body: localExtraBody } : {}),
      }),
    } satisfies RequestInit,
  };
}

async function requestLocalBenchmarkStream(input: {
  privateRun?: boolean;
  singleAttempt?: boolean;
  personalOutputBudget?: boolean;
  target: ResolvedTarget;
  prompt: string;
  maxTokens: number;
  contextWindow: number;
  thinkingMode: AgentThinkingMode;
  runId?: string;
  workloadId?: string;
}) {
  const request = buildLocalBenchmarkRequest(input);
  const runSignal = input.runId ? getBenchmarkRunSignal(input.runId) : undefined;

  try {
    return await fetchWithTimeout(
      request.url,
      request.init,
      LOCAL_BENCHMARK_STREAM_TIMEOUT_MS,
      runSignal,
      input.privateRun ? privateLoopback : undefined,
    );
  } catch (error) {
    if (input.singleAttempt || input.privateRun) throw error;
    if (input.runId) {
      assertBenchmarkRunActive(input.runId);
    }

    const reachable = await probeLocalGateway(input.target.resolvedBaseUrl, 5000);
    if (!reachable) {
      const restarted = await restartLocalBenchmarkGateway(input.target.resolvedBaseUrl);
      if (!restarted) {
        throw new Error("Local gateway restart timed out before retrying benchmark.");
      }
    }

    return fetchWithTimeout(
      request.url,
      request.init,
      LOCAL_BENCHMARK_STREAM_TIMEOUT_MS,
      runSignal,
    );
  }
}

export async function runLocalBenchmarkSample(
  target: ResolvedTarget,
  contextWindow: number,
  maxTokens: number,
  prompt: string,
  providerProfile: AgentProviderProfile,
  options?: LocalBenchmarkSampleRunnerOptions,
): Promise<AgentBenchmarkSample> {
  const startedAt = Date.now();
  let firstTokenLatencyMs: number | null = null;
  let visibleLatency: number | null = null;
  let completionTokens = 0;
  let totalTokens = 0;
  let outputBuffer = "";
  let receivedDone = false;
  const runtimeEvidence: BenchmarkRuntimeEvidence = {};
  let finishReason = "unknown";
  const thinkingMode = options?.thinkingMode || "standard";
  const suggestedMaxTokens = resolveSuggestedMaxTokens({
    target,
    enableTools: false,
    input: prompt,
    providerProfile,
    thinkingMode,
    requestedMaxTokens: maxTokens,
  });
  const effectiveMaxTokens =
    options?.personalOutputBudget ? maxTokens : options?.workloadId === "math-500-qualified"
      ? Math.max(suggestedMaxTokens, Math.min(maxTokens, 1024))
      : suggestedMaxTokens;

  try {
    if (target.runtimeOwnership === "user-managed") {
      const reply = await runUserManagedChat({
        target, maxTokens: effectiveMaxTokens,
        privateRun: options?.privateRun,
        standardBenchmark: options?.personalOutputBudget && !options.legacyOllama && options.thinkingMode === "standard",
        messages: [
          { role: "system", content: options?.workloadId === "math-500-qualified" ? MATH_SYSTEM_PROMPT : DEFAULT_SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        signal: options?.runId ? getBenchmarkRunSignal(options.runId) : undefined,
      });
      const latencyMs = Date.now() - startedAt;
      const completionTokens = reply.usage?.completionTokens ?? 0;
      return {
        run: 0, firstTokenLatencyMs: reply.firstTokenLatencyMs, firstVisibleTokenLatencyMs: reply.firstVisibleTokenLatencyMs, latencyMs,
        completionTokens, totalTokens: reply.usage?.totalTokens ?? 0,
        tokenThroughputTps: calculateTokenThroughputTps(completionTokens, latencyMs, reply.firstTokenLatencyMs) ?? null,
        outputText: reply.content, outputPreview: reply.content.slice(0, 400),
        finishReason: reply.finishReason || "unknown", outputBudgetTokens: effectiveMaxTokens, runtimeEvidence: {
          ...reply.runtimeEvidence, actualModel: reply.actualModel, nativeDecodeTokensPerSecond: reply.nativeDecodeTps,
          inputTokens: reply.usage?.nativeUsage?.[0]?.fields.prompt_tokens,
        },
        ok: true,
      };
    }
    const ensureResult =
      options?.ensureGateway === false
        ? { ok: true, reason: "Skipped per-sample ensure because the gateway was prewarmed." }
        : await ensureLocalBenchmarkGateway(target.resolvedBaseUrl);
    if (!ensureResult.ok) {
      return {
        run: 0,
        firstTokenLatencyMs: null,
        latencyMs: Date.now() - startedAt,
        completionTokens: 0,
        totalTokens: 0,
        tokenThroughputTps: null,
        ok: false,
        warning: ensureResult.reason,
      };
    }

    const response = await requestLocalBenchmarkStream({
      privateRun: options?.privateRun,
      singleAttempt: options?.singleAttempt,
      target,
      personalOutputBudget: options?.personalOutputBudget,
      prompt,
      maxTokens: effectiveMaxTokens,
      contextWindow,
      thinkingMode,
      runId: options?.runId,
      workloadId: options?.workloadId,
    });

    if (!response.ok) {
      return {
        run: 0,
        firstTokenLatencyMs: null,
        latencyMs: Date.now() - startedAt,
        completionTokens: 0,
        totalTokens: 0,
        tokenThroughputTps: null,
        ok: false,
        warning: await response.text(),
      };
    }

    const timing = streamTimingSource(response);
    runtimeEvidence.streamSource = timing;
    await readNdjsonStream(response, async (payload) => {
      if (receivedDone) throw new Error("Unexpected data after completion.");
      if (payload.type === "error") throw new Error(String(payload.error || "Local stream failed."));
      if (payload.type === "delta" && typeof payload.delta === "string" && payload.delta &&
          timing !== "buffered" && timing !== "non-stream") {
        firstTokenLatencyMs ??= Date.now() - startedAt;
        if (payload.delta.trim()) visibleLatency ??= Date.now() - startedAt;
      }
      if (payload.type === "delta" && typeof payload.delta === "string") {
        outputBuffer += payload.delta;
      }
      if (payload.type === "done") {
        receivedDone = true;
        if (payload.stream_source === "buffered") {
          firstTokenLatencyMs = visibleLatency = null;
          runtimeEvidence.streamSource = "buffered";
        } else if (payload.stream_source === "upstream" && timing === "observed") {
          runtimeEvidence.streamSource = "upstream";
        }
        if (typeof payload.template_sha256 === "string" && /^[0-9a-f]{64}$/.test(payload.template_sha256))
          runtimeEvidence.templateSha256 = payload.template_sha256;
        if (typeof payload.actual_output_budget === "number" && Number.isSafeInteger(payload.actual_output_budget) && payload.actual_output_budget>0)
          runtimeEvidence.actualOutputBudget = payload.actual_output_budget;
        Object.assign(runtimeEvidence, readMlxMeasurement(payload.measurement));
        const measurement = payload.measurement as Record<string, unknown> | undefined;
        if (measurement?.adapter_id === null || typeof measurement?.adapter_id === "string") runtimeEvidence.actualAdapterId = measurement.adapter_id;
        if (measurement?.adapter_digest === null || typeof measurement?.adapter_digest === "string") runtimeEvidence.actualAdapterDigest = measurement.adapter_digest;
        if (typeof payload.runtime_fingerprint === "string") runtimeEvidence.runtimeFingerprint = payload.runtime_fingerprint;
        if (typeof payload.model === "string") runtimeEvidence.actualModel = payload.model;
        if (typeof payload.artifact_revision === "string") runtimeEvidence.actualArtifactRevision = payload.artifact_revision;
        else if (typeof payload.repo === "string" && payload.repo) runtimeEvidence.actualArtifactRevision = modelReferenceDigest(payload.repo);
        if (typeof payload.quantization === "string") runtimeEvidence.actualQuantization = payload.quantization;
        if (typeof payload.effective_context_window === "number" && payload.effective_context_window > 0) {
          runtimeEvidence.effectiveContextWindow = payload.effective_context_window;
        }
        if (payload.effective_thinking_mode === "standard" || payload.effective_thinking_mode === "thinking") {
          runtimeEvidence.effectiveThinkingMode = payload.effective_thinking_mode;
        }
        if (typeof payload.finish_reason === "string" && payload.finish_reason) finishReason = payload.finish_reason;
        const usage = payload.usage as Record<string, unknown> | undefined;
        completionTokens = typeof usage?.completion_tokens === "number" ? usage.completion_tokens : 0;
        totalTokens = typeof usage?.total_tokens === "number" ? usage.total_tokens : 0;
        if (typeof payload.content === "string") {
          outputBuffer = payload.content;
        }
        if (firstTokenLatencyMs === null && outputBuffer && runtimeEvidence.streamSource !== "buffered")
          runtimeEvidence.streamSource = "non-stream";
      }
    }, LOCAL_BENCHMARK_STREAM_TIMEOUT_MS);

    if (!receivedDone) throw new Error("Local gateway stream ended before its final event.");
    const latencyMs = Date.now() - startedAt;
    const tokenThroughputTps =
      calculateTokenThroughputTps(completionTokens, latencyMs, firstTokenLatencyMs) ?? null;

    return {
      run: 0,
      firstTokenLatencyMs,
      firstVisibleTokenLatencyMs: visibleLatency,
      latencyMs,
      completionTokens,
      totalTokens,
      tokenThroughputTps,
      runtimeEvidence,
      outputText: outputBuffer,
      outputBudgetTokens: effectiveMaxTokens,
      finishReason,
      outputPreview: outputBuffer.trim().slice(0, 400),
      ok: true,
    };
  } catch (error) {
    if (options?.runId) {
      assertBenchmarkRunActive(options.runId);
    }
    return {
      run: 0,
      firstTokenLatencyMs: null,
      latencyMs: Date.now() - startedAt,
      completionTokens: 0,
      totalTokens: 0,
      tokenThroughputTps: null,
      outputPreview: "",
      ok: false,
      ...(options?.singleAttempt && { dispatchUnknown: true }),
      warning: error instanceof Error ? error.message : "Unknown benchmark error.",
    };
  }
}
