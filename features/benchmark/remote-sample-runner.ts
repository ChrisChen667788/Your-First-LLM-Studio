import { getBenchmarkRunSignal } from "@/lib/agent/benchmark-run-control";
import {
  getRemoteBenchmarkProviderKind,
  getRemoteBenchmarkRetryDelayMs,
  resolveRemoteBenchmarkPolicy,
} from "@/lib/agent/benchmark-remote-policy";
import { calculateTokenThroughputTps } from "@/lib/agent/metrics";
import {
  buildOpenAICompatibleRequestShape,
  buildOpenAICompatibleTokenLimit,
  buildProviderOutputContract,
  resolveSuggestedMaxTokens,
} from "@/lib/agent/providers";
import { assertBenchmarkRunActive } from "@/features/benchmark/run-control";
import { isRetryableRemoteBenchmarkFailure } from "@/features/benchmark/run-network";
import { evaluationStream } from "@/features/runtime/evaluation-stream";
import { ProviderResponseError, requestProviderText } from "@/lib/agent/provider-response";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  AgentBenchmarkMediaAsset,
  AgentBenchmarkSample,
  AgentProviderProfile,
  AgentThinkingMode,
  ResolvedTarget,
} from "@/lib/agent/types";

const REMOTE_BENCHMARK_MAX_ATTEMPTS = 6;

type RemoteBenchmarkSampleRunnerOptions = {
  workloadId?: string;
  thinkingMode?: AgentThinkingMode;
  runId?: string;
  media?: AgentBenchmarkMediaAsset[];
};

export function buildRemoteBenchmarkUserContent(
  prompt: string,
  media: AgentBenchmarkMediaAsset[] | undefined,
) {
  if (!media?.length) return prompt;
  const content: Array<Record<string, unknown>> = [
    { type: "text", text: prompt },
  ];
  for (const asset of media) {
    if (asset.type === "image") {
      content.push({
        type: "image_url",
        image_url: {
          url: asset.url,
          ...(asset.detail ? { detail: asset.detail } : {}),
        },
      });
    } else if (asset.type === "video") {
      content.push({
        type: "video_url",
        video_url: {
          url: asset.url,
          ...(asset.detail ? { detail: asset.detail } : {}),
          ...(typeof asset.fps === "number" ? { fps: asset.fps } : {}),
          ...(typeof asset.maxLongSidePixel === "number"
            ? { max_long_side_pixel: asset.maxLongSidePixel }
            : {}),
        },
      });
    }
  }
  return content;
}

async function requestRemoteStream(
  url: string,
  init: RequestInit,
  stream: ReturnType<typeof evaluationStream>,
  policy: ReturnType<typeof resolveRemoteBenchmarkPolicy>,
  startedAt: number,
) {
  const deadline = new AbortController();
  const signal = init.signal ? AbortSignal.any([init.signal, deadline.signal]) : deadline.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function arm() {
    clearTimeout(timer);
    const waiting = !stream.started;
    const remaining = waiting ? policy.firstTokenTimeoutMs - (Date.now() - startedAt) : policy.streamIdleTimeoutMs;
    const expire = () => deadline.abort(new ProviderResponseError(
      waiting ? "Remote benchmark first token timeout." : "Remote benchmark stream idle timeout.", "deadline",
    ));
    if (remaining <= 0) expire();
    else timer = setTimeout(expire, remaining);
  }
  arm();
  try {
    return await requestProviderText(url, { ...init, signal }, {
      stream: true,
      timeoutMs: policy.totalTimeoutMs,
      onSseEvent(payload) {
        stream.push(payload);
        arm();
      },
    });
  } finally { clearTimeout(timer); }
}

function buildRemoteFailureSample(input: {
  startedAt: number;
  warning: string;
  outputPreview?: string;
}): AgentBenchmarkSample {
  return {
    run: 0,
    firstTokenLatencyMs: null,
    firstVisibleTokenLatencyMs: null,
    latencyMs: Date.now() - input.startedAt,
    completionTokens: 0,
    totalTokens: 0,
    tokenThroughputTps: null,
    outputPreview: input.outputPreview,
    ok: false,
    warning: input.warning,
  };
}

export async function runRemoteBenchmarkSample(
  target: ResolvedTarget,
  _contextWindow: number,
  maxTokens: number,
  prompt: string,
  providerProfile: AgentProviderProfile,
  options?: RemoteBenchmarkSampleRunnerOptions,
): Promise<AgentBenchmarkSample> {
  const startedAt = Date.now();
  let attempt = 1;
  let lastWarning = "Unknown remote benchmark error.";
  const thinkingMode = options?.thinkingMode || "standard";
  const workloadId = options?.workloadId || "custom-prompt";
  const runSignal = options?.runId ? getBenchmarkRunSignal(options.runId) : undefined;
  const effectiveMaxTokens = resolveSuggestedMaxTokens({
    target,
    enableTools: false,
    input: prompt,
    providerProfile,
    thinkingMode,
    requestedMaxTokens: maxTokens,
  });
  const remotePolicy = resolveRemoteBenchmarkPolicy({
    workloadId,
    providerProfile,
    thinkingMode,
    providerKind: getRemoteBenchmarkProviderKind(target),
  });
  const retryWindowStartedAt = Date.now();

  while (attempt <= REMOTE_BENCHMARK_MAX_ATTEMPTS) {
    const attemptStartedAt = Date.now();
    const stream = evaluationStream(attemptStartedAt);

    try {
      const requestShape = buildOpenAICompatibleRequestShape({
        target,
        input: prompt,
        enableTools: false,
        thinkingMode,
      });
      const benchmarkSystemPrompt = buildProviderOutputContract(
        "Reply directly and keep the answer concise.",
        {
          target,
          input: prompt,
          enableTools: false,
          thinkingMode,
        },
      );
      if (options?.runId) {
        assertBenchmarkRunActive(options.runId);
      }
      const { response } = await requestRemoteStream(
        `${target.resolvedBaseUrl}/chat/completions`,
        {
          method: "POST",
          signal: runSignal,
          headers: {
            "Content-Type": "application/json",
            ...(target.resolvedApiKey ? { Authorization: `Bearer ${target.resolvedApiKey}` } : {}),
          },
          body: JSON.stringify({
            model: requestShape.model,
            messages: [
              { role: "system", content: benchmarkSystemPrompt },
              { role: "user", content: buildRemoteBenchmarkUserContent(prompt, options?.media) },
            ],
            ...buildOpenAICompatibleTokenLimit(target, effectiveMaxTokens),
            ...requestShape.bodyExtras,
            stream: true,
            stream_options: { include_usage: true },
          }),
        },
        stream, remotePolicy, attemptStartedAt,
      );
      if (!response.ok) {
        const detail = response.status === 502 ? "Bad gateway" : response.status === 503 ? "Service unavailable" :
          response.status === 504 || response.status === 408 ? "Request timed out" : "Request failed";
        throw new Error(`Remote benchmark: ${detail} (HTTP ${response.status}).`);
      }
      const reply = stream.finish(response);
      const latencyMs = Date.now() - attemptStartedAt;
      const completionTokens = reply.usage?.completionTokens ?? 0;
      const tokenThroughputTps =
        calculateTokenThroughputTps(completionTokens, latencyMs, reply.firstTokenLatencyMs) ?? null;

      return {
        run: 0,
        firstTokenLatencyMs: reply.firstTokenLatencyMs,
        firstVisibleTokenLatencyMs: reply.firstVisibleTokenLatencyMs,
        latencyMs,
        completionTokens,
        totalTokens: reply.usage?.totalTokens ?? 0,
        tokenThroughputTps,
        runtimeEvidence: {
          actualModel: reply.actualModel,
          streamSource: reply.streamSource,
          inputTokens: reply.usage?.nativeUsage?.[0]?.fields.prompt_tokens,
        },
        outputText: reply.content,
        outputBudgetTokens: effectiveMaxTokens,
        finishReason: reply.finishReason,
        outputPreview: stream.preview(),
        ok: true,
      };
    } catch (error) {
      if (options?.runId) {
        assertBenchmarkRunActive(options.runId);
      }
      lastWarning = error instanceof Error ? error.message : "Unknown remote benchmark error.";
      const retryDelayMs = getRemoteBenchmarkRetryDelayMs(lastWarning, attempt, workloadId);
      if (
        attempt < REMOTE_BENCHMARK_MAX_ATTEMPTS &&
        !stream.received &&
        (isRetryableRemoteBenchmarkFailure(lastWarning) || (error instanceof ProviderResponseError && error.code === "transport")) &&
        Date.now() - retryWindowStartedAt + retryDelayMs < remotePolicy.retryBudgetMs
      ) {
        try {
          await sleep(retryDelayMs, undefined, { signal: runSignal });
        } catch (abort) {
          if (options?.runId) assertBenchmarkRunActive(options.runId);
          throw abort;
        }
        attempt += 1;
        continue;
      }
      return buildRemoteFailureSample({
        startedAt: attemptStartedAt,
        warning: lastWarning,
        outputPreview: stream.preview(),
      });
    }
  }

  return buildRemoteFailureSample({
    startedAt,
    warning: lastWarning,
    outputPreview: "",
  });
}
