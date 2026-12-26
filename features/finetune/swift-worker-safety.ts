import { createHmac, timingSafeEqual } from "node:crypto";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const packageMap = z.record(z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/u), z.string().trim().min(1).max(128)).default({});
const inputSchema = z.object({
  restoredCheckpointPlugins: z.array(z.string().trim().min(1).max(160)).max(128).default([]),
  mediaPaths: z.array(z.string().trim().min(1).max(4096)).max(256).default([]),
  controlMessage: z.object({
    timestampMs: z.number().int().safe().nonnegative(),
    nonce: z.string().regex(/^[a-f0-9-]{16,128}$/iu),
    action: z.enum(["restore-checkpoint", "start-worker", "stop-worker"]),
    checkpointDigest: z.string().regex(/^[a-f0-9]{64}$/iu),
  }).strict().optional(),
  controlSignature: z.string().regex(/^[a-f0-9]{64}$/iu).optional(),
  packageVersions: packageMap,
  topology: z.object({
    worldSize: z.number().int().min(1).max(4096),
    tensorParallel: z.number().int().min(1).max(4096),
    pipelineParallel: z.number().int().min(1).max(4096),
    contextParallel: z.number().int().min(1).max(4096).default(1),
    expertParallel: z.number().int().min(1).max(4096).default(1),
    expertTensorParallel: z.number().int().min(1).max(4096).default(1),
  }).strict(),
}).strict();
export type SwiftWorkerSafetyPreflightInput = z.infer<typeof inputSchema>;

export function parseSwiftWorkerSafetyPreflightInput(value: unknown): SwiftWorkerSafetyPreflightInput {
  return inputSchema.parse(value);
}

function stableJson(value: unknown): string {
  const normalize = (entry: unknown): unknown => {
    if (Array.isArray(entry)) return entry.map(normalize);
    if (entry && typeof entry === "object") {
      return Object.fromEntries(Object.entries(entry as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, normalize(child)]));
    }
    return entry;
  };
  return JSON.stringify(normalize(value));
}

function configuredList(name: string, separator = ",") {
  return (process.env[name] || "").split(separator).map((value) => value.trim()).filter(Boolean);
}

function expectedPackageVersions() {
  const parsed: Record<string, string> = {};
  for (const entry of configuredList("MODELSCOPE_SWIFT_EXPECTED_PACKAGES")) {
    const separator = entry.indexOf("=");
    if (separator <= 0 || separator === entry.length - 1) continue;
    const name = entry.slice(0, separator).trim();
    const version = entry.slice(separator + 1).trim();
    if (name && version) parsed[name] = version;
  }
  return parsed;
}

async function resolveMediaPathWithinRoots(mediaPath: string, roots: string[]) {
  const candidate = await realpath(path.resolve(mediaPath));
  const allowedRoots = await Promise.all(roots.map((root) => realpath(path.resolve(root)).catch(() => "")));
  return allowedRoots.some((root) => {
    if (!root) return false;
    const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
    return candidate === root || candidate.startsWith(prefix);
  });
}

function verifyControlSignature(input: {
  message?: z.infer<typeof inputSchema>["controlMessage"];
  signature?: string;
}) {
  const secret = process.env.MODELSCOPE_SWIFT_CONTROL_HMAC_KEY || "";
  if (!secret || !input.message || !input.signature) return false;
  if (Math.abs(Date.now() - input.message.timestampMs) > 120_000) return false;
  const expected = createHmac("sha256", secret).update(stableJson(input.message)).digest();
  const received = Buffer.from(input.signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function preflightSwiftWorkerSafety(value: unknown) {
  const input = parseSwiftWorkerSafetyPreflightInput(value);
  const blockers: string[] = [];
  const pluginAllowlist = new Set(configuredList("MODELSCOPE_SWIFT_CHECKPOINT_PLUGIN_ALLOWLIST"));
  const deniedPlugins = input.restoredCheckpointPlugins.filter((plugin) => !pluginAllowlist.has(plugin));
  const checkpointPluginsAuthorized = deniedPlugins.length === 0;
  if (!checkpointPluginsAuthorized) blockers.push(`Checkpoint plugins lack explicit authority: ${deniedPlugins.join(", ")}.`);

  const mediaRoots = configuredList("MODELSCOPE_SWIFT_ALLOWED_MEDIA_ROOTS", path.delimiter);
  const mediaPathChecks = await Promise.all(input.mediaPaths.map(async (mediaPath) => {
    try {
      return { path: mediaPath, allowed: await resolveMediaPathWithinRoots(mediaPath, mediaRoots) };
    } catch {
      return { path: mediaPath, allowed: false };
    }
  }));
  const mediaPathsContained = mediaPathChecks.every((entry) => entry.allowed);
  if (!mediaPathsContained) blockers.push("One or more media paths are missing, unresolved, or outside configured allowed roots.");

  const controlMessageVerified = verifyControlSignature({
    message: input.controlMessage,
    signature: input.controlSignature,
  });
  if (!controlMessageVerified) blockers.push("No valid HMAC-authenticated worker control message was supplied.");

  const expectedPackages = expectedPackageVersions();
  const packagePinsConfigured = Boolean(expectedPackages["ms-swift"]);
  const packageVersionsMatch = packagePinsConfigured && Object.entries(expectedPackages).every(
    ([name, version]) => input.packageVersions[name] === version,
  );
  if (!packagePinsConfigured) blockers.push("MODELSCOPE_SWIFT_EXPECTED_PACKAGES must define an exact ms-swift version pin.");
  else if (!packageVersionsMatch) blockers.push("Observed SWIFT runtime package versions do not match the configured exact pins.");

  const topology = input.topology;
  const tensorPipelineContext = topology.tensorParallel * topology.pipelineParallel * topology.contextParallel;
  const baseTopologyValid = Number.isSafeInteger(tensorPipelineContext) &&
    topology.worldSize % tensorPipelineContext === 0;
  const dataParallelSize = baseTopologyValid ? topology.worldSize / tensorPipelineContext : 0;
  const expertTopologyValid = topology.tensorParallel % topology.expertTensorParallel === 0 &&
    dataParallelSize % topology.expertParallel === 0;
  const worldTopologyValid = baseTopologyValid && dataParallelSize > 0;
  const megatronTopologyValid = worldTopologyValid && expertTopologyValid;
  if (!megatronTopologyValid) blockers.push("Megatron world-size, tensor, pipeline, context, expert, or expert-tensor parallel dimensions are inconsistent.");

  return {
    ok: blockers.length === 0,
    schemaVersion: "finetune.swift-worker-safety-preflight.v1" as const,
    generatedAt: new Date().toISOString(),
    executable: false as const,
    scope: "operator-supplied-local-preflight-only" as const,
    checks: {
      checkpointPluginsAuthorized,
      mediaPathsContained,
      controlMessageVerified,
      packagePinsConfigured,
      packageVersionsMatch,
      megatronTopologyValid,
    },
    deniedPlugins,
    mediaPathChecks,
    expectedPackages,
    observedPackageNames: Object.keys(input.packageVersions).sort(),
    topology,
    blockers,
    workerSupport: {
      backendId: "modelscope-swift" as const,
      executableWorkerPresent: false as const,
      resumeSupported: false as const,
    },
  };
}
