import { randomUUID } from "node:crypto";
import { assertTrustedOperatorRequest } from "@/features/security/operator-auth";
import { check, options, readPressure } from "@/scripts/local-device-check.mjs";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

function isLocal(request: Request) {
  const url = new URL(request.url);
  const h = request.headers;
  const host = h.get("host");
  if (
    process.env.FIRST_LLM_WEB_HOST !== "127.0.0.1" ||
    process.env.FIRST_LLM_DEVICE_CHECK !== "1" ||
    request.method !== "POST" ||
    h.has("transfer-encoding") ||
    (h.has("content-length") && h.get("content-length") !== "0") ||
    url.search ||
    !host ||
    !/^127\.0\.0\.1(?::\d{1,5})?$/.test(host) ||
    h.get("origin") !== "http://" + host ||
    h.get("sec-fetch-site") !== "same-origin" ||
    h.get("x-studio-lab") !== "device-check" ||
    h.has("forwarded") ||
    h.has("x-real-ip") ||
    (h.has("x-forwarded-for") && !["127.0.0.1", "::ffff:127.0.0.1"].includes(h.get("x-forwarded-for")!)) ||
    (h.has("x-forwarded-host") && h.get("x-forwarded-host") !== host) ||
    !["127.0.0.1", "localhost"].includes(url.hostname)
  )
    return false;
  try {
    assertTrustedOperatorRequest(request);
    return true;
  } catch {
    return false;
  }
}

// Fixed, opt-in local smoke test. No submitted URL, argv, filesystem path,
// user question or model name can cross this boundary.
export function deviceLauncher(run = check, pressure = readPressure) {
  const tickets = new Map<string, number>();
  let active: { id: string; stop: AbortController } | undefined;
  return async (request: Request) => {
    if (!isLocal(request)) return reply({ enabled: false }, 403);
    // A Next.js POST may wrap an empty incoming message in a stream.
    // No request content is ever consumed as configuration.
    if (request.body) {
      const reader = request.body.getReader();
      try {
        const chunk = await reader.read();
        if (!chunk.done || request.signal.aborted) return reply({ enabled: false }, 403);
      } catch {
        return reply({ enabled: false }, 403);
      } finally {
        reader.releaseLock();
      }
    }
    const action = request.headers.get("x-device-action");
    const id = request.headers.get("x-device-ticket");
    if (action === "available" && !id) return reply({ enabled: true });
    if (action === "prepare" && !id) {
      const now = Date.now();
      for (const [token, expires] of tickets) if (expires <= now) tickets.delete(token);
      if (active || tickets.size >= 8) return reply({ busy: true }, 409);
      const ticket = randomUUID();
      tickets.set(ticket, now + 15000);
      return reply({ ticket });
    }
    if (!id) return reply({}, 400);
    if (action === "stop") {
      tickets.delete(id);
      if (active?.id === id) active.stop.abort();
      return reply({ requested: true });
    }
    if (action !== "start" || request.headers.get("x-device-confirm") !== "local-ollama")
      return reply({}, 400);
    const expires = tickets.get(id);
    tickets.delete(id);
    if (!expires || expires <= Date.now() || active || request.signal.aborted)
      return reply({ busy: true }, 409);
    const reading = pressure();
    if (reading?.level !== "normal") return reply({ pressure: true }, 412);

    const stop = new AbortController();
    active = { id, stop };
    try {
      const cfg = options([
        "--model",
        "qwen3.5:0.8b",
        "--verify-artifact",
        "--local-execution",
        "--workload",
        "mixed",
        "--pressure-limit",
        "warning",
        "--levels",
        "1",
        "--requests",
        "4",
        "--windows",
        "1",
        "--max-seconds",
        "60",
        "--timeout-ms",
        "15000",
        "--deadline-ms",
        "5000",
      ]);
      if (!cfg) return reply({}, 503);
      const result = await run(
        { ...cfg, requireLocalGuard: true },
        AbortSignal.any([request.signal, stop.signal]),
        pressure,
      );
      return reply(result.summary);
    } catch {
      return reply({}, 503);
    } finally {
      active = undefined;
    }
  };
}

export const runLocalDeviceCheck = deviceLauncher();
