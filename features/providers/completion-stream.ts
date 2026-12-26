import { prepareAgentReplay } from "@/features/agent/replay-validation";
import { ensureLocalGatewayAvailable } from "@/lib/agent/local-gateway";
import {
  PROVIDER_EVENT_BYTE_LIMIT,
  PROVIDER_STREAM_BYTE_LIMIT,
  providerEventData,
} from "@/lib/agent/provider-response";
import { assertProviderRequestPolicy } from "@/lib/agent/provider-request-policy";
import {
  buildOpenAICompatibleRequestShape,
  buildOpenAICompatibleTokenLimit,
  buildProviderMessages,
  buildProviderOutputContract,
  prepareProviderDispatch,
  resolveSuggestedMaxTokens,
  resolveTarget,
} from "@/lib/agent/providers";
import { defaultCompletionPrompt, type ProviderCompletionInput } from "./provider-port";

// Use the same admission, model lifecycle, context compaction and token limits as the ordinary port.
// Only choose the buffered path BEFORE dispatch. A broken stream must never trigger another request.
export async function openCompletionStream(input: ProviderCompletionInput): Promise<Response | null> {
  input.signal?.throwIfAborted();
  if (resolveTarget(input.targetId).transport !== "openai-compatible") return null;
  const prepared = await prepareProviderDispatch(
    {
      ...input,
      messages: input.messages || [],
      enableTools: false,
      enableRetrieval: false,
      disableLocalFallback: true,
    },
    input.systemPrompt || defaultCompletionPrompt,
    { signal: input.signal },
  );
  input.signal?.throwIfAborted();
  const { target, thinkingMode, requestDecision, providerProfile, boundedOutputTokens } = prepared;
  if (target.transport !== "openai-compatible")
    throw new Error("Selected model cannot stream this protocol.");
  if (target.execution === "local") {
    if (!(await ensureLocalGatewayAvailable(target.resolvedBaseUrl, { waitMs: 150000 })))
      throw new Error("Local gateway did not become ready in time.");
  } else {
    assertProviderRequestPolicy({
      targetId: target.id,
      model: target.resolvedModel,
      transport: target.transport,
      thinking: thinkingMode === "thinking",
      tools: false,
    });
  }
  input.signal?.throwIfAborted();
  const options = { target, input: input.input, enableTools: false, thinkingMode };
  const shape = buildOpenAICompatibleRequestShape(options);
  const maxTokens = resolveSuggestedMaxTokens({
    ...options,
    providerProfile,
    requestedMaxTokens: boundedOutputTokens,
    maxOutputTokens: requestDecision.outputTokenLimit,
  });
  const timeout = AbortSignal.timeout(requestDecision.timeoutMs || 150000);
  const response = await fetch(target.resolvedBaseUrl.replace(/\/$/, "") + "/chat/completions", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: input.signal ? AbortSignal.any([input.signal, timeout]) : timeout,
    headers: {
      "Content-Type": "application/json",
      ...(target.resolvedApiKey && { Authorization: "Bearer " + target.resolvedApiKey }),
    },
    body: JSON.stringify({
      model: shape.model,
      stream: true,
      stream_options: { include_usage: true },
      ...shape.bodyExtras,
      messages: prepareAgentReplay([
        { role: "system", content: buildProviderOutputContract(prepared.effectiveSystemPrompt, options) },
        ...buildProviderMessages(prepared.compactedContext.messages, input.input, prepared.contextWindow),
      ]),
      ...buildOpenAICompatibleTokenLimit(target, maxTokens),
      ...(input.temperature !== undefined && { temperature: Math.max(0, Math.min(input.temperature, 2)) }),
      ...(input.topP !== undefined && { top_p: Math.max(0.01, Math.min(input.topP, 1)) }),
    }),
  });
  return response;
}

// Both buffered and native streams advance by at most one event per client read.
// An aborted request must also release a pending read when the client stops polling.
export function completionEventStream(
  signal: AbortSignal,
  nextEvent: () => object | undefined | Promise<object | undefined>,
  dispose?: () => void,
) {
  const encoder = new TextEncoder();
  let ended = false;
  let abort: () => void;
  function stop() {
    if (ended) return;
    ended = true;
    signal.removeEventListener("abort", abort);
    dispose?.();
  }
  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        abort = () => {
          stop();
          controller.error(new DOMException("Request cancelled.", "AbortError"));
        };
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
      },
      cancel: stop,
      async pull(controller) {
        try {
          const event = await nextEvent();
          if (ended) return;
          if (event) {
            controller.enqueue(encoder.encode("data: " + JSON.stringify(event) + "\n\n"));
            return;
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
          stop();
        } catch {
          if (ended) return;
          stop();
          controller.error(new Error("Provider stream interrupted or incomplete."));
        }
      },
    },
    { highWaterMark: 0 },
  );
}

export function forwardCompletionStream(upstream: Response, includeUsage: boolean, signal: AbortSignal) {
  if (
    !upstream.ok ||
    !upstream.body ||
    !/^text\/event-stream\b/i.test(upstream.headers.get("content-type") || "")
  ) {
    void upstream.body?.cancel().catch(() => undefined);
    throw Object.assign(new Error("Provider did not return a valid event stream."), {
      status: upstream.ok ? 502 : upstream.status,
    });
  }
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "",
    bytes = 0,
    finished = false,
    complete = false;
  let model: string | undefined, id: string | undefined;
  let receipt: Record<string, unknown> | undefined;
  let usage: Record<string, unknown> | undefined;
  const body = completionEventStream(
    signal,
    async () => {
      while (!complete) {
        signal.throwIfAborted();
        const match = /\r?\n\r?\n/u.exec(buffer);
        if (!match) {
          if (Buffer.byteLength(buffer) > PROVIDER_EVENT_BYTE_LIMIT)
            throw new Error("Oversized stream event.");
          const next = await reader.read();
          if (next.done) throw new Error("Provider stream ended before [DONE].");
          bytes += next.value.byteLength;
          if (bytes > PROVIDER_STREAM_BYTE_LIMIT) throw new Error("Oversized stream.");
          buffer += decoder.decode(next.value, { stream: true });
          continue;
        }
        const block = buffer.slice(0, match.index);
        if (Buffer.byteLength(block) > PROVIDER_EVENT_BYTE_LIMIT) throw new Error("Oversized stream event.");
        const payload = providerEventData(block).trim();
        buffer = buffer.slice(match.index + match[0].length);
        if (!payload) continue;
        if (payload === "[DONE]") {
          if (!finished) throw new Error("Missing provider finish record.");
          complete = true;
          return receipt && { ...receipt, id, model, choices: [], usage };
        }
        const event = JSON.parse(payload);
        if (
          event?.error ||
          !Array.isArray(event?.choices) ||
          event.choices.length > 1 ||
          (event.choices.length === 1 && (event.choices[0]?.index ?? 0) !== 0)
        )
          throw new Error("Provider stream failed.");
        if (event.id != null) {
          if (typeof event.id !== "string" || !event.id.trim() || (id && event.id !== id))
            throw new Error("Provider request changed.");
          id = event.id;
        }
        if (event.model != null) {
          if (typeof event.model !== "string" || !event.model.trim() || (model && event.model !== model))
            throw new Error("Provider model changed.");
          model = event.model;
        }
        const [choice] = event.choices;
        if (event.choices.length) {
          if (finished) throw new Error("Unexpected delta after finish.");
          if (!choice || typeof choice !== "object" || Array.isArray(choice))
            throw new Error("Invalid provider choice.");
          if (choice.finish_reason != null) {
            if (typeof choice.finish_reason !== "string" || !choice.finish_reason.trim())
              throw new Error("Invalid provider finish record.");
            finished = true;
          }
        }
        // Providers may send cumulative and partial counts. Publish one snapshot only
        // after both a finish record and [DONE], never for a truncated attempt.
        if (includeUsage && event.usage != null) {
          if (typeof event.usage !== "object" || Array.isArray(event.usage))
            throw new Error("Invalid provider usage.");
          for (const key of ["prompt_tokens", "completion_tokens", "total_tokens"]) {
            const count = event.usage[key];
            if (count != null && (!Number.isSafeInteger(count) || count < 0))
              throw new Error("Invalid provider usage count.");
          }
          const update = event.usage;
          // A later partial snapshot may supersede an earlier cumulative total.
          // Don't publish the earlier total next to new component counts.
          if (usage && !Object.hasOwn(update, "total_tokens") &&
              ["prompt_tokens", "completion_tokens"].some(key =>
                Object.hasOwn(update, key) && update[key] !== usage?.[key]))
            delete usage.total_tokens;
          usage = { ...usage, ...update };
          receipt = {
            object: event.object,
            created: event.created,
            system_fingerprint: event.system_fingerprint,
          };
        }
        delete event.usage;
        if (event.choices.length) return event;
      }
    },
    () => {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    },
  );
  const source = upstream.headers.get("x-studio-stream-source");
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
      "x-studio-stream-source": source === "non-stream" || source === "buffered" ? source : "upstream",
    },
  });
}
