import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync, existsSync, fstatSync, openSync, readFileSync, readdirSync,
  readSync, realpathSync, statSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  buildPinnedFineTuneRecoveryManifest, fineTuneRecoveryDigest,
  parseFineTuneRecoveryManifest, preflightFineTuneResume,
  type FineTuneRecoveryFile, type FineTuneRecoveryIdentity,
  type FineTuneRecoveryManifest,
} from "@/features/finetune/backend-recovery";
import type { FineTuneJobBundle } from "./store-internal";

export const RUN_PROVENANCE_FILE = "execution-provenance.json";
export const RECOVERY_MANIFEST_FILE = "recovery-manifest.json";

export function hashFineTuneFile(filePath: string) {
  const fd = openSync(filePath, "r");
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || before.size <= 0) throw new Error(`Empty or non-file artifact: ${filePath}`);
    const hash = createHash("sha256");
    const buffer = Buffer.alloc(1024 * 1024);
    let bytes = 0;
    let count: number;
    while ((count = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, count));
      bytes += count;
    }
    const after = fstatSync(fd);
    if (bytes !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) {
      throw new Error(`Artifact changed during read-back: ${filePath}`);
    }
    return { bytes, sha256: hash.digest("hex") };
  } finally {
    closeSync(fd);
  }
}

function containedRecoveryPath(root: string, candidate: string) {
  const resolvedRoot = realpathSync(root);
  const resolved = realpathSync(path.resolve(root, candidate));
  const relative = path.relative(resolvedRoot, resolved);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Recovery artifact must stay inside its job/package directory.");
  }
  return { resolved, relative: relative.split(path.sep).join("/") };
}

export function readFineTuneRecoveryFile(root: string, candidate: string): FineTuneRecoveryFile {
  const { resolved, relative } = containedRecoveryPath(root, candidate);
  return { path: relative, ...hashFineTuneFile(resolved) };
}

function hashDirectory(root: string, allowExternalModelBlobs = false) {
  const rootReal = realpathSync(root);
  const entries: Array<{ path: string; bytes: number; sha256: string }> = [];
  const visit = (directory: string, ancestors: Set<string>) => {
    const real = realpathSync(directory);
    if (ancestors.has(real)) throw new Error("Cyclic model/dataset directory.");
    const next = new Set([...ancestors, real]);
    for (const name of readdirSync(directory).sort()) {
      if (name === ".cache" || name === ".git") continue;
      const filePath = path.join(directory, name);
      const relative = path.relative(rootReal, realpathSync(filePath));
      if (!allowExternalModelBlobs && (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))) {
        throw new Error("Prepared dataset files must stay inside the pinned dataset directory.");
      }
      if (statSync(filePath).isDirectory()) visit(filePath, next);
      else entries.push({ path: path.relative(root, filePath), ...hashFineTuneFile(filePath) });
    }
  };
  visit(root, new Set());
  if (!entries.length) throw new Error("Model/dataset directory is empty.");
  return fineTuneRecoveryDigest(entries);
}

export function captureFineTuneRecoveryIdentity(input: {
  bundle: FineTuneJobBundle;
  python: string;
  worker: string;
}): FineTuneRecoveryIdentity {
  const { bundle } = input;
  if (bundle.plan.trainingBackend !== "mlx-lm-lora") throw new Error("No executable worker for this backend.");
  if (!path.isAbsolute(bundle.plan.modelRef) || !existsSync(bundle.plan.modelRef)) {
    throw new Error("Recovery requires a local, content-pinned model; a mutable remote model ID is insufficient.");
  }
  // Only stdlib metadata is read; MLX is not imported and no model is loaded.
  const probe = spawnSync(input.python, ["-c", [
    "import importlib.metadata as m, json, platform",
    "print(json.dumps({'pythonVersion': platform.python_version(), 'packages': {d.metadata['Name']: d.version for d in m.distributions() if d.metadata['Name']}}))",
  ].join("\n")], { encoding: "utf8", timeout: 10_000, maxBuffer: 1024 * 1024 });
  if (probe.status !== 0) throw new Error("Cannot read pinned Python/backend environment.");
  const environment = JSON.parse(probe.stdout) as { pythonVersion: string; packages: Record<string, string> };
  const backendVersion = environment.packages["mlx-lm"] || environment.packages["mlx_lm"];
  if (!backendVersion) throw new Error("Installed MLX-LM version is missing.");
  return {
    backendId: "mlx-lm",
    backendVersion,
    environment: {
      platform: process.platform, architecture: process.arch,
      ...environment,
      pythonSha256: hashFineTuneFile(realpathSync(input.python)).sha256,
      workerSha256: hashFineTuneFile(input.worker).sha256,
    },
    model: { ref: bundle.plan.modelRef, sha256: hashDirectory(bundle.plan.modelRef, true) },
    dataset: { id: bundle.dataset.id, sha256: fineTuneRecoveryDigest({
      sourcePath: bundle.dataset.sourcePath || null,
      format: bundle.dataset.format,
      prepared: hashDirectory(bundle.plan.datasetDir),
      source: bundle.dataset.sourcePath ? hashFineTuneFile(bundle.dataset.sourcePath) : null,
    }) },
    configSha256: hashFineTuneFile(bundle.plan.configFile).sha256,
    recipeSha256: fineTuneRecoveryDigest({ recipe: bundle.recipe, plan: bundle.plan }),
  };
}

type RunProvenance = {
  schemaVersion: "finetune.run-provenance.v1";
  jobId: string;
  identity: FineTuneRecoveryIdentity | null;
  blockers: string[];
  provenanceDigest: string;
};

export function pinFineTuneRunProvenance(input: {
  jobId: string; bundlePath: string; bundle: FineTuneJobBundle; python: string; worker: string;
}) {
  const identity = captureFineTuneRecoveryIdentity(input);
  const payload = { schemaVersion: "finetune.run-provenance.v1" as const, jobId: input.jobId, identity, blockers: [] as string[] };
  const record: RunProvenance = { ...payload, provenanceDigest: fineTuneRecoveryDigest(payload) };
  writeFileSync(path.join(input.bundlePath, RUN_PROVENANCE_FILE), `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });
  return record;
}

export function readFineTuneRunProvenance(bundlePath: string, jobId: string) {
  readFineTuneRecoveryFile(bundlePath, RUN_PROVENANCE_FILE);
  const record = JSON.parse(readFileSync(path.join(bundlePath, RUN_PROVENANCE_FILE), "utf8")) as RunProvenance;
  const { provenanceDigest, ...payload } = record;
  if (record.schemaVersion !== "finetune.run-provenance.v1" || record.jobId !== jobId ||
      provenanceDigest !== fineTuneRecoveryDigest(payload)) {
    throw new Error("Invalid pinned run provenance; recovery remains HOLD.");
  }
  return record;
}

export function readFineTuneRecoveryBundle(bundlePath: string) {
  readFineTuneRecoveryFile(bundlePath, "job-bundle.json");
  const bundle = JSON.parse(readFileSync(path.join(bundlePath, "job-bundle.json"), "utf8")) as FineTuneJobBundle;
  const expected = {
    outputDir: "artifacts", adapterPath: "artifacts", datasetDir: "dataset",
    configFile: "mlx-lora-config.yaml", metricsFile: "metrics.jsonl", stateFile: "state.json", logFile: "worker.log",
  } as const;
  if (bundle.kind !== "first-llm-studio-finetune-job") throw new Error("Invalid recovery job bundle.");
  for (const [key, name] of Object.entries(expected)) {
    if (path.resolve(bundle.plan[key as keyof typeof expected]) !== path.resolve(bundlePath, name)) {
      throw new Error(`Recovery bundle ${key} is outside the canonical job boundary.`);
    }
    if (existsSync(path.join(bundlePath, name))) containedRecoveryPath(bundlePath, name);
  }
  readFineTuneRecoveryFile(bundlePath, bundle.plan.configFile);
  return bundle;
}

export function readPinnedFineTuneRun(bundlePath: string, jobId: string) {
  const record = readFineTuneRunProvenance(bundlePath, jobId);
  if (!record.identity) throw new Error("Missing pinned run provenance; recovery remains HOLD.");
  return record.identity;
}

export function validateFineTuneCheckpoint(filePath: string) {
  const fd = openSync(filePath, "r");
  try {
    const size = fstatSync(fd).size;
    const prefix = Buffer.alloc(8);
    if (readSync(fd, prefix, 0, 8, 0) !== 8) throw new Error("Invalid safetensors checkpoint header.");
    const length = Number(prefix.readBigUInt64LE());
    if (!Number.isSafeInteger(length) || length < 2 || length > 16 * 1024 * 1024 || length + 8 >= size) {
      throw new Error("Invalid safetensors checkpoint size.");
    }
    const header = Buffer.alloc(length);
    if (readSync(fd, header, 0, length, 8) !== length) throw new Error("Truncated checkpoint header.");
    const tensors = JSON.parse(header.toString("utf8")) as Record<string, { dtype: string; shape: number[]; data_offsets: number[] }>;
    const widths: Record<string, number> = { BOOL: 1, U8: 1, I8: 1, I16: 2, U16: 2, F16: 2, BF16: 2, I32: 4, U32: 4, F32: 4, I64: 8, U64: 8, F64: 8 };
    let end = 0;
    const values = Object.entries(tensors).filter(([key]) => key !== "__metadata__").map(([, value]) => value);
    values.sort((a, b) => a.data_offsets?.[0] - b.data_offsets?.[0]);
    if (!values.length) throw new Error("Checkpoint has no tensors.");
    for (const tensor of values) {
      const offsets = tensor?.data_offsets;
      if (!Array.isArray(offsets) || offsets.length !== 2 || !offsets.every(Number.isSafeInteger) ||
          offsets[0] !== end || offsets[1] < end || !Array.isArray(tensor.shape) ||
          !tensor.shape.every((n) => Number.isSafeInteger(n) && n >= 0) || !widths[tensor.dtype] ||
          tensor.shape.reduce((a, b) => a * b, 1) * widths[tensor.dtype] !== offsets[1] - offsets[0]) {
        throw new Error("Invalid checkpoint tensor layout.");
      }
      end = offsets[1];
    }
    if (end !== size - length - 8) throw new Error("Truncated or trailing checkpoint payload.");
  } finally { closeSync(fd); }
}

export function readFineTuneRecoveryArtifacts(input: {
  root: string; checkpointPath: string; step: number; evaluationPath: string; adapterConfigPath: string;
}) {
  const checkpoint = readFineTuneRecoveryFile(input.root, input.checkpointPath);
  const adapterConfig = readFineTuneRecoveryFile(input.root, input.adapterConfigPath);
  const evaluation = readFineTuneRecoveryFile(input.root, input.evaluationPath);
  validateFineTuneCheckpoint(path.join(input.root, checkpoint.path));
  const config = JSON.parse(readFileSync(path.join(input.root, adapterConfig.path), "utf8"));
  if (!config || typeof config !== "object" || Array.isArray(config) || !Object.keys(config).length) {
    throw new Error("Invalid checkpoint adapter configuration.");
  }
  const rows = readFileSync(path.join(input.root, evaluation.path), "utf8").trim().split(/\r?\n/u)
    .map((line) => JSON.parse(line) as { split: string; step: number; loss: number });
  if (!rows.every((row) => row && ["train", "valid"].includes(row.split) &&
      Number.isSafeInteger(row.step) && row.step > 0 && Number.isFinite(row.loss) && row.loss >= 0) ||
      !rows.some((row) => row.split === "valid" && row.step === input.step)) {
    throw new Error("Evaluation read-back requires finite validation loss at the exact checkpoint step.");
  }
  return { checkpoint: { ...checkpoint, step: input.step, adapterConfig }, evaluation };
}

export type FineTuneRecoveryContext = {
  root: string;
  jobId: string;
  manifest: FineTuneRecoveryManifest;
  expectedManifestDigest: string;
  identity: FineTuneRecoveryIdentity;
};

export function verifyFineTuneRecoveryInputs(context: FineTuneRecoveryContext) {
  const manifest = parseFineTuneRecoveryManifest(context.manifest, context.expectedManifestDigest);
  const original = readPinnedFineTuneRun(context.root, context.jobId);
  if (fineTuneRecoveryDigest(original) !== fineTuneRecoveryDigest(manifest.identity)) {
    throw new Error("Recovery manifest no longer matches the pinned launch identity.");
  }
  const artifacts = readFineTuneRecoveryArtifacts({
    root: context.root, checkpointPath: manifest.checkpoint.path,
    step: manifest.checkpoint.step, evaluationPath: manifest.evaluation.path,
    adapterConfigPath: manifest.checkpoint.adapterConfig.path,
  });
  const preflight = preflightFineTuneResume({ ...context, checkpoint: artifacts.checkpoint });
  if (!preflight.inputsMatch) throw new Error(preflight.blockers.join(" "));
  if (fineTuneRecoveryDigest(artifacts.evaluation) !== fineTuneRecoveryDigest(manifest.evaluation)) {
    throw new Error("Recovery evaluation artifact mismatch.");
  }
  return { manifest, artifacts, preflight };
}

export function pinFineTuneRecoveryArtifacts(input: {
  root: string; jobId: string; identity: FineTuneRecoveryIdentity;
  checkpointPath: string; step: number; evaluationPath: string; adapterConfigPath: string;
}): FineTuneRecoveryContext {
  const original = readPinnedFineTuneRun(input.root, input.jobId);
  if (fineTuneRecoveryDigest(original) !== fineTuneRecoveryDigest(input.identity)) {
    throw new Error("Run model/data/config/backend/environment changed since launch.");
  }
  const artifacts = readFineTuneRecoveryArtifacts(input);
  const candidate = buildPinnedFineTuneRecoveryManifest({ jobId: input.jobId, identity: original, ...artifacts });
  const filePath = path.join(input.root, RECOVERY_MANIFEST_FILE);
  if (!existsSync(filePath)) writeFileSync(filePath, `${JSON.stringify(candidate, null, 2)}\n`, { flag: "wx" });
  readFineTuneRecoveryFile(input.root, RECOVERY_MANIFEST_FILE);
  const manifest = parseFineTuneRecoveryManifest(JSON.parse(readFileSync(filePath, "utf8")), candidate.manifestDigest);
  return { root: input.root, jobId: input.jobId, manifest, identity: input.identity, expectedManifestDigest: candidate.manifestDigest };
}
