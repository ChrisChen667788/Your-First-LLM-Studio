import { randomUUID, createHash } from "node:crypto";
import { request } from "node:http";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { loadLoopback } from "@/features/runtime/private-loopback";
import { allowDeviceRequest } from "./device-launch";
import { collectMachine, machineModel } from "./portable-machine-server";
import { publicWaitPlan } from "./capture-sample";
import { choiceLifetime, isTrialID } from "./trial-profile";
import { readLocalTrial, checkTrialTarget, localTrialCatalog, type TrialTarget } from "./trial-catalog";
import {
  contextLimit,
  outputLimit,
  sampleLimit,
  keepAlive,
  maxLog,
  maxDuration,
  type CaptureEvent,
  type CaptureIssue,
  type PostSample,
} from "./public-capture-contract";

const headers = { "Cache-Control": "private, no-store, no-transform" };
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers });
type Emit = (event: CaptureEvent) => void;
type Ticket = { target: TrialTarget; expires: number };

export function sampleBody(name: string) {
  return {
    model: name,
    prompt: publicWaitPlan().tasks[0].prompt,
    think: false,
    stream: true,
    format: "json",
    keep_alive: keepAlive,
    options: { num_predict: outputLimit, num_ctx: contextLimit, temperature: 0 },
  };
}

// collectMachine normally projects /api/ps onto catalog entries. An unrelated
// resident outside that catalog must also block this optional small probe.
async function readResidents(signal: AbortSignal, load = loadLoopback(11434)) {
  const res = await load("http://127.0.0.1:11434/api/ps", { method: "GET", signal });
  if (res.status !== 200 || !res.body) {
    await res.body?.cancel();
    throw Error("ps");
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > 1024 * 1024) throw Error("ps");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  let count = 0;
  const ps = JSON.parse(text, (_, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) count += Object.keys(v).length;
    return v;
  });
  if (count !== countJsonMembers(text, true) || !Array.isArray(ps?.models) || ps.models.length > 512)
    throw Error("ps");
  return ps;
}
export async function exclusiveResidents(signal: AbortSignal, name: string, load = loadLoopback(11434)) {
  const ps = await readResidents(signal, load);
  if (
    ps.models.length > 1 ||
    ps.models.some((m: { name?: string; model?: string }) => (m?.name ?? m?.model) !== name)
  )
    throw Error("ps");
  return ps;
}

async function inspect(target: TrialTarget, signal: AbortSignal) {
  return collectMachine(signal, target.digest, undefined, (s) => exclusiveResidents(s, target.name));
}

// One explicit native request. No proxy configuration, redirect following,
// automatic retries, browser prompts or unloads.
export function afterSample(target: TrialTarget, ps: unknown, age: number): PostSample {
  const model = machineModel(target, ps);
  const missing: PostSample = { state: "unknown", shared: null, context: null, age };
  if (
    model.resident === "unknown" ||
    !ps ||
    typeof ps !== "object" ||
    !("models" in ps) ||
    !Array.isArray(ps.models)
  )
    return missing;
  const same = ps.models.filter((m) => m?.name === target.name || m?.model === target.name);
  if (same.length > 1) return missing;
  const changed =
    model.resident === "disputed" &&
    same.length === 1 &&
    typeof same[0]?.digest === "string" &&
    /^(?:sha256:)?[a-f0-9]{64}$/.test(same[0].digest) &&
    same[0].digest.replace(/^sha256:/, "") !== target.digest;
  if (model.resident === "disputed" && !changed) return missing;
  return {
    state: model.resident === "disputed" ? "changed" : model.resident,
    shared: ps.models.length > same.length,
    context: model.context,
    age,
  };
}
async function generate(target: TrialTarget, signal: AbortSignal, emit: Emit): Promise<PostSample | void> {
  const data = JSON.stringify(sampleBody(target.name));
  signal.throwIfAborted();
  const res = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
    const req = request(
      {
        hostname: "127.0.0.1",
        port: 11434,
        path: "/api/generate",
        method: "POST",
        signal,
        agent: false,
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
      },
      resolve,
    );
    req.once("error", reject);
    req.end(data);
    emit({ stage: "sent" });
  });
  try {
    emit({ stage: "headers" });
    if (res.statusCode !== 200) throw Error("status");
    let bytes = 0;
    for await (const part of res) {
      signal.throwIfAborted();
      if ((bytes += part.length) > maxLog) throw Error("size");
      emit({ stage: "chunk", data: part.toString("base64") });
    }
    if (!res.complete) throw Error("incomplete");
    emit({ stage: "end" });
  } finally {
    res.destroy();
  }
  const end = performance.now();
  try {
    const rows = await readResidents(AbortSignal.any([signal, AbortSignal.timeout(1500)]));
    return afterSample(target, rows, Math.ceil(performance.now() - end));
  } catch {
    signal.throwIfAborted();
  } // optional observation, never retry generation
}
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
async function checkProfile(target: TrialTarget, signal: AbortSignal, onProfile?: (hash: string) => void) {
  return checkTrialTarget(target, signal, async (path, s, name) => {
    const info = await readLocalTrial(path, s, name);
    if (
      path === "/api/show" &&
      info &&
      typeof info === "object" &&
      "template" in info &&
      typeof info.template === "string" &&
      info.template.trim()
    ) {
      onProfile?.(sha(info.template));
    }
    return info;
  });
}

const dependencies = {
  allow: allowDeviceRequest,
  catalog: localTrialCatalog,
  check: checkProfile,
  inspect,
  generate,
  clock: Date.now,
};
function matches(target: TrialTarget, models: TrialTarget[]) {
  const same = models.filter((m) => m.digest === target.digest);
  const v = same[0];
  return (
    same.length === 1 &&
    v.name === target.name &&
    v.bytes === target.bytes &&
    v.quantization === target.quantization &&
    v.version === target.version
  );
}

export function publicCaptureHandler(overrides: Partial<typeof dependencies> = {}) {
  const deps = { ...dependencies, ...overrides };
  const tickets = new Map<string, Ticket>();
  let active: { id: string; stop: AbortController } | undefined;
  let scanning = false;
  async function run({ target, expires }: Ticket, signal: AbortSignal, emit: Emit) {
    const fail = (issue: CaptureIssue) => emit({ stage: "error", issue });
    let generating = false;
    try {
      let at = performance.now();
      const elapsed = () => {
        const end = performance.now(),
          ms = Math.floor(end - at);
        at = end;
        return ms;
      };
      const { targets } = await deps.catalog(signal);
      emit({ stage: "directory", ms: elapsed() });
      if (!matches(target, targets)) return fail("changed");
      signal.throwIfAborted();
      const start = performance.now();
      const snapshot = await deps.inspect(target, signal);
      const model = snapshot.models?.find((m) => m.name === target.name);
      if (snapshot.pressure?.level !== "normal") return fail("pressure");
      if (!model || !snapshot.models || !matches(target, snapshot.models) || model.capability !== "completion")
        return fail("changed");
      if (
        (model.resident !== "resident" && model.resident !== "absent") ||
        snapshot.models.some((m) => m !== model && m.resident !== "absent")
      )
        return fail("occupied");
      emit({
        stage: "device",
        ms: elapsed(),
        resident: model.resident,
        context: model.context,
        session: sha(snapshot.source),
      });
      signal.throwIfAborted();
      let template: string | null = null,
        finalTemplate: string | null = null;
      const ready = await deps.check(target, signal, (hash) => {
        template = hash;
      });
      emit({ stage: "artifact", ms: elapsed() });
      if (ready !== "ready") return fail("changed");
      if (deps.clock() >= expires) return fail("expired");
      signal.throwIfAborted();
      generating = true;
      const beforeAge = Math.ceil(performance.now() - start);
      const post = await deps.generate(target, signal, emit);
      signal.throwIfAborted();
      const stable = await deps.check(target, signal, (hash) => {
        finalTemplate = hash;
      });
      signal.throwIfAborted();
      if (stable !== "ready" || template !== finalTemplate) return fail("changed");
      emit({ stage: "verified", template, beforeAge, post: post ?? undefined });
    } catch {
      fail(
        signal.aborted
          ? signal.reason?.name === "TimeoutError"
            ? "timeout"
            : "cancelled"
          : generating
            ? "interrupted"
            : "blocked",
      );
    }
  }

  return async function (request: Request) {
    if (!(await deps.allow(request))) return reply({ reason: "disabled" }, 403);
    const action = request.headers.get("x-device-action"),
      id = request.headers.get("x-device-ticket");
    if (action === "stop" && isTrialID(id)) {
      const found = active?.id === id;
      if (found) active?.stop.abort();
      // The stop POST may beat the original request over a different socket.
      // Invalidate that outstanding option even if no job has started yet.
      tickets.delete(id);
      // This only acknowledges a signal, never Ollama's final state.
      return reply({ requested: found });
    }
    if (active || scanning) return reply({ reason: "busy" }, 409);
    for (const [key, item] of tickets) if (deps.clock() >= item.expires) tickets.delete(key);
    if (action === "catalog" && id === null) {
      scanning = true;
      try {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(7500)]);
        const { targets, excluded } = await deps.catalog(signal);
        signal.throwIfAborted();
        const eligible = targets.filter((m) => m.bytes <= sampleLimit && matches(m, targets));
        if (tickets.size + eligible.length > 4096) return reply({ reason: "busy" }, 429);
        const expires = deps.clock() + choiceLifetime;
        const options = eligible.map((target) => {
          const token = randomUUID();
          tickets.set(token, { target, expires });
          return {
            id: token,
            label: target.name,
            bytes: target.bytes,
            quantization: target.quantization,
            digest: target.digest,
            version: target.version,
          };
        });
        return reply({ options, excluded: excluded + targets.length - options.length, ttlMs: choiceLifetime });
      } catch {
        return reply({ reason: "blocked" }, 503);
      } finally {
        scanning = false;
      }
    }
    if (action !== "run" || !isTrialID(id) || request.headers.get("x-capture-consent") !== "public-one-v1")
      return reply({ reason: "blocked" }, 400);
    const ticket = tickets.get(id);
    if (!ticket) return reply({ reason: "expired" }, 409);
    // Spend before awaiting any checks. Neither a failed check nor a second
    // click may reuse consent. Hold the lock through postflight and abort.
    tickets.delete(id);
    const stop = new AbortController();
    active = { id, stop };
    const signal = AbortSignal.any([request.signal, stop.signal, AbortSignal.timeout(maxDuration)]);
    const encoder = new TextEncoder();
    let closed = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const emit: Emit = (event) => {
          if (!closed) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        void run(ticket, signal, emit).finally(() => {
          active = undefined;
          if (!closed) controller.close();
        });
      },
      cancel() {
        closed = true;
        stop.abort();
      },
    });
    return new Response(stream, {
      headers: { ...headers, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" },
    });
  };
}
export const runPublicCapture = publicCaptureHandler();
