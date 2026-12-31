import { z } from "zod";
import { validTrialName, validTrialQuant } from "./trial-profile";

export const machineLifetime = 60_000;
export const disks = ["cache", "tasks", "temporary"] as const;
const bytes = z.number().int().nonnegative();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const volume = z.object({ id: digest, bytes }).strict().nullable();
const machineModel = z
  .object({
    name: z.string().refine(validTrialName),
    digest,
    quantization: z.string().refine(validTrialQuant),
    version: z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/),
    bytes: bytes.positive(),
    resident: z.enum(["resident", "absent", "unknown", "disputed"]),
    capability: z.enum(["completion", "unsupported", "unknown", "disputed"]),
    context: z.number().int().positive().nullable(),
  })
  .strict();
export const observation = z
  .object({
    at: z.number().int().positive().max(8640000000000000),
    source: z.string().uuid(),
    system: z.enum(["darwin", "linux", "win32", "other"]),
    pressure: z
      .object({
        level: z.enum(["normal", "warning", "critical"]),
        sensor: z.enum(["darwin-vm", "available-ratio"]),
      })
      .strict()
      .nullable(),
    free: bytes.nullable(),
    cache: volume,
    tasks: volume,
    temporary: volume,
    models: z
      .array(machineModel)
      .max(512)
      .refine((rows) => new Set(rows.map((row) => row.name.toLowerCase())).size === rows.length)
      .nullable(),
  })
  .strict();

export type Observation = z.infer<typeof observation>;
export type MachineModel = z.infer<typeof machineModel>;
export type MachineSettings = { model: MachineModel; limit: string; template: string };
export const freshObservation = (s: Observation, now: number) => now >= s.at && now - s.at < machineLifetime;

export function snapshotDelta(a: Observation, b: Observation, key: (typeof disks)[number] | "free") {
  if (a.source !== b.source || a.system !== b.system || a.at >= b.at) return null;
  if (key === "free") return a.free === null || b.free === null ? null : b.free - a.free;
  const x = a[key],
    y = b[key];
  return x && y && x.id === y.id ? y.bytes - x.bytes : null;
}

export function modelChanges(a: MachineSettings, b: MachineSettings) {
  const changes: Array<
    "name" | "digest" | "quantization" | "version" | "bytes" | "limit" | "template" | "context" | "disputed"
  > = [];
  for (const key of ["name", "digest", "quantization", "version", "bytes"] as const)
    if (a.model[key] !== b.model[key]) changes.push(key);
  if (a.model.context !== null && b.model.context !== null && a.model.context !== b.model.context)
    changes.push("context");
  if (a.limit !== b.limit) changes.push("limit");
  if (a.template !== b.template) changes.push("template");
  if ([a.model, b.model].some((m) => m.resident === "disputed" || m.capability === "disputed"))
    changes.push("disputed");
  return changes;
}

export function machineReload(a?: MachineModel, b?: MachineModel) {
  if (!b || b.resident !== "absent" || b.capability === "unsupported" || b.capability === "disputed") return false;
  return (
    !!a && a.resident === "resident" && a.name === b.name && a.digest === b.digest && a.quantization === b.quantization
  );
}
