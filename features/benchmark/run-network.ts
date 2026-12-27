export function streamTimingSource(response: Response) {
  const source = response.headers.get("x-studio-stream-source");
  if (source === "upstream" || source === "buffered" || source === "non-stream") return source;
  return "observed" as const;
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableRemoteBenchmarkFailure(message: string) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("已达到最大并发数") ||
    normalized.includes("max concurrent") ||
    normalized.includes("rate limit") ||
    normalized.includes("429") ||
    normalized.includes("timed out") ||
    normalized.includes("timeout") ||
    normalized.includes("fetch failed") ||
    normalized.includes("network") ||
    normalized.includes("socket hang up") ||
    normalized.includes("aborted") ||
    normalized.includes("terminated") ||
    normalized.includes("stream idle timeout") ||
    normalized.includes("temporarily unavailable") ||
    normalized.includes("bad gateway") ||
    normalized.includes("service unavailable")
  );
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
  transport: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const controller = new AbortController();
  // Keep user cancellation connected after fetch resolves the response headers.
  const signal = externalSignal ? AbortSignal.any([controller.signal, externalSignal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await transport(url, {
      ...init,
      signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function readNdjsonStream(
  response: Response,
  onObject: (value: Record<string, unknown>) => void | Promise<void>,
  idleTimeoutMs?: number,
) {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Upstream stream body is missing.");
  }

  const decoder = new TextDecoder();
  let buffer = "";

  let timedOut = false;
  let complete = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    while (true) {
      if (idleTimeoutMs) {
        timer = setTimeout(() => {
          timedOut = true;
          void reader.cancel().catch(() => undefined);
        }, idleTimeoutMs);
      }
      const { done, value } = await reader.read();
      clearTimeout(timer);
      if (timedOut) throw new Error("Local benchmark stream idle timeout.");
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.trim()) await onObject(JSON.parse(line));
      }
    }
    const tail = (buffer + decoder.decode()).trim();
    if (tail) await onObject(JSON.parse(tail));
    complete = true;
  } finally {
    clearTimeout(timer);
    if (!complete) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
