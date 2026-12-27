import { request } from "node:http";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { validTrialName, validTrialQuant } from "./trial-profile";

type Bag = Record<string, unknown>;
function object(x: unknown): x is Bag {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
export type TrialTarget = { name: string; bytes: number; digest: string; quantization: string; version: string };
export type TrialRead = (
  path: "/api/tags" | "/api/version" | "/api/show",
  signal: AbortSignal,
  model?: string,
) => Promise<unknown>;

// No browser-supplied address or model. A direct loopback request also avoids
// following redirects and proxy environment settings on desktop installations.
export const readLocalTrial: TrialRead = async (path, signal, model) => {
  const body = path === "/api/show" ? JSON.stringify({ model, verbose: false }) : undefined;
  const res = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
    const req = request(
      {
        hostname: "127.0.0.1",
        port: 11434,
        path,
        agent: false,
        method: body ? "POST" : "GET",
        signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
        headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : undefined,
      },
      resolve,
    );
    req.on("error", reject);
    req.end(body);
  });
  if (res.statusCode !== 200) {
    res.destroy();
    throw Error("unavailable");
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of res) {
    bytes += chunk.length;
    if (bytes > 1024 * 1024) throw Error("large");
    chunks.push(chunk);
  }
  const raw = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  let members = 0;
  const data = JSON.parse(raw, (_, value) => {
    if (object(value)) members += Object.keys(value).length;
    return value;
  });
  if (countJsonMembers(raw, true) !== members) throw Error("duplicate");
  return data;
};
function remote(v: Bag) {
  return ["remote_model", "remote_host", "remote", "cloud", "remoteModel", "remoteHost"].some(
    (k) => v[k] != null && v[k] !== false && v[k] !== "",
  );
}
function normalizeDigest(v: unknown) {
  return typeof v === "string" && /^(sha256:)?[a-f0-9]{64}$/.test(v) ? v.replace(/^sha256:/, "") : null;
}

export async function localTrialCatalog(signal: AbortSignal, read = readLocalTrial) {
  const [tags, engine] = await Promise.all([read("/api/tags", signal), read("/api/version", signal)]);
  if (
    !object(tags) ||
    tags.error != null ||
    !Array.isArray(tags.models) ||
    tags.models.length > 512 ||
    !object(engine) ||
    engine.error != null ||
    typeof engine.version !== "string" ||
    !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(engine.version)
  )
    throw Error("catalog");
  const counts = new Map<string, number>();
  for (const m of tags.models) {
    if (!object(m)) continue;
    for (const name of new Set([m.name, m.model])) {
      if (typeof name === "string") {
        const key = name.toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  const targets: TrialTarget[] = [];
  for (const m of tags.models) {
    if (
      !object(m) ||
      m.error != null ||
      remote(m) ||
      !validTrialName(m.name) ||
      counts.get(m.name.toLowerCase()) !== 1 ||
      (m.model !== undefined && m.model !== m.name) ||
      !object(m.details) ||
      remote(m.details) ||
      m.details.format !== "gguf" ||
      typeof m.size !== "number" ||
      !Number.isSafeInteger(m.size) ||
      m.size <= 0 ||
      !validTrialQuant(m.details.quantization_level)
    )
      continue;
    const digest = normalizeDigest(m.digest);
    if (digest)
      targets.push({
        digest,
        version: engine.version,
        bytes: m.size,
        name: m.name,
        quantization: m.details.quantization_level,
      });
  }
  targets.sort((a, b) => a.bytes - b.bytes || a.name.localeCompare(b.name));
  return { targets, excluded: tags.models.length - targets.length };
}

export async function checkTrialTarget(target: TrialTarget, signal: AbortSignal, read = readLocalTrial) {
  const { targets } = await localTrialCatalog(signal, read);
  const current = targets.find((v) => v.name === target.name);
  if (
    !current ||
    current.version !== target.version ||
    current.digest !== target.digest ||
    current.quantization !== target.quantization ||
    current.bytes !== target.bytes
  )
    return "changed";
  const v = await read("/api/show", signal, current.name);
  if (
    !object(v) ||
    v.error != null ||
    (v.model !== undefined && v.model !== current.name) ||
    (v.name !== undefined && v.name !== current.name) ||
    remote(v) ||
    !object(v.details) ||
    remote(v.details) ||
    v.details.format !== "gguf" ||
    v.details.quantization_level !== target.quantization ||
    (v.digest !== undefined && normalizeDigest(v.digest) !== target.digest)
  )
    return "changed";
  if (!Array.isArray(v.capabilities) || !v.capabilities.includes("completion")) return "unsupported";
  return "ready";
}
