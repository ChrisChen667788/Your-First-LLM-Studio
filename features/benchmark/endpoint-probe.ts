import {
  EndpointRefreshConflict,
  listUserManagedTargets,
  normalizeUserManagedBase,
  readUserManagedEndpoints,
} from "@/features/runtime/user-managed-endpoints";
import { runUserManagedChat } from "@/features/runtime/user-managed-chat";
import { ProviderResponseError } from "@/lib/agent/provider-response";
import { resolveEvaluationTarget } from "./evaluation-targets";

import { probeLimits } from "./probe-limits";

const running = new Set<string>();
const { prompt, cap } = probeLimits;

// No user content or token is forwarded. This path never writes test results or
// starts, restarts or unloads a runtime. Treat client abort as an unknown outcome.
export async function probeEndpoint(body: Record<string, unknown>, client: AbortSignal) {
  const base = normalizeUserManagedBase(body.baseUrl);
  if (
    Object.keys(body).some(
      (key) => !["action", "baseUrl", "model", "revision", "maxTokens", "direct"].includes(key),
    ) ||
    (body.maxTokens !== undefined && body.maxTokens !== cap && body.maxTokens !== probeLimits.extended) ||
    typeof body.model !== "string" ||
    (body.revision !== null && typeof body.revision !== "string")
  )
    throw new Error("Invalid connection check.");
  const lookup = () => {
    const entry = readUserManagedEndpoints().find((row) => row.baseUrl === base);
    if (!entry?.service || (entry.revision ?? null) !== body.revision || !entry.models.includes(String(body.model)))
      throw new EndpointRefreshConflict("Refresh this service before checking the model.");
    return entry;
  };
  const endpoint = lookup();
  if (body.direct !== undefined && (body.direct !== true || endpoint.service !== "ollama"))
    throw new Error("Unsupported response setting.");
  const target = listUserManagedTargets([{ ...endpoint, models: [body.model] }])[0];
  if (running.has(base)) return { status: "busy" } as const;
  running.add(base);
  const start = Date.now();
  const timeout = AbortSignal.timeout(90_000);
  const signal = AbortSignal.any([client, timeout]);
  let dispatched = false;
  try {
    const reply = await runUserManagedChat({
      target: resolveEvaluationTarget(target, "standard"),
      maxTokens: body.maxTokens === probeLimits.extended ? probeLimits.extended : cap,
      signal,
      messages: [{ role: "user", content: prompt }],
      directOllamaProbe: body.direct === true,
      beforeProbe() {
        signal.throwIfAborted();
        lookup();
        dispatched = true;
      },
    });
    const elapsedMs = Date.now() - start;
    const { firstVisibleTokenLatencyMs: visible, catalogMs, finishReason, actualModel } = reply;
    const status =
      actualModel && actualModel !== body.model
        ? "changed"
        : reply.runtimeEvidence.inputTruncated
          ? "incomplete"
          : ["length", "max_tokens"].includes(finishReason)
            ? "limit"
            : finishReason === "content_filter"
              ? "filtered"
              : !reply.content.trim()
                ? "empty"
                : reply.content.trim() !== "7"
                  ? "unexpected"
                  : !actualModel
                    ? "unverified"
                    : "confirmed";
    return {
      status,
      catalogMs,
      elapsedMs,
      firstVisibleMs: visible === null ? null : Math.max(0, visible - catalogMs),
      generationMs: Math.max(0, elapsedMs - catalogMs),
      finishReason,
    };
  } catch (error) {
    if (error instanceof EndpointRefreshConflict) throw error;
    const reason = error instanceof Error ? error.message : "";
    const status = signal.aborted
      ? "interrupted"
      : /out of memory/i.test(reason)
        ? "memory"
        : /authentication|HTTP 40[13]/i.test(reason)
          ? "auth"
          : /differs from the selected|conflicting (model|runtime)/i.test(reason)
            ? "changed"
            : error instanceof ProviderResponseError && ["incomplete", "shape", "size"].includes(error.code)
              ? "incomplete"
              : dispatched
                ? "failed"
                : "offline";
    return { status, dispatched, elapsedMs: Date.now() - start };
  } finally {
    running.delete(base);
  }
}
export type ProbeResult = Awaited<ReturnType<typeof probeEndpoint>>;
