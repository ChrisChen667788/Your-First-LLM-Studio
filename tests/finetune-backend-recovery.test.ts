import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import {
  buildPinnedFineTuneRecoveryManifest, fineTuneRecoveryDigest, parseFineTuneRecoveryManifest,
  preflightFineTuneResume, type FineTuneRecoveryIdentity,
} from "@/features/finetune/backend-recovery";
import { buildTrainingExecutionPlan, readTrainingExecutionPlanCatalog } from "@/features/finetune/training-execution-plan";
import {
  captureFineTuneRecoveryIdentity, hashFineTuneFile, pinFineTuneRecoveryArtifacts,
  pinFineTuneRunProvenance, readFineTuneRecoveryArtifacts, readFineTuneRecoveryFile,
  readFineTuneRecoveryBundle, RUN_PROVENANCE_FILE, validateFineTuneCheckpoint, verifyFineTuneRecoveryInputs,
} from "@/lib/finetune/recovery-service";
import type { FineTuneJobBundle } from "@/lib/finetune/store-internal";

const root = mkdtempSync(path.join(os.tmpdir(), "finetune-backend-recovery-"));
process.env.LOCAL_AGENT_DATA_DIR = path.join(root, "data");
after(() => rmSync(root, { recursive: true, force: true }));

function weights() {
  const header = Buffer.from(JSON.stringify({ "lora.weight": { dtype: "F32", shape: [1], data_offsets: [0, 4] } }));
  const prefix = Buffer.alloc(8);
  prefix.writeBigUInt64LE(BigInt(header.length));
  return Buffer.concat([prefix, header, Buffer.alloc(4)]);
}

function fixture() {
  const jobRoot = mkdtempSync(path.join(root, "job-"));
  const output = path.join(jobRoot, "artifacts");
  const checkpoint = path.join(output, "checkpoint-0000002");
  mkdirSync(checkpoint, { recursive: true });
  const checkpointPath = path.join(checkpoint, "adapters.safetensors");
  const adapterConfigPath = path.join(checkpoint, "adapter_config.json");
  const evaluationPath = path.join(jobRoot, "metrics.jsonl");
  const configFile = path.join(jobRoot, "mlx-lora-config.yaml");
  writeFileSync(checkpointPath, weights());
  writeFileSync(adapterConfigPath, JSON.stringify({ lora_rank: 1 }));
  writeFileSync(path.join(output, "adapter_config.json"), JSON.stringify({ lora_rank: 1 }));
  writeFileSync(evaluationPath, `${JSON.stringify({ split: "valid", step: 2, loss: 0.4 })}\n`);
  writeFileSync(configFile, "model: local-model\niters: 4\n");
  const identity: FineTuneRecoveryIdentity = {
    backendId: "mlx-lm", backendVersion: "0.25.2",
    environment: { platform: "darwin", architecture: "arm64", pythonVersion: "3.11.9",
      pythonSha256: "1".repeat(64), workerSha256: "2".repeat(64), packages: { "mlx-lm": "0.25.2", mlx: "0.25.1" } },
    model: { ref: "/local/model", sha256: "3".repeat(64) },
    dataset: { id: "dataset-1", sha256: "4".repeat(64) },
    configSha256: hashFineTuneFile(configFile).sha256,
    recipeSha256: "5".repeat(64),
  };
  const jobId = path.basename(jobRoot);
  const payload = { schemaVersion: "finetune.run-provenance.v1", jobId, identity, blockers: [] };
  writeFileSync(path.join(jobRoot, RUN_PROVENANCE_FILE), JSON.stringify({ ...payload, provenanceDigest: fineTuneRecoveryDigest(payload) }));
  const input = { root: jobRoot, jobId, identity, checkpointPath, step: 2, evaluationPath, adapterConfigPath };
  const context = pinFineTuneRecoveryArtifacts(input);
  return { ...input, context, output, configFile };
}

test("v6.3.2 manifest is deterministic, pinned, schema-checked, and mutation-evident", () => {
  const f = fixture();
  assert.equal(parseFineTuneRecoveryManifest(JSON.parse(JSON.stringify(f.context.manifest)), f.context.expectedManifestDigest).jobId, f.jobId);
  assert.equal(fineTuneRecoveryDigest({ a: 1, b: 2 }), fineTuneRecoveryDigest({ b: 2, a: 1 }));
  assert.throws(() => parseFineTuneRecoveryManifest({ ...f.context.manifest, jobId: "other" }, f.context.expectedManifestDigest), /digest mismatch/u);
  const { schemaVersion, manifestDigest, ...payload } = f.context.manifest;
  assert.ok(schemaVersion && manifestDigest);
  assert.throws(() => buildPinnedFineTuneRecoveryManifest({ ...payload, identity: { ...f.identity, configSha256: "unpinned" } }));
  assert.throws(() => buildPinnedFineTuneRecoveryManifest({ ...payload, checkpoint: { ...payload.checkpoint, path: "../other" } }));
  assert.throws(() => parseFineTuneRecoveryManifest(f.context.manifest, "0".repeat(64)), /digest mismatch/u);
});

test("v6.3.3 rejects every changed identity field and the wrong job/checkpoint", () => {
  const f = fixture();
  const input = { ...f.context, checkpoint: f.context.manifest.checkpoint };
  assert.equal(preflightFineTuneResume(input).inputsMatch, true);
  assert.equal(preflightFineTuneResume(input).executable, false);
  const changes: Partial<FineTuneRecoveryIdentity>[] = [
    { backendId: "modelscope-swift" }, { backendVersion: "0.25.3" },
    { environment: { ...f.identity.environment, architecture: "x64" } },
    { environment: { ...f.identity.environment, workerSha256: "9".repeat(64) } },
    { environment: { ...f.identity.environment, packages: { "mlx-lm": "0.25.3" } } },
    { model: { ...f.identity.model, ref: "/another/model" } },
    { model: { ...f.identity.model, sha256: "9".repeat(64) } },
    { dataset: { ...f.identity.dataset, sha256: "9".repeat(64) } },
    { configSha256: "9".repeat(64) }, { recipeSha256: "9".repeat(64) },
  ];
  for (const change of changes) {
    assert.equal(preflightFineTuneResume({ ...input, identity: { ...f.identity, ...change } }).inputsMatch, false, JSON.stringify(change));
  }
  assert.equal(preflightFineTuneResume({ ...input, jobId: "another-job" }).inputsMatch, false);
  assert.equal(preflightFineTuneResume({ ...input, checkpoint: { ...input.checkpoint, step: 3 } }).inputsMatch, false);
  assert.equal(preflightFineTuneResume({ ...input, checkpoint: { ...input.checkpoint, sha256: "9".repeat(64) } }).inputsMatch, false);
});

test("plan and federation keep normal MLX available and preview/resume execution closed", async () => {
  const { sample } = readTrainingExecutionPlanCatalog();
  assert.equal(sample.executable, true);
  assert.equal(sample.worker.training, true);
  const input = { ...sample.config, backendId: "mlx-lm" as const, modelId: sample.config.model,
    datasetPath: sample.config.dataset };
  for (const backendId of ["llama-factory", "modelscope-swift", "transformers-peft"] as const) {
    assert.equal(buildTrainingExecutionPlan({ ...input, backendId }).executable, false);
  }
  const f = fixture();
  const identity = { ...f.identity, model: { ...f.identity.model, ref: input.modelId }, configSha256: sample.configDigest };
  const manifest = buildPinnedFineTuneRecoveryManifest({ jobId: f.jobId, identity,
    checkpoint: f.context.manifest.checkpoint, evaluation: f.context.manifest.evaluation });
  const recovery = { manifest, expectedManifestDigest: manifest.manifestDigest, jobId: f.jobId, identity, checkpoint: manifest.checkpoint };
  assert.equal(buildTrainingExecutionPlan({ ...input, recovery }).recovery?.inputsMatch, true);
  for (const changed of [{ learningRate: 0.001 }, { datasetPath: "other.jsonl" }, { modelId: "other" }]) {
    const plan = buildTrainingExecutionPlan({ ...input, ...changed, recovery });
    assert.equal(plan.recovery?.inputsMatch, false);
    assert.equal(plan.executable, false);
  }
  const { readFineTuneBackendFederation } = await import("@/features/finetune/backend-federation");
  const federation = readFineTuneBackendFederation();
  assert.equal(federation.productionStatus, "hold");
  assert.ok(federation.backends.every((backend) => !backend.worker.resume && !backend.recovery.externalWorkerParity));
});

test("v6.3.4 reads checkpoint/config/eval bytes and rejects changes after pinning", () => {
  for (const artifact of ["checkpointPath", "adapterConfigPath", "evaluationPath"] as const) {
    const f = fixture();
    assert.equal(verifyFineTuneRecoveryInputs(f.context).preflight.inputsMatch, true);
    writeFileSync(f[artifact], artifact === "evaluationPath"
      ? `${JSON.stringify({ split: "valid", step: 2, loss: 0.8 })}\n`
      : artifact === "adapterConfigPath" ? JSON.stringify({ lora_rank: 2 }) : "corrupt");
    assert.throws(() => verifyFineTuneRecoveryInputs(f.context));
    assert.throws(() => pinFineTuneRecoveryArtifacts(f));
  }
});

test("checkpoint layout and exact-step evaluation are required, not nearest-step heuristics", () => {
  const f = fixture();
  for (const rows of ["{invalid", "[]", '{"split":"valid","step":1,"loss":0.1}', '{"split":"valid","step":2,"loss":null}']) {
    writeFileSync(f.evaluationPath, rows);
    assert.throws(() => readFineTuneRecoveryArtifacts(f));
  }
  writeFileSync(f.checkpointPath, weights().subarray(0, -1));
  assert.throws(() => validateFineTuneCheckpoint(f.checkpointPath), /payload/u);
});

test("missing, empty, traversal and symlink-escaped files cannot verify recovery", () => {
  const f = fixture();
  const outside = path.join(root, "outside.safetensors");
  writeFileSync(outside, weights());
  const link = path.join(f.root, "escaped.safetensors");
  symlinkSync(outside, link);
  assert.throws(() => readFineTuneRecoveryFile(f.root, link), /inside/u);
  assert.throws(() => readFineTuneRecoveryFile(f.root, "../outside.safetensors"), /inside/u);
  rmSync(f.evaluationPath);
  assert.throws(() => verifyFineTuneRecoveryInputs(f.context));
  writeFileSync(f.evaluationPath, "");
  assert.throws(() => verifyFineTuneRecoveryInputs(f.context), /Empty/u);
});

test("real adapter package boundary completes only byte-verified local recovery", async () => {
  const { buildFineTuneAdapterPackage, verifyFineTuneRecoveryExport } = await import("@/lib/finetune/export-package-service");
  const f = fixture();
  const receipt = buildFineTuneAdapterPackage({
    adapterName: "recovery-test", outputDir: f.output, requestedCheckpointPath: f.checkpointPath,
    trainingConfigPath: f.configFile, destinationDir: path.join(f.root, "exports"), recovery: f.context,
  });
  assert.equal(receipt.recovery?.status, "completed");
  assert.equal(receipt.recovery?.scope, "local-artifact-recovery");
  assert.equal(receipt.recovery?.resumeExecuted, false);
  assert.equal(receipt.recovery?.productionStatus, "hold");
  assert.equal(verifyFineTuneRecoveryExport({ context: f.context, receipt }).status, "completed");
  writeFileSync(receipt.archivePath, "corrupt archive");
  assert.throws(() => verifyFineTuneRecoveryExport({ context: f.context, receipt }), /checksum mismatch/u);
});

test("export rejects a different selected checkpoint and cleans the incomplete package", async () => {
  const { buildFineTuneAdapterPackage } = await import("@/lib/finetune/export-package-service");
  const f = fixture();
  writeFileSync(path.join(f.output, "adapters.safetensors"), weights());
  const destinationDir = path.join(f.root, "exports");
  assert.throws(() => buildFineTuneAdapterPackage({ adapterName: "wrong-checkpoint", outputDir: f.output,
    trainingConfigPath: f.configFile, destinationDir, recovery: f.context }), /pinned checkpoint/u);
  assert.equal(existsSync(path.join(destinationDir, "wrong-checkpoint-adapter-package")), false);
});

test("metadata environment probe pins real file bytes without loading MLX or running training", () => {
  const f = fixture();
  const python = path.join(f.root, "metadata-only-python");
  writeFileSync(python, '#!/bin/sh\nprintf \'%s\\n\' \'{"pythonVersion":"3.11.9","packages":{"mlx-lm":"0.25.2","mlx":"0.25.1"}}\'\n');
  chmodSync(python, 0o755);
  const worker = path.join(f.root, "worker.py");
  writeFileSync(worker, "# fixture, never executed\n");
  const model = path.join(f.root, "model");
  const data = path.join(f.root, "dataset");
  mkdirSync(model);
  mkdirSync(data);
  writeFileSync(path.join(model, "model.safetensors"), weights());
  writeFileSync(path.join(data, "train.jsonl"), '{"text":"training fixture"}\n');
  const bundle = { recipe: { id: "recipe" }, dataset: { id: "data" },
    plan: { trainingBackend: "mlx-lm-lora", modelRef: model, datasetDir: data, configFile: f.configFile } } as FineTuneJobBundle;
  const captured = captureFineTuneRecoveryIdentity({ bundle, python, worker });
  assert.equal(captured.backendVersion, "0.25.2");
  assert.equal(captured.environment.workerSha256, hashFineTuneFile(worker).sha256);
  writeFileSync(path.join(data, "train.jsonl"), '{"text":"changed fixture"}\n');
  assert.notEqual(captureFineTuneRecoveryIdentity({ bundle, python, worker }).dataset.sha256, captured.dataset.sha256);
  const runRoot = path.join(f.root, "launch");
  mkdirSync(runRoot);
  const record = pinFineTuneRunProvenance({ jobId: "launch", bundlePath: runRoot, bundle, python, worker });
  assert.equal(record.identity?.backendId, "mlx-lm");
  assert.throws(() => pinFineTuneRunProvenance({ jobId: "launch", bundlePath: runRoot, bundle, python, worker }), /EEXIST/u);
  assert.throws(() => captureFineTuneRecoveryIdentity({ bundle: { ...bundle, plan: { ...bundle.plan, modelRef: "org/mutable-model" } }, python, worker }), /mutable remote/u);
});

test("existing start boundary refuses recovery before rewriting config or spawning", async () => {
  const { getJobPaths, updateStoredJobs } = await import("@/lib/finetune/repository");
  const { startFineTuneJob } = await import("@/lib/finetune/job-service");
  const paths = getJobPaths("resume-fixture");
  mkdirSync(paths.bundlePath, { recursive: true });
  writeFileSync(path.join(paths.bundlePath, RUN_PROVENANCE_FILE), "pinned marker");
  writeFileSync(paths.configFile, "original config");
  updateStoredJobs(() => [{ id: "resume-fixture", recipeId: "recipe", datasetId: "data", status: "failed",
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), adapterName: "fixture", ...paths }]);
  assert.throws(() => startFineTuneJob({ jobId: "resume-fixture" }), /pinned resume preflight/u);
  assert.equal(readFileSync(paths.configFile, "utf8"), "original config");
});

test("legacy recovery fails actionably and leaves existing artifacts intact", async () => {
  const { getJobPaths, updateStoredJobs } = await import("@/lib/finetune/repository");
  const { preflightFineTuneJobResume, startFineTuneJob } = await import("@/lib/finetune/job-service");
  const paths = getJobPaths("legacy-fixture");
  mkdirSync(paths.outputDir, { recursive: true });
  writeFileSync(paths.configFile, "legacy config");
  const checkpoint = path.join(paths.outputDir, "adapters.safetensors");
  writeFileSync(checkpoint, weights());
  updateStoredJobs((jobs) => [...jobs, { id: "legacy-fixture", recipeId: "recipe", datasetId: "data", status: "failed",
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), adapterName: "fixture", ...paths }]);
  assert.throws(() => preflightFineTuneJobResume({ jobId: "legacy-fixture", manifestDigest: "1".repeat(64) }), /no pinned recovery manifest.*Keep its artifacts.*Rerun/u);
  assert.throws(() => startFineTuneJob({ jobId: "legacy-fixture" }), /fresh job/u);
  assert.equal(readFileSync(paths.configFile, "utf8"), "legacy config");
  assert.deepEqual(readFileSync(checkpoint), weights());
  const { POST } = await import("@/features/finetune/application");
  const request = (body: unknown) => new Request("http://localhost/api/finetune", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const legacy = await POST(request({ action: "resume-preflight", id: "legacy-fixture", manifestDigest: "1".repeat(64) }));
  assert.equal(legacy.ok, false);
  assert.match((await legacy.json()).error, /no pinned recovery manifest/u);
  assert.equal((await POST(request({ action: "resume-preflight", id: "legacy-fixture", manifestDigest: "invalid" }))).status, 400);
  assert.equal((await POST(request({ action: "start-job", id: "legacy-fixture", resumeManifestDigest: "1".repeat(64) }))).status, 409);
  assert.equal(readFileSync(paths.configFile, "utf8"), "legacy config");
});

test("export cannot copy caller-selected private files or symlink escapes into a report", async () => {
  const { buildFineTuneAdapterPackage } = await import("@/lib/finetune/export-package-service");
  const f = fixture();
  const privateFile = path.join(root, "private-material.txt");
  writeFileSync(privateFile, "private material must not be packaged");
  const input = { adapterName: "private-test", outputDir: f.output,
    requestedCheckpointPath: f.checkpointPath, destinationDir: path.join(f.root, "exports") };
  assert.throws(() => buildFineTuneAdapterPackage({ ...input, trainingConfigPath: privateFile }), /inside/u);
  assert.throws(() => buildFineTuneAdapterPackage({ ...input, extraFiles: [{ source: privateFile, relativePath: "report.md", role: "evidence" }] }), /inside/u);
  rmSync(path.join(f.output, "adapter_config.json"));
  symlinkSync(privateFile, path.join(f.output, "adapter_config.json"));
  assert.throws(() => buildFineTuneAdapterPackage(input), /inside/u);
  assert.equal(readFileSync(privateFile, "utf8"), "private material must not be packaged");
});

test("recovery bundle rejects noncanonical data/config paths before reading file contents", () => {
  const f = fixture();
  const plan = { outputDir: f.output, adapterPath: f.output, datasetDir: path.join(f.root, "dataset"),
    configFile: f.configFile, metricsFile: f.evaluationPath, stateFile: path.join(f.root, "state.json"),
    logFile: path.join(f.root, "worker.log") };
  writeFileSync(path.join(f.root, "job-bundle.json"), JSON.stringify({ kind: "first-llm-studio-finetune-job", plan }));
  assert.equal(readFineTuneRecoveryBundle(f.root).plan.configFile, f.configFile);
  const outside = path.join(root, "private-dataset");
  mkdirSync(outside);
  symlinkSync(outside, plan.datasetDir);
  assert.throws(() => readFineTuneRecoveryBundle(f.root), /inside/u);
  rmSync(plan.datasetDir);
  writeFileSync(path.join(f.root, "job-bundle.json"), JSON.stringify({ kind: "first-llm-studio-finetune-job",
    plan: { ...plan, configFile: path.join(root, "private-material.txt") } }));
  assert.throws(() => readFineTuneRecoveryBundle(f.root), /canonical job boundary/u);
});

test("a persisted success flag cannot replace missing export files or a read-back manifest", async () => {
  const { buildFineTuneAdapterPackage, verifyFineTuneRecoveryExport } = await import("@/lib/finetune/export-package-service");
  const f = fixture();
  const receipt = buildFineTuneAdapterPackage({ adapterName: "stale-receipt", outputDir: f.output,
    requestedCheckpointPath: f.checkpointPath, trainingConfigPath: f.configFile,
    destinationDir: path.join(f.root, "exports"), recovery: f.context });
  const exported = path.join(receipt.packageDir, "adapter/adapters.safetensors");
  rmSync(exported);
  assert.throws(() => verifyFineTuneRecoveryExport({ context: f.context, receipt }));
  writeFileSync(exported, weights());
  writeFileSync(receipt.manifestPath, JSON.stringify({ schemaVersion: "wrong-schema", files: receipt.files }));
  assert.throws(() => verifyFineTuneRecoveryExport({ context: f.context, receipt }), /manifest mismatch/u);
});

test("mutable job config writes atomically replace contents and retain destinations on failure", async () => {
  const { writeFineTuneJobTextAtomically } = await import("@/lib/finetune/job-service");
  const directory = mkdtempSync(path.join(root, "atomic-config-"));
  const config = path.join(directory, "mlx-lora-config.yaml");
  writeFineTuneJobTextAtomically(config, "iters: 2\n");
  writeFineTuneJobTextAtomically(config, "iters: 4\n");
  assert.equal(readFileSync(config, "utf8"), "iters: 4\n");
  const invalidTarget = path.join(directory, "occupied");
  mkdirSync(invalidTarget);
  writeFileSync(path.join(invalidTarget, "retained"), "original");
  assert.throws(() => writeFineTuneJobTextAtomically(invalidTarget, "replacement"));
  assert.equal(readFileSync(path.join(invalidTarget, "retained"), "utf8"), "original");
  assert.deepEqual(readdirSync(directory).sort(), ["mlx-lora-config.yaml", "occupied"]);
});

test("immutable export packages cannot overwrite a previous verified package", async () => {
  const { buildFineTuneAdapterPackage } = await import("@/lib/finetune/export-package-service");
  const f = fixture();
  const input = { adapterName: "immutable", outputDir: f.output,
    requestedCheckpointPath: f.checkpointPath, destinationDir: path.join(f.root, "exports") };
  const receipt = buildFineTuneAdapterPackage(input);
  const original = readFileSync(receipt.receiptPath);
  assert.throws(() => buildFineTuneAdapterPackage(input), /already contains package/u);
  assert.deepEqual(readFileSync(receipt.receiptPath), original);
});
