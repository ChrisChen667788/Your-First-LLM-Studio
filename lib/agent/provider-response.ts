import { normalizeAgentUsage } from "./usage";
import type { AgentUsage, OpenAICompatibleToolCall } from "./types";

export const PROVIDER_JSON_BYTE_LIMIT = 4 * 1024 * 1024;
export const PROVIDER_STREAM_BYTE_LIMIT = 8 * 1024 * 1024;
export const PROVIDER_EVENT_BYTE_LIMIT = 256 * 1024;

export class ProviderResponseError extends Error {
  constructor(message: string, readonly code: string, readonly retryable = false) {
    super(message);
    this.name = "ProviderResponseError";
  }
}

export function providerHttpError(status: number, recoveryAllowed = true) {
  return new ProviderResponseError(`Provider request failed (${status}).`, "http",
    recoveryAllowed && [400, 404, 429, 500, 502, 503, 504].includes(status));
}

function aborted(signal: AbortSignal) {
  return signal.reason instanceof ProviderResponseError ? signal.reason
    : new DOMException("Provider request aborted.", "AbortError");
}

function boundedWait<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => undefined);
    return Promise.reject(aborted(signal));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => { cleanup(); reject(aborted(signal)); };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
  });
}

async function withDeadline<T>(signal: AbortSignal | null | undefined, timeoutMs: number, run: (signal: AbortSignal) => Promise<T>) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new ProviderResponseError("Invalid provider deadline.", "policy");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new ProviderResponseError("Provider response deadline exceeded.", "deadline")), timeoutMs);
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  try {
    if (combined.aborted) throw aborted(combined);
    return await run(combined);
  } finally { clearTimeout(timer); }
}

export function providerEventData(event: string) {
  return event.split(/\r?\n/).filter(line => line.startsWith("data:"))
    .map(line => line.slice(5).replace(/^ /, "")).join("\n");
}

type ResponseCallbacks = {
  onSseEvent?: (payload: Record<string, unknown>) => void | Promise<void>;
  onNdjsonEvent?: (payload: Record<string, unknown>) => void | Promise<void>;
};

async function consumeProviderBody(response: Response, signal: AbortSignal, maxBytes: number,
  format: "json" | "sse" | "ndjson", callbacks: ResponseCallbacks = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new ProviderResponseError("Invalid provider response limit.", "policy");
  const declared = response.headers.get("content-length");
  if (declared && /^\d+$/.test(declared) && Number(declared) > maxBytes) {
    void response.body?.cancel().catch(() => undefined);
    throw new ProviderResponseError("Provider response exceeds byte limit.", "size");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ProviderResponseError("Provider returned an empty response body.", "shape");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunks: string[] = [];
  let bytes = 0, buffer = "";
  const separator = format === "sse" ? "\n\n" : "\n";
  const event = async (block: string) => {
    if (Buffer.byteLength(block) > PROVIDER_EVENT_BYTE_LIMIT) throw new ProviderResponseError("Provider stream event exceeds byte limit.", "size");
    if (format === "ndjson") {
      if (!block.trim()) return false;
      const payload = parseProviderJson(block);
      if (payload.type === "error" || payload.type === "runtime_error") throw new ProviderResponseError("Provider stream reported a failure.", "body");
      if (payload.type !== "done" && (payload.type !== "delta" || typeof payload.delta !== "string")) throw new ProviderResponseError("Provider returned an invalid stream event.", "shape");
      if (callbacks.onNdjsonEvent) await boundedWait(Promise.resolve().then(() => callbacks.onNdjsonEvent!(payload)), signal);
      chunks.push(block);
      return payload.type === "done";
    }
    chunks.push(block);
    const data = providerEventData(block).trim();
    if (data === "[DONE]") return true;
    if (data && callbacks.onSseEvent) {
      // Direct chat never requests tools; validate each delta before exposing it.
      const parsed = parseOpenAICompatibleStreamText(block + "\n\ndata: [DONE]\n\n");
      if (parsed.toolCalls.length) throw new ProviderResponseError("Provider returned unsolicited tool calls.", "tool");
      await boundedWait(Promise.resolve().then(() => callbacks.onSseEvent!(parseProviderJson(data))), signal);
    }
    return false;
  };
  try {
    while (true) {
      const { done, value } = await boundedWait(reader.read(), signal);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new ProviderResponseError("Provider response exceeds byte limit.", "size");
      const text = decoder.decode(value, { stream: true });
      if (format === "json") { chunks.push(text); continue; }
      buffer += text;
      const blocks = buffer.split(format === "sse" ? /\r?\n\r?\n/ : /\r?\n/);
      buffer = blocks.pop() || "";
      for (const block of blocks) if (await event(block)) return chunks.join(separator);
      if (Buffer.byteLength(buffer) > PROVIDER_EVENT_BYTE_LIMIT) throw new ProviderResponseError("Provider stream event exceeds byte limit.", "size");
    }
    const tail = decoder.decode();
    if (format === "json") return [...chunks, tail].join("");
    buffer += tail;
    if (buffer.trim() && await event(buffer)) return chunks.join(separator);
    throw new ProviderResponseError("Provider stream ended without a completion marker.", "incomplete");
  } catch (error) {
    if (signal.aborted) throw aborted(signal);
    if (error instanceof ProviderResponseError) throw error;
    throw new ProviderResponseError("Provider response could not be decoded or read.", "body");
  } finally {
    // Do not wait for an untrusted source's cancellation acknowledgement.
    void reader.cancel().catch(() => undefined);
    try { reader.releaseLock(); } catch { /* A pending read is being cancelled. */ }
  }
}

export async function readOpenAICompatibleStreamSource(response: Response, options: { signal?: AbortSignal; timeoutMs?: number; maxBytes?: number } = {}) {
  return withDeadline(options.signal, options.timeoutMs ?? 45000, signal =>
    consumeProviderBody(response, signal, options.maxBytes ?? PROVIDER_STREAM_BYTE_LIMIT, "sse"));
}

export async function requestProviderText(url: string, init: RequestInit, options: {
  transport?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs: number; stream?: boolean; ndjson?: boolean; maxBytes?: number; retainLocalErrorText?: boolean; recoveryAllowed?: boolean;
} & ResponseCallbacks) {
  return withDeadline(init.signal, options.timeoutMs, async signal => {
    let response: Response;
    try {
      response = await boundedWait((options.transport ?? fetch)(url, { ...init, signal, redirect: "error" }).then(value => {
        if (signal.aborted) { void value.body?.cancel().catch(() => undefined); throw aborted(signal); }
        return value;
      }), signal);
    } catch (error) {
      if (signal.aborted) throw aborted(signal);
      if (error instanceof ProviderResponseError) throw error;
      if (error instanceof Error && (error.cause as { message?: unknown } | undefined)?.message === "unexpected redirect") {
        throw new ProviderResponseError("Provider redirect refused.", "redirect");
      }
      throw new ProviderResponseError("Provider request transport failed.", "transport", options.recoveryAllowed !== false);
    }
    // Fetch normally refuses redirects; this also fences mocked/custom transports.
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      void response.body?.cancel().catch(() => undefined);
      throw new ProviderResponseError("Provider redirect refused.", "redirect");
    }
    if (!response.ok && !options.retainLocalErrorText) {
      void response.body?.cancel().catch(() => undefined);
      return { response, text: "" };
    }
    const maxBytes = !response.ok ? 64 * 1024 : options.maxBytes ?? (options.stream || options.ndjson ? PROVIDER_STREAM_BYTE_LIMIT : PROVIDER_JSON_BYTE_LIMIT);
    const format = !response.ok ? "json" : options.ndjson ? "ndjson" : options.stream ? "sse" : "json";
    const text = await consumeProviderBody(response, signal, maxBytes, format, options);
    return { response, text };
  });
}

export function parseProviderJson(source: string): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(source); } catch { throw new ProviderResponseError("Provider returned invalid JSON.", "json"); }
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.hasOwn(value, "error")) {
    throw new ProviderResponseError("Provider returned an invalid response object.", "shape");
  }
  return value as Record<string, unknown>;
}

export function parseOpenAICompatibleStreamText(source: string): {
  content: string; reasoningContent: string; toolCalls: OpenAICompatibleToolCall[]; usage?: AgentUsage;
} {
  if (Buffer.byteLength(source) > PROVIDER_STREAM_BYTE_LIMIT) throw new ProviderResponseError("Provider response exceeds byte limit.", "size");
  const content: string[] = [], reasoning: string[] = [];
  const calls = new Map<number, { id?: string; name: string; arguments: string }>();
  let usage: AgentUsage | undefined, complete = false;
  for (const event of source.split(/\r?\n\r?\n/)) {
    if (Buffer.byteLength(event) > PROVIDER_EVENT_BYTE_LIMIT) throw new ProviderResponseError("Provider SSE event exceeds byte limit.", "size");
    const payload = providerEventData(event).trim();
    if (!payload) continue;
    if (payload === "[DONE]") { complete = true; break; }
    const chunk = parseProviderJson(payload);
    usage = normalizeAgentUsage(chunk.usage, "openai-compatible", usage);
    if (chunk.choices !== undefined && !Array.isArray(chunk.choices)) throw new ProviderResponseError("Provider returned invalid stream choices.", "shape");
    if (Array.isArray(chunk.choices) && chunk.choices.length > 1) throw new ProviderResponseError("Provider returned multiple completion lanes.", "shape");
    for (const entry of (chunk.choices || []) as unknown[]) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ProviderResponseError("Provider returned invalid stream choice.", "shape");
      const choice = entry as Record<string, unknown>;
      if (choice.index !== undefined && choice.index !== 0) throw new ProviderResponseError("Provider returned multiple completion lanes.", "shape");
      const delta = choice.delta === undefined ? {} : choice.delta;
      if (!delta || typeof delta !== "object" || Array.isArray(delta)) throw new ProviderResponseError("Provider returned invalid stream delta.", "shape");
      const value = delta as Record<string, unknown>;
      for (const field of ["content", "reasoning_content"] as const) {
        if (value[field] !== undefined && value[field] !== null && typeof value[field] !== "string") throw new ProviderResponseError("Provider returned invalid stream text.", "shape");
      }
      if (typeof value.content === "string") content.push(value.content);
      if (typeof value.reasoning_content === "string") reasoning.push(value.reasoning_content);
      if (value.tool_calls !== undefined && !Array.isArray(value.tool_calls)) throw new ProviderResponseError("Provider returned invalid tool calls.", "tool");
      for (const entry of (value.tool_calls || []) as unknown[]) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ProviderResponseError("Provider returned invalid tool call.", "tool");
        const call = entry as { index?: unknown; id?: unknown; type?: unknown; function?: { name?: unknown; arguments?: unknown } };
        if (call.type !== undefined && call.type !== "function") throw new ProviderResponseError("Provider returned an unsupported tool type.", "tool");
        const index = call.index;
        if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= 64) throw new ProviderResponseError("Provider returned invalid tool index.", "tool");
        const current = calls.get(index) || { name: "", arguments: "" };
        if (call.id !== undefined) {
          if (typeof call.id !== "string" || !call.id.trim() || call.id.length > 256 || (current.id && current.id !== call.id)) throw new ProviderResponseError("Provider returned conflicting or invalid tool identity.", "tool");
          current.id = call.id;
        }
        if (call.function !== undefined && (!call.function || typeof call.function !== "object" || Array.isArray(call.function))) throw new ProviderResponseError("Provider returned invalid tool function.", "tool");
        if (call.function?.name !== undefined) {
          if (typeof call.function.name !== "string") throw new ProviderResponseError("Provider returned invalid tool name.", "tool");
          current.name += call.function.name;
        }
        if (call.function?.arguments !== undefined) {
          if (typeof call.function.arguments !== "string") throw new ProviderResponseError("Provider returned invalid tool arguments.", "tool");
          current.arguments += call.function.arguments;
        }
        calls.set(index, current);
      }
    }
  }
  if (!complete) throw new ProviderResponseError("Provider stream ended without a completion marker.", "incomplete");
  const ids = new Set<string>();
  const toolCalls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => {
    if (!call.id || !/^[\w.:-]{1,128}$/.test(call.name)) throw new ProviderResponseError("Provider returned incomplete tool identity.", "tool");
    if (ids.has(call.id)) throw new ProviderResponseError("Duplicate replay tool call id.", "tool");
    ids.add(call.id);
    let args: unknown;
    try { args = JSON.parse(call.arguments); } catch { throw new ProviderResponseError("Provider returned incomplete tool arguments.", "tool"); }
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new ProviderResponseError("Provider tool arguments must be a JSON object.", "tool");
    return { id: call.id, name: call.name, arguments: args as Record<string, unknown> };
  });
  return { content: content.join(""), reasoningContent: reasoning.join(""), toolCalls, usage };
}
