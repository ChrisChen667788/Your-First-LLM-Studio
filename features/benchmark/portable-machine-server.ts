import { createHash, randomUUID } from "node:crypto";
import { stat, statfs } from "node:fs/promises";
import { freemem, homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { resolveLocalDataRoot } from "@/lib/agent/local-data-root.mjs";
import { readPressure } from "@/scripts/local-device-check.mjs";
import { loadLoopback } from "@/features/runtime/private-loopback";
import { reportsRemote } from "@/features/runtime/remote-flags";
import { allowDeviceRequest } from "./device-launch";
import { localTrialCatalog, readLocalTrial, type TrialTarget } from "./trial-catalog";
import { observation, type MachineModel, type Observation } from "./portable-machine";

// Session-scoped evidence. A server restart or different process invalidates
// differences. Neither absolute paths nor host identifiers leave this module.
const source = randomUUID();
const keyOf = (s: string) =>
  createHash("sha256")
    .update(source + "\n" + s)
    .digest("hex");
async function volume(resolve: () => string) {
  try {
    const { dir } = resolveLocalDataRoot(resolve());
    const before = await stat(dir);
    if (!before.isDirectory()) return null;
    const free = await statfs(dir, { bigint: true });
    const after = await stat(dir);
    const bytes = Number(free.bavail * free.bsize);
    if (before.dev !== after.dev || before.ino !== after.ino || !Number.isSafeInteger(bytes) || bytes < 0) return null;
    return { id: keyOf(String(before.dev)), bytes };
  } catch {
    return null;
  }
}

type Bag = Record<string, unknown>;
const bag = (v: unknown): v is Bag => v !== null && typeof v === "object" && !Array.isArray(v);

async function instances(signal: AbortSignal) {
  const reply = await loadLoopback(11434)("http://127.0.0.1:11434/api/ps", { signal, method: "GET" });
  if (reply.status !== 200 || !reply.body) {
    await reply.body?.cancel();
    return null;
  }
  const reader = reply.body.getReader();
  const chunks: Uint8Array[] = [];
  try {
    let length = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 1024 * 1024) return null;
      chunks.push(value);
    }
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    let count = 0;
    const data: unknown = JSON.parse(raw, (_, value) => {
      if (bag(value)) count += Object.keys(value).length;
      return value;
    });
    return count === countJsonMembers(raw, true) ? data : null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function conflicts(row: Bag, model: TrialTarget) {
  const details = bag(row.details) ? row.details : null;
  return (
    row.error != null ||
    reportsRemote(row) ||
    reportsRemote(details) ||
    (row.model !== undefined && row.model !== model.name) ||
    (row.name !== undefined && row.name !== model.name) ||
    (row.digest !== undefined &&
      (typeof row.digest !== "string" || row.digest.replace(/^sha256:/, "") !== model.digest)) ||
    (details?.quantization_level !== undefined && details.quantization_level !== model.quantization) ||
    (details?.format !== undefined && details.format !== "gguf")
  );
}

export function machineModel(model: TrialTarget, ps: unknown, info?: unknown): MachineModel {
  const row: MachineModel = { ...model, resident: "unknown", context: null, capability: "unknown" };
  if (bag(info)) {
    if (conflicts(info, model)) row.capability = "disputed";
    else if (Array.isArray(info.capabilities) && info.capabilities.every((v) => typeof v === "string"))
      row.capability = info.capabilities.includes("completion") ? "completion" : "unsupported";
  }
  if (!bag(ps) || reportsRemote(ps) || ps.error != null || !Array.isArray(ps.models) || ps.models.length > 512)
    return row;
  const entries: Bag[] = [];
  for (const value of ps.models) {
    if (
      !bag(value) ||
      value.error != null ||
      ![value.name, value.model].some((key) => typeof key === "string" && !!key.trim())
    )
      return row;
    if (
      [value.name, value.model].some((key) => typeof key === "string" && key.toLowerCase() === model.name.toLowerCase())
    )
      entries.push(value);
  }
  if (!entries.length) return { ...row, resident: "absent" };
  const match = entries[0];
  if (entries.length !== 1 || conflicts(match, model)) return { ...row, resident: "disputed" };
  if (!match.digest) return row;
  const n = match.context_length;
  return {
    ...row,
    resident: "resident",
    context: typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null,
  };
}

// Select /api/show by a catalog digest, never a path, name or prompt from the browser.
// Do not probe a model if several names resolve to the same digest.
export async function collectMachine(
  signal: AbortSignal,
  digest: string | null,
  read = readLocalTrial,
  list = instances,
): Promise<Observation> {
  const at = Date.now();
  const pressure = readPressure();
  let free = null;
  try {
    const bytes = freemem();
    if (Number.isSafeInteger(bytes) && bytes >= 0) free = bytes;
  } catch {}
  const [cache, tasks, temporary, ps, catalog] = await Promise.all([
    volume(() => process.env.OLLAMA_MODELS?.trim() || join(homedir(), ".ollama", "models")),
    volume(() => resolveLocalDataRoot().dir),
    volume(tmpdir),
    list(signal).catch(() => null),
    localTrialCatalog(signal, read).catch(() => null),
  ]);
  const selected = catalog?.targets.filter((m) => m.digest === digest);
  const model = selected?.length === 1 ? selected[0] : undefined;
  const info = model ? await read("/api/show", signal, model.name).catch(() => null) : null;
  const platform = process.platform;
  return {
    source,
    at,
    system: platform === "darwin" || platform === "linux" || platform === "win32" ? platform : "other",
    pressure,
    free,
    cache,
    tasks,
    temporary,
    models: catalog?.targets.map((m) => machineModel(m, ps, m === model ? info : null)) ?? null,
  };
}

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export function machineHandler(read = collectMachine) {
  let busy = false;
  return async (request: Request) => {
    const digest = request.headers.get("x-machine-digest");
    if (request.headers.get("x-device-action") !== "resource-snapshot" || !(await allowDeviceRequest(request)))
      return reply({ enabled: false }, 403);
    if (digest !== null && !/^[a-f0-9]{64}$/.test(digest)) return reply({ enabled: false }, 400);
    if (busy) return reply({ busy: true }, 409);
    busy = true;
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6500)]);
      const snapshot = await read(signal, digest);
      signal.throwIfAborted();
      return reply(observation.parse(snapshot));
    } catch {
      return reply({ available: false }, 503);
    } finally {
      busy = false;
    }
  };
}
export const inspectPortableMachine = machineHandler();
