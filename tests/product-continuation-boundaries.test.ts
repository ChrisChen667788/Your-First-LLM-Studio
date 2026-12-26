import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const root = mkdtempSync(path.join(os.tmpdir(), "product-continuation-"));
process.env.LOCAL_AGENT_DATA_DIR = root;
after(() => rmSync(root, { recursive: true, force: true }));

test("workspace skill grants bind manifest digest, scope, expiry and revocation", async () => {
  const { grantWorkspaceSkillPermission, authorizeWorkspaceSkillPermission, authorizeExtensionPermission,
    revokeExtensionGrant } = await import("@/features/extensions/permission-grants");
  const manifest = { schemaVersion: "first-llm-extension.v1" as const, id: "first-llm-studio.test-skill",
    name: "Test skill", version: "1.0.0", publisher: "first-llm-studio", kind: "skill" as const,
    entrypoint: "skills/test", permissions: ["workspace:read" as const], compatibleStudio: ">=1.0.0",
    digest: "a".repeat(64) };
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const grant = grantWorkspaceSkillPermission({ manifest, permission: "workspace:read", workspaceId: "workspace-a", expiresAt });
  const allowed = { extensionId: manifest.id, permission: "workspace:read" as const, workspaceId: "workspace-a", packageDigest: manifest.digest };
  assert.equal(authorizeWorkspaceSkillPermission(allowed), true);
  assert.equal(authorizeWorkspaceSkillPermission({ ...allowed, workspaceId: "workspace-b" }), false);
  assert.equal(authorizeWorkspaceSkillPermission({ ...allowed, packageDigest: "b".repeat(64) }), false);
  assert.equal(authorizeWorkspaceSkillPermission({ ...allowed, now: new Date(Date.now() + 120_000) }), false);
  assert.equal(authorizeExtensionPermission({ extensionId: manifest.id, permission: "workspace:read", resourceScope: "workspace:workspace-a" }), false);
  assert.throws(() => grantWorkspaceSkillPermission({ manifest, permission: "workspace:write", workspaceId: "workspace-a", expiresAt }), /manifest/u);
  assert.throws(() => grantWorkspaceSkillPermission({ manifest, permission: "workspace:read", workspaceId: "../other", expiresAt }), /scope/u);
  assert.throws(() => grantWorkspaceSkillPermission({ manifest, permission: "workspace:read", workspaceId: "workspace-a", expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString() }), /24 hours/u);
  revokeExtensionGrant(grant.id);
  assert.equal(authorizeWorkspaceSkillPermission(allowed), false);
});

test("skill and runtime control routes require operator authority", async () => {
  const previous = process.env.FIRST_LLM_OPERATOR_TOKEN;
  process.env.FIRST_LLM_OPERATOR_TOKEN = "test-control-token";
  try {
    const { POST: skillPost } = await import("@/app/api/extensions/permission-grants/route");
    const { POST: runtimePost } = await import("@/app/api/runtime/openai-conformance/route");
    const request = (url: string, authorized: boolean) => new Request(url, { method: "POST",
      headers: { "content-type": "application/json", ...(authorized ? { authorization: "Bearer test-control-token" } : {}) },
      body: JSON.stringify({ action: "authorize-skill", extensionId: "fixture", permission: "workspace:read",
        workspaceId: "workspace-a", packageDigest: "a".repeat(64) }),
    });
    assert.equal((await skillPost(request("http://127.0.0.1/api/extensions/permission-grants", false))).status, 401);
    assert.equal((await runtimePost(request("http://127.0.0.1/api/runtime/openai-conformance", false))).status, 401);
    assert.equal((await skillPost(request("http://127.0.0.1/api/extensions/permission-grants", true))).status, 200);
  } finally {
    if (previous === undefined) delete process.env.FIRST_LLM_OPERATOR_TOKEN;
    else process.env.FIRST_LLM_OPERATOR_TOKEN = previous;
  }
});

test("runtime capability probes are opt-in and do not silently add reasoning parameters", async (t) => {
  const { runOpenAiCompatibleConformance } = await import("@/features/runtime/openai-compatible-conformance");
  const requests: Array<Record<string, unknown>> = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/models")) return new Response(JSON.stringify({ data: [{ id: "test-model" }] }));
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    requests.push(body);
    return new Response(JSON.stringify({ choices: [{ message: { content: body.response_format ? '{"ok":true}' : "CONFORMANCE_OK" } }],
      usage: { prompt_tokens: 3, completion_tokens: 2 } }));
  });
  const baseline = await runOpenAiCompatibleConformance({ serverId: "fixture", baseUrl: "http://127.0.0.1:11111", model: "test-model" });
  assert.equal(baseline.ok, true);
  assert.equal(requests.length, 1);
  assert.equal("reasoning_effort" in requests[0], false);
  const structured = await runOpenAiCompatibleConformance({ serverId: "fixture", baseUrl: "http://127.0.0.1:11111", model: "test-model", probeProfile: "structured-json" });
  assert.equal(structured.checks.structuredJson, true);
  assert.deepEqual(requests.at(-1)?.response_format, { type: "json_object" });
  const thinking = await runOpenAiCompatibleConformance({ serverId: "fixture", baseUrl: "http://127.0.0.1:11111", model: "test-model", probeProfile: "thinking" });
  assert.equal(thinking.checks.thinkingRequestAccepted, true);
  assert.equal(requests.at(-1)?.reasoning_effort, "medium");
});

test("failed optional runtime probes cannot inherit a passing baseline", async (t) => {
  const { runOpenAiCompatibleConformance } = await import("@/features/runtime/openai-compatible-conformance");
  let chats = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/models")) return new Response(JSON.stringify({ data: [{ id: "test-model" }] }));
    chats += 1;
    if (chats === 2) throw new Error("probe unavailable");
    return new Response(JSON.stringify({ choices: [{ message: { content: "CONFORMANCE_OK" } }],
      usage: { prompt_tokens: 2, completion_tokens: 1 } }));
  });
  const report = await runOpenAiCompatibleConformance({ baseUrl: "http://127.0.0.1:11111",
    model: "test-model", probeProfile: "structured-json" });
  assert.equal(report.checks.chatEndpoint, true);
  assert.equal(report.checks.structuredJson, false);
  assert.equal(report.ok, false);
  assert.equal(report.error, "Capability probe request failed or timed out.");
});

test("fine-tune worker rejects missing launch provenance before starting a trainer", () => {
  const jobRoot = mkdtempSync(path.join(root, "worker-job-"));
  const bundle = path.join(jobRoot, "job-bundle.json");
  const stateFile = path.join(jobRoot, "state.json");
  const logFile = path.join(jobRoot, "worker.log");
  writeFileSync(bundle, JSON.stringify({ plan: { stateFile, logFile, metricsFile: path.join(jobRoot, "metrics.jsonl") } }));
  const worker = path.join(process.cwd(), "scripts", "finetune_worker.py");
  const result = spawnSync("python3", [worker, "--job-bundle", bundle], { encoding: "utf8", timeout: 10_000 });
  assert.equal(result.status, 2, result.stderr);
  assert.equal(JSON.parse(readFileSync(stateFile, "utf8")).status, "failed");
  assert.match(readFileSync(logFile, "utf8"), /refused an unpinned/u);
});

test("fine-tune worker failure cannot write through an untrusted state path", () => {
  const jobRoot = mkdtempSync(path.join(root, "unsafe-worker-job-"));
  const outside = path.join(root, "outside-state.json");
  const bundle = path.join(jobRoot, "job-bundle.json");
  writeFileSync(outside, "original");
  writeFileSync(bundle, JSON.stringify({ plan: { stateFile: outside,
    logFile: path.join(jobRoot, "worker.log"), metricsFile: path.join(jobRoot, "metrics.jsonl") } }));
  const worker = path.join(process.cwd(), "scripts", "finetune_worker.py");
  const result = spawnSync("python3", [worker, "--job-bundle", bundle], { encoding: "utf8", timeout: 10_000 });
  assert.equal(result.status, 2, result.stderr);
  assert.equal(readFileSync(outside, "utf8"), "original");
  assert.equal(JSON.parse(readFileSync(path.join(jobRoot, "state.json"), "utf8")).status, "failed");
});

test("fine-tune worker verifies pinned recipe, model and dataset bytes before trainer launch", async () => {
  const { fineTuneRecoveryDigest } = await import("@/features/finetune/backend-recovery");
  const { hashFineTuneFile } = await import("@/lib/finetune/recovery-service");
  const jobRoot = mkdtempSync(path.join(root, "pinned-job-"));
  const modelDir = path.join(jobRoot, "model");
  const datasetDir = path.join(jobRoot, "dataset");
  mkdirSync(modelDir);
  mkdirSync(datasetDir);
  const modelFile = path.join(modelDir, "config.json");
  const datasetFile = path.join(datasetDir, "train.jsonl");
  const configFile = path.join(jobRoot, "train.yaml");
  writeFileSync(modelFile, "{\"model\":1}\n");
  writeFileSync(datasetFile, "{\"text\":\"first\"}\n");
  writeFileSync(configFile, "train: true\n");
  const directoryDigest = (file: string) => fineTuneRecoveryDigest([{
    path: path.basename(file), ...hashFineTuneFile(file),
  }]);
  const plan = { modelRef: modelDir, datasetDir, configFile };
  const dataset = { id: "dataset-a", format: "jsonl" };
  const bundle = { plan, dataset, recipe: { id: "recipe-a" } };
  const bundlePath = path.join(jobRoot, "job-bundle.json");
  writeFileSync(bundlePath, JSON.stringify(bundle));
  const worker = path.join(process.cwd(), "scripts", "finetune_worker.py");
  const python = spawnSync("python3", ["-c", "import sys;print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
  const identity = { backendId: "mlx-lm", backendVersion: "test-version",
    environment: { workerSha256: hashFineTuneFile(worker).sha256,
      pythonSha256: hashFineTuneFile(realpathSync(python)).sha256 },
    configSha256: hashFineTuneFile(configFile).sha256,
    recipeSha256: fineTuneRecoveryDigest({ recipe: bundle.recipe, plan }),
    model: { ref: modelDir, sha256: directoryDigest(modelFile) },
    dataset: { id: dataset.id, sha256: fineTuneRecoveryDigest({ sourcePath: null, format: dataset.format,
      prepared: directoryDigest(datasetFile), source: null }) },
  };
  const payload = { schemaVersion: "finetune.run-provenance.v1", jobId: path.basename(jobRoot), identity, blockers: [] };
  writeFileSync(path.join(jobRoot, "execution-provenance.json"), JSON.stringify({ ...payload, provenanceDigest: fineTuneRecoveryDigest(payload) }));
  const script = [
    "import importlib.util,json,sys",
    "from pathlib import Path",
    "spec=importlib.util.spec_from_file_location('fine_tune_worker',sys.argv[1])",
    "module=importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(module)",
    "module.importlib.metadata.version=lambda _: 'test-version'",
    "bundle_path=Path(sys.argv[2])",
    "module.assert_pinned_launch(bundle_path,json.loads(bundle_path.read_text()))",
  ].join("\n");
  const verify = () => spawnSync("python3", ["-c", script, worker, bundlePath], { encoding: "utf8", timeout: 10_000 });
  const valid = verify();
  assert.equal(valid.status, 0, valid.stderr);
  writeFileSync(datasetFile, "{\"text\":\"changed\"}\n");
  assert.notEqual(verify().status, 0);
});
