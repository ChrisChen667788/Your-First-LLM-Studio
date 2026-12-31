import { checkTrialTarget, localTrialCatalog, readLocalTrial, type TrialTarget } from "./trial-catalog";
import {
  choiceLifetime,
  isTrialID,
  isTrialProfile,
  isTrialLanguage,
  ticketLifetime,
  trialMatches,
  trialProfiles,
  type TrialProfile,
} from "./trial-profile";
import type { DeviceLanguage } from "./device-tasks";
import { randomUUID } from "node:crypto";
import { assertTrustedOperatorRequest } from "@/features/security/operator-auth";
import { check, options, readPressure } from "@/scripts/local-device-check.mjs";
import { diagnosticLauncher, type DiagnosticDependencies } from "./stock-diagnostic-launch";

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

// Next.js may wrap an empty POST in a stream. Accept only an actual empty
// stream, never user-supplied configuration, paths, URLs or test data.
export async function allowDeviceRequest(request: Request) {
  if (!isLocal(request) || request.signal.aborted || request.bodyUsed || request.body?.locked) return false;
  if (!request.body) return true;
  const reader = request.body.getReader();
  try {
    return !!(await reader.read()).done && !request.signal.aborted;
  } catch {
    return false;
  } finally {
    reader.releaseLock();
  }
}

// Both modes require short-lived, server-issued model choices. Neither accepts
// addresses, prompts, file paths or model identifiers supplied by the browser.
type Choice = { target: TrialTarget; expires: number };
type Lease = Choice & { language: DeviceLanguage; profile: TrialProfile };
export function deviceLauncher(run = check, pressure = readPressure, read = readLocalTrial, clock = Date.now,
  diagnostics?: DiagnosticDependencies) {
  const diagnose = diagnosticLauncher(reply, pressure, clock, diagnostics);
  const choices = new Map<string, Choice>(),
    tickets = new Map<string, Lease>();
  let active: { id: string; stop: AbortController } | undefined;
  const expire = () => {
    for (const entries of [choices, tickets])
      for (const [key, entry] of entries) {
        if (entry.expires <= clock()) entries.delete(key);
      }
  };
  return async (request: Request) => {
    if (!(await allowDeviceRequest(request))) return reply({ enabled: false }, 403);
    const h = request.headers;
    const action = h.get("x-device-action"),
      id = h.get("x-device-ticket");
    if (action === "available" && !id) return reply({ enabled: true, protocol: 2 });
    if (h.get("x-device-protocol") !== "2") return reply({ reason: "upgrade" }, 409);
    expire();
    try {
      if (action === "diagnose-catalog" || action === "diagnose-start") {
        if (active) return reply({ reason: "busy" }, 409);
        if (id && (tickets.has(id) || choices.has(id))) return reply({ reason: "invalid" }, 400);
        const stop = new AbortController();
        active = { id: id ?? "", stop };
        try {
          return await diagnose(action, h, AbortSignal.any([request.signal, stop.signal]));
        } finally {
          // The existing stop action only signals cancellation. Hold the lock
          // until the request and any final response checks actually settle.
          active = undefined;
        }
      }
      if (action === "catalog" && !id) {
        if (active) return reply({ reason: "busy" }, 409);
        const { targets, excluded } = await localTrialCatalog(request.signal, read);
        if (request.signal.aborted) return reply({ reason: "cancelled" }, 409);
        if (active) return reply({ reason: "busy" }, 409);
        if (choices.size + targets.length > 4096) return reply({ reason: "busy" }, 429);
        const expires = clock() + choiceLifetime;
        const options = targets.map((target) => {
          const key = randomUUID();
          choices.set(key, { target, expires });
          return { id: key, label: target.name, bytes: target.bytes, quantization: target.quantization };
        });
        return reply({ options, excluded, ttlMs: choiceLifetime });
      }
      if (action === "prepare" && !id) {
        const choice = h.get("x-device-choice"),
          language = h.get("x-device-language"),
          profile = h.get("x-device-profile");
        if (!isTrialID(choice) || !isTrialLanguage(language) || !isTrialProfile(profile))
          return reply({ reason: "invalid" }, 400);
        if (active || tickets.size >= 8) return reply({ reason: "busy" }, 409);
        const entry = choices.get(choice);
        if (!entry) return reply({ reason: "expired" }, 409);
        const status = await checkTrialTarget(entry.target, request.signal, read);
        if (status !== "ready") {
          choices.delete(choice);
          return reply({ reason: status }, 422);
        }
        if (entry.expires <= clock() || request.signal.aborted || !choices.delete(choice))
          return reply({ reason: "expired" }, 409);
        if (active || tickets.size >= 8) return reply({ reason: "busy" }, 409);
        const ticket = randomUUID();
        tickets.set(ticket, { target: entry.target, expires: clock() + ticketLifetime, language, profile });
        return reply({ ticket, ttlMs: ticketLifetime, version: entry.target.version });
      }
      if (!isTrialID(id)) return reply({ reason: "invalid" }, 400);
      if (action === "stop") {
        tickets.delete(id);
        diagnose.cancel(id);
        if (active?.id === id) active.stop.abort();
        return reply({ requested: true });
      }
      if (action !== "start" || h.get("x-device-confirm") !== "local-ollama") return reply({ reason: "invalid" }, 400);
      const lease = tickets.get(id);
      tickets.delete(id);
      if (!lease || request.signal.aborted) return reply({ reason: "expired" }, 409);
      if (active) return reply({ reason: "busy" }, 409);
      if (pressure()?.level !== "normal") return reply({ reason: "pressure" }, 412);
      const stop = new AbortController();
      active = { id, stop };
      try {
        const signal = AbortSignal.any([request.signal, stop.signal]);
        const { target, language, profile } = lease;
        const state = await checkTrialTarget(target, signal, read).catch((error: unknown) => {
          if (signal.aborted) return "cancelled";
          throw error;
        });
        if (signal.aborted) return reply({ reason: "cancelled" }, 409);
        if (state !== "ready") return reply({ reason: state }, 422);
        if (pressure()?.level !== "normal") return reply({ reason: "pressure" }, 412);
        const { maxSeconds, timeoutMs } = trialProfiles[profile];
        const cfg = options([
          "--model",
          target.name,
          "--verify-artifact",
          "--local-execution",
          "--workload",
          "mixed",
          "--language",
          language,
          "--pressure-limit",
          "warning",
          "--levels",
          "1",
          "--requests",
          "4",
          "--windows",
          "1",
          "--max-seconds",
          String(maxSeconds),
          "--timeout-ms",
          String(timeoutMs),
          "--deadline-ms",
          "5000",
        ]);
        if (!cfg) throw Error("recipe");
        const { digest, version, quantization } = target;
        const result = await run(
          { ...cfg, requireLocalGuard: true, expectedArtifact: { digest, version, quantization } },
          signal,
          pressure,
        );
        // Only the server retains the selected digest. Validate even on
        // return so a stale or conflicting postflight cannot look verified.
        if (!(await trialMatches(result.summary, target.name, language, profile, target)))
          return reply({ reason: "invalid" }, 422);
        return reply(result.summary);
      } finally {
        active = undefined;
      }
    } catch (error) {
      if (request.signal.aborted) return reply({ reason: "cancelled" }, 503);
      // node:http wraps AbortSignal.timeout() in an AbortError with a cause.
      if (
        error instanceof Error &&
        (error.name === "TimeoutError" ||
          (error.name === "AbortError" && error.cause instanceof Error && error.cause.name === "TimeoutError"))
      )
        return reply({ reason: "timeout" }, 504);
      return reply({ reason: "unavailable" }, 503);
    }
  };
}
export const runLocalDeviceCheck = deviceLauncher();
