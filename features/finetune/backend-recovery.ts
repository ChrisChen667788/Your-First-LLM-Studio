import { createHash } from "node:crypto";
import { z } from "zod";

export const FINETUNE_RECOVERY_SCHEMA_VERSION = "finetune.backend-recovery.v1" as const;
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const text = z.string().trim().min(1);
const fileSchema = z.object({
  path: text.refine((value) => !/^(?:\/|[A-Za-z]:)/u.test(value) && !value.includes("\\") &&
    value.split("/").every((part) => part !== ".." && part !== "." && part !== ""), "Artifact paths must be relative and contained."),
  bytes: z.number().int().positive(),
  sha256,
}).strict();
const identitySchema = z.object({
  backendId: z.enum(["mlx-lm", "llama-factory", "modelscope-swift", "transformers-peft"]),
  backendVersion: text,
  environment: z.object({
    platform: text,
    architecture: text,
    pythonVersion: text,
    pythonSha256: sha256,
    workerSha256: sha256,
    packages: z.record(text, text).refine((value) => Object.keys(value).length > 0),
  }).strict(),
  model: z.object({ ref: text, sha256 }).strict(),
  dataset: z.object({ id: text, sha256 }).strict(),
  configSha256: sha256,
  recipeSha256: sha256,
}).strict();
const manifestSchema = z.object({
  schemaVersion: z.literal(FINETUNE_RECOVERY_SCHEMA_VERSION),
  jobId: text,
  identity: identitySchema,
  checkpoint: fileSchema.extend({ step: z.number().int().positive(), adapterConfig: fileSchema }).strict(),
  evaluation: fileSchema,
  manifestDigest: sha256,
}).strict();

export type FineTuneRecoveryIdentity = z.infer<typeof identitySchema>;
export type FineTuneRecoveryFile = z.infer<typeof fileSchema>;
export type FineTuneRecoveryManifest = z.infer<typeof manifestSchema>;

export function fineTuneRecoveryDigest(value: unknown): string {
  const canonical = (entry: unknown): unknown => {
    if (Array.isArray(entry)) return entry.map(canonical);
    if (entry && typeof entry === "object") {
      return Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([key, child]) => [key, canonical(child)]));
    }
    return entry;
  };
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

// Capability declarations alone must never turn a preview adapter into a worker.
export function fineTuneWorkerSupport(backendId: string) {
  return {
    training: backendId === "mlx-lm",
    resume: false,
    worker: backendId === "mlx-lm" ? "scripts/finetune_worker.py" : null,
    resumeBlocker: backendId === "mlx-lm"
      ? "The MLX worker has no checkpoint resume or optimizer/cursor restoration contract. Rerun is a fresh job."
      : `${backendId} has no executable worker in this checkout.`,
  } as const;
}

export function buildPinnedFineTuneRecoveryManifest(
  input: Omit<FineTuneRecoveryManifest, "schemaVersion" | "manifestDigest">,
): FineTuneRecoveryManifest {
  const payload = manifestSchema.omit({ manifestDigest: true }).parse({
    ...input, schemaVersion: FINETUNE_RECOVERY_SCHEMA_VERSION,
  });
  return { ...payload, manifestDigest: fineTuneRecoveryDigest(payload) };
}

export function parseFineTuneRecoveryManifest(value: unknown, expectedDigest: string) {
  const manifest = manifestSchema.parse(value);
  const { manifestDigest, ...payload } = manifest;
  if (manifestDigest !== expectedDigest || fineTuneRecoveryDigest(payload) !== manifestDigest) {
    throw new Error("Recovery manifest digest mismatch.");
  }
  return manifest;
}

export function preflightFineTuneResume(input: {
  manifest: unknown;
  expectedManifestDigest: string;
  jobId: string;
  identity: FineTuneRecoveryIdentity;
  checkpoint: FineTuneRecoveryManifest["checkpoint"];
}) {
  const blockers: string[] = [];
  try {
    const manifest = parseFineTuneRecoveryManifest(input.manifest, input.expectedManifestDigest);
    const current = identitySchema.parse(input.identity);
    if (manifest.jobId !== input.jobId) blockers.push("Recovery job mismatch.");
    for (const key of Object.keys(current) as Array<keyof FineTuneRecoveryIdentity>) {
      if (fineTuneRecoveryDigest(current[key]) !== fineTuneRecoveryDigest(manifest.identity[key])) {
        blockers.push(`Recovery ${key} mismatch.`);
      }
    }
    if (fineTuneRecoveryDigest(manifest.checkpoint) !== fineTuneRecoveryDigest(input.checkpoint)) {
      blockers.push("Recovery checkpoint mismatch.");
    }
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : "Invalid recovery manifest.");
  }
  const worker = fineTuneWorkerSupport(input.identity?.backendId);
  if (!worker.training) blockers.push(worker.resumeBlocker);
  return {
    inputsMatch: blockers.length === 0,
    executable: false as const,
    blockers: [...blockers, worker.resumeBlocker],
    productionStatus: "hold" as const,
    scope: "local-preflight-only" as const,
  };
}
