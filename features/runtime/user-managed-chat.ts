import type { AgentUsage, BenchmarkRuntimeEvidence, ResolvedTarget } from "@/lib/agent/types";
import { ProviderResponseError, requestProviderText } from "@/lib/agent/provider-response";
import { isInferenceOutOfMemory } from "@/lib/agent/metrics";
import { normalizeAgentUsage } from "@/lib/agent/usage";
import { normalizeUserManagedBase } from "./user-managed-endpoints";

type TextMessage = { role: "system" | "user" | "assistant"; content: string };

export async function runUserManagedChat(input: {
  target: ResolvedTarget;
  messages: TextMessage[];
  maxTokens: number;
  signal?: AbortSignal;
}) {
  if (input.target.runtimeOwnership !== "user-managed") throw new Error("Expected a user-managed evaluation target.");
  const baseUrl = normalizeUserManagedBase(input.target.resolvedBaseUrl);
  const startedAt = Date.now();
  const content: string[] = [];
  let actualModel: string | undefined;
  let finishReason: string | undefined;
  let usage: AgentUsage | undefined;
  let firstTokenLatencyMs: number | null = null;
  let firstVisibleTokenLatencyMs: number | null = null;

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
      stream: true, stream_options: { include_usage: true },
    }),
  }, {
    timeoutMs: 300_000, stream: true, recoveryAllowed: false, retainLocalErrorText: true,
    onSseEvent(chunk) {
      if (typeof chunk.model === "string" && chunk.model) {
        if (actualModel && actualModel !== chunk.model) throw new ProviderResponseError("The stream reported conflicting model identities.", "shape");
        actualModel = chunk.model;
      }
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
      const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : undefined;
      if (typeof choice?.finish_reason === "string") finishReason = choice.finish_reason;
      const delta = choice?.delta;
      if (delta?.content || delta?.reasoning_content || (typeof delta?.reasoning === "string" && delta.reasoning)) {
        firstTokenLatencyMs ??= Date.now() - startedAt;
      }
      if (typeof delta?.content === "string" && delta.content) {
        if (delta.content.trim()) firstVisibleTokenLatencyMs ??= Date.now() - startedAt;
        content.push(delta.content);
      }
      const timings = chunk.timings as { predicted_per_second?: unknown } | null;
      const tps = timings?.predicted_per_second;
      if (typeof tps === "number" && Number.isFinite(tps) && tps > 0) nativeDecodeTps = tps;
      usage = normalizeAgentUsage(chunk.usage, "openai-compatible", usage);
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
  if (!content.length && !finishReason) throw new Error("Local inference stream ended without an answer or finish reason.");
  return { content: content.join(""), actualModel,runtimeEvidence, finishReason, nativeDecodeTps, usage, firstTokenLatencyMs, firstVisibleTokenLatencyMs };
}
