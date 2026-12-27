import { privateLoopback } from "@/features/runtime/private-loopback";
import { extractionFormat, extractionPrompt, extractionTasks } from "@/features/benchmark/extraction-contract";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "@/features/benchmark/contracts";
import type { BenchmarkRuntimeEvidence, ResolvedTarget } from "@/lib/agent/types";
import { ProviderResponseError, requestProviderText } from "@/lib/agent/provider-response";
import { isInferenceOutOfMemory } from "@/lib/agent/metrics";
import { evaluationStream } from "./evaluation-stream";
import { assertCatalogCurrent, normalizeUserManagedBase } from "./user-managed-endpoints";

type TextMessage = { role: "system" | "user" | "assistant"; content: string };

export async function runUserManagedChat(input: {
  target: ResolvedTarget;
  messages: TextMessage[];
  maxTokens: number;
  signal?: AbortSignal;
  // An explicit connection check also verifies compatible models without artifact pins.
  beforeProbe?: () => void;
  directOllamaProbe?: boolean;
  // Apply the user's explicit standard-mode choice only to native Ollama
  // benchmarks. A generic compatible service need not understand this option.
  standardBenchmark?: boolean;
  privateRun?: boolean;
  probeTransport?: typeof privateLoopback;
  syntheticTotalSchema?: boolean;
  syntheticReceiptSchema?: boolean;
  onReasoningSignal?: () => void;
}) {
  if (input.target.runtimeOwnership !== "user-managed") throw new Error("Expected a user-managed evaluation target.");
  const baseUrl = normalizeUserManagedBase(input.target.resolvedBaseUrl);
  if (input.syntheticReceiptSchema && (input.syntheticTotalSchema || input.messages.length!==2 ||
      input.messages[0].role!=="system" || input.messages[0].content!==BENCHMARK_DEFAULT_SYSTEM_PROMPT ||
      input.messages[1].role!=="user" || !extractionTasks.some((_,i)=>input.messages[1].content===extractionPrompt(i+1))))
    throw new Error("Expected a public receipt task.");
  if ((input.syntheticTotalSchema || input.syntheticReceiptSchema) && (input.privateRun || !input.beforeProbe || !input.probeTransport ||
    !input.standardBenchmark || new URL(baseUrl).hostname !== "127.0.0.1"))
    throw new Error("Structured probe requires a local measurement transport.");
  const startedAt = Date.now();
  await assertCatalogCurrent(input.target, baseUrl, input.target.resolvedModel, input.signal, !!input.beforeProbe, input.privateRun || input.probeTransport);
  input.beforeProbe?.();
  input.signal?.throwIfAborted();
  const catalogMs = Date.now() - startedAt;
  const stream = evaluationStream(startedAt,input.onReasoningSignal,!!input.probeTransport && !!input.standardBenchmark);
  const runtimeEvidence: BenchmarkRuntimeEvidence = {};
  function observe<K extends keyof BenchmarkRuntimeEvidence>(key: K, value: BenchmarkRuntimeEvidence[K]) {
    if (runtimeEvidence[key] !== undefined && runtimeEvidence[key] !== value) throw new ProviderResponseError("The stream reported conflicting runtime evidence.", "shape");
    runtimeEvidence[key] = value;
  }
  let nativeDecodeTps: number | undefined;
  const { response, text } = await requestProviderText(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    signal: input.signal,
    body: JSON.stringify({
      model: input.target.resolvedModel, messages: input.messages, max_tokens: input.maxTokens,
      ...(((input.beforeProbe && input.directOllamaProbe) ||
        (input.standardBenchmark && "catalogService" in input.target && input.target.catalogService === "ollama"))
        && { reasoning_effort: "none" }),
      ...(input.syntheticTotalSchema && { response_format: {
        type: "json_schema", json_schema: { name: "total", strict: true, schema: {
          type: "object", properties: { total: { type: "integer" } }, required: ["total"], additionalProperties: false,
        } },
      } }),
      ...(input.syntheticReceiptSchema && { response_format: extractionFormat }),
      stream: true, stream_options: { include_usage: true },
    }),
  }, {
    transport: input.privateRun ? privateLoopback : input.probeTransport,
    timeoutMs: 300_000, stream: true, recoveryAllowed: false, retainLocalErrorText: true,
    onSseEvent(chunk) {
      stream.push(chunk);
      // These optional extensions apply to this generation. Plain OpenAI-compatible streams leave them unknown.
      if (typeof chunk.artifact_revision === "string" && /^(?:sha256:)?[a-f0-9]{7,64}$/i.test(chunk.artifact_revision)) observe("actualArtifactRevision", chunk.artifact_revision);
      if (typeof chunk.quantization === "string" && /^[a-zA-Z0-9_-]{1,24}$/.test(chunk.quantization)) observe("actualQuantization", chunk.quantization);
      if (typeof chunk.effective_context_window === "number" && Number.isSafeInteger(chunk.effective_context_window) && chunk.effective_context_window > 0) observe("effectiveContextWindow", chunk.effective_context_window);
      if (chunk.effective_thinking_mode === "standard" || chunk.effective_thinking_mode === "thinking") observe("effectiveThinkingMode", chunk.effective_thinking_mode);
      if (chunk.measurement && typeof chunk.measurement === "object") {
        const m=chunk.measurement as Record<string,unknown>;
        for(const [key,field] of [["total_parameters","totalParameters"],["active_parameters","activeParameters"],["submitted_input_tokens","submittedInputTokens"]] as const) {
          const n=m[key]; if(typeof n==="number" && Number.isSafeInteger(n) && n>0) observe(field,n);
        }
        if(typeof m.input_truncated==="boolean") observe("inputTruncated",m.input_truncated);
      }
      const timings = chunk.timings as { predicted_per_second?: unknown } | null;
      const tps = timings?.predicted_per_second;
      if (typeof tps === "number" && Number.isFinite(tps) && tps > 0) nativeDecodeTps = tps;
    },
  });
  if (!response.ok) {
    let detail = text;
    try {
      const payload = JSON.parse(text);
      detail = [payload.error?.message, payload.error?.code, payload.detail, payload.error].filter(value => typeof value === "string").join(" ");
    } catch { /* Some local runtimes use plain text. */ }
    if (isInferenceOutOfMemory(detail)) throw new Error(`Local inference service reported out of memory (HTTP ${response.status}).`);
    throw new Error(`Local inference service returned HTTP ${response.status}.`);
  }
  const { streamSource, ...reply } = stream.finish(response);
  const normalizeHash = (s: string) => s.toLowerCase().replace(/^sha256:/, "");
  if ((runtimeEvidence.actualArtifactRevision && input.target.artifactRevision &&
      normalizeHash(runtimeEvidence.actualArtifactRevision) !== normalizeHash(input.target.artifactRevision)) ||
      (runtimeEvidence.actualQuantization && input.target.quantizationLabel &&
      runtimeEvidence.actualQuantization.toUpperCase() !== input.target.quantizationLabel.toUpperCase()))
    throw new ProviderResponseError("The response differs from the selected model revision or quantization. Refresh the service.", "shape");
  runtimeEvidence.streamSource = streamSource;
  return { ...reply, runtimeEvidence, nativeDecodeTps, catalogMs };
}
