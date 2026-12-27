import { z } from "zod";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { localLoadSchema, services, type LocalLoad } from "./local-load";

export const loadEnvironmentSchema = "studio.load-environment.v1";
export const serviceProbeSchema = "studio.load-service-check.v1";
export const maxEnvironmentBytes = 16384;
export const safeVersion = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const size = z.number().int().positive().max(1_000_000_000).nullable();
const reading = z.strictObject({
  version: z.string().regex(safeVersion).nullable(),
  resident: z.enum(["loaded", "absent", "unknown"]),
  loadedContext: size,
  catalogLimit: size,
  others: z.number().int().nonnegative().max(100_000).nullable(),
}).refine(r => r.resident === "loaded" || r.loadedContext === null);
export type LoadReading = z.infer<typeof reading>;
const environment = z.strictObject({
  schema:z.literal(loadEnvironmentSchema), service:z.enum(services),
  reportSha256:z.string().regex(/^[a-f0-9]{64}$/),
  readings:z.array(reading.nullable()).min(1).max(5),
});
const probe = z.strictObject({
  schema:z.literal(serviceProbeSchema), service:z.enum(services), port:z.number().int().min(1024).max(65535),
  nodeSupported:z.boolean(), projectRoot:z.boolean(),
  state:z.enum(["setup","refused","protocol","missing","absent","unknown","loaded"]),
  version:z.string().regex(safeVersion).nullable(),
});
export type ServiceProbe = z.infer<typeof probe>;

function decode<T>(raw:string, schema:z.ZodType<T>):T {
  if (raw.length > maxEnvironmentBytes || new TextEncoder().encode(raw).length > maxEnvironmentBytes) throw Error("size");
  const source = raw.trim();
  const value = schema.parse(JSON.parse(source));
  // Every permitted object is shallow, with closed field names and no free text.
  if (countJsonMembers(source,true) !== countJsonMembers(JSON.stringify(value),true)) throw Error("duplicate");
  return value;
}
export function parseServiceProbe(raw:string, service:string, port:number) {
  const p = decode(raw,probe);
  // probeService only samples versions after finding the requested model.
  // The version and residency checks run independently, so "unknown" can
  // still carry a version, including for a compatible vLLM endpoint.
  const canReadVersion = p.service !== "lm-studio" && ["loaded","absent","unknown"].includes(p.state);
  if (p.service !== service || p.port !== port || (p.state === "setup") !== (!p.nodeSupported || !p.projectRoot) ||
    (p.version !== null && !canReadVersion) ||
    (p.service === "vllm" && ["loaded","absent"].includes(p.state))) throw Error("mismatch");
  return p;
}

export async function parseLoadEnvironment(raw:string, report:LocalLoad, source:string) {
  const meta = decode(raw,environment);
  if (report.schema !== localLoadSchema || meta.service !== report.service || meta.readings.length !== report.batches.length+1)
    throw Error("mismatch");
  if (new Set(meta.readings.flatMap(s=>s ? [s.catalogLimit] : [])).size > 1 ||
    meta.readings.some(s=>s && (report.service==="vllm" &&
      (s.resident!=="unknown" || s.catalogLimit!==null || s.others!==null) ||
      report.service==="lm-studio" && s.version!==null ||
      s.resident==="unknown" && s.others!==null))) throw Error("context");
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source));
  const hex = Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
  if (meta.reportSha256 !== hex) throw Error("mismatch");
  if (report.service==="ollama" && report.loadedContext !== null &&
    meta.readings.some(r=>r?.loadedContext!==report.loadedContext)) throw Error("context");
  return meta.readings;
}

export function describeReadings(samples:(LoadReading|null)[]) {
  const trend = (key:keyof LoadReading): "unknown"|"changed"|"partial"|"consistent" => {
    const values = samples.map(r=>r?.[key]).filter(v=>v!=null && v!=="unknown");
    return !values.length ? "unknown" : new Set(values).size>1 ? "changed"
      : values.length<samples.length || values.length===1 ? "partial" : "consistent";
  };
  return {
    version:trend("version"), loadedContext:trend("loadedContext"), catalogLimit:trend("catalogLimit"),
    resident:trend("resident"), others:trend("others"),
    exceeds:samples.some(r=>r?.loadedContext!=null && r.catalogLimit!=null && r.loadedContext>r.catalogLimit),
  };
}
