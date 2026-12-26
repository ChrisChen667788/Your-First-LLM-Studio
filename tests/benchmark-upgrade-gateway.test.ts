import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("an explicit gateway takes precedence over the workspace file and never restarts the bundled gateway", async t => {
  const originalCwd = process.cwd();
  const previousBase = process.env.LOCAL_AGENT_BASE_URL;
  const previousDir = process.env.LOCAL_AGENT_DATA_DIR;
  const root = mkdtempSync(join(tmpdir(), "upgrade-gateway-"));
  const explicit = "http://127.0.0.1:14567/v1";
  const workspaceDefault = "http://127.0.0.1:4000/v1";
  process.env.LOCAL_AGENT_DATA_DIR = root;
  process.env.LOCAL_AGENT_BASE_URL = explicit + "/";
  writeFileSync(join(root, ".env.local"), "LOCAL_AGENT_BASE_URL=" + workspaceDefault + "\n");
  // A regression must not invoke a real launcher, process lookup, or signal.
  const unexpected = () => { throw new Error("Unexpected gateway lifecycle operation"); };
  const spawn = t.mock.method(childProcess, "spawn", unexpected);
  const exec = t.mock.method(childProcess, "execFileSync", unexpected);
  const kill = t.mock.method(process, "kill", unexpected);
  syncBuiltinESMExports();
  t.after(() => {
    process.chdir(originalCwd);
    spawn.mock.restore();
    exec.mock.restore();
    kill.mock.restore();
    syncBuiltinESMExports();
    if (previousBase === undefined) delete process.env.LOCAL_AGENT_BASE_URL;
    else process.env.LOCAL_AGENT_BASE_URL = previousBase;
    if (previousDir === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previousDir;
    rmSync(root, { recursive: true, force: true });
  });
  const { resolveTargetWithMode, clearProviderEnvCache } = await import("@/lib/agent/providers");
  const { ensureLocalGatewayAvailableDetailed, restartLocalGateway } = await import("@/lib/agent/local-gateway");
  t.after(clearProviderEnvCache);
  process.chdir(root);
  clearProviderEnvCache();
  const id = "local-qwen35-0.8b-4bit";
  assert.equal(resolveTargetWithMode(id).sourceRepoId, "mlx-community/Qwen3.5-0.8B-4bit");
  assert.equal(resolveTargetWithMode("local-qwen35-4b-4bit").sourceRepoId, "mlx-community/Qwen3.5-4B-4bit");
  for (const retired of ["local-qwen3-0.6b", "local-qwen3-4b-4bit"]) {
    assert.throws(() => resolveTargetWithMode(retired), /Unknown target/);
  }
  assert.equal(resolveTargetWithMode(id, "standard").resolvedBaseUrl, explicit);
  assert.equal(resolveTargetWithMode(id, "thinking").resolvedBaseUrl, explicit);
  delete process.env.LOCAL_AGENT_BASE_URL;
  assert.equal(resolveTargetWithMode(id).resolvedBaseUrl, workspaceDefault);

  let status = 200;
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(url);
    return Response.json({}, { status });
  });
  assert.equal((await ensureLocalGatewayAvailableDetailed(explicit)).ok, true);
  status = 503;
  const unavailable = await ensureLocalGatewayAvailableDetailed(explicit, { waitMs: 1 });
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.attempts, 0);
  assert.equal(await restartLocalGateway(explicit, { waitMs: 1 }), false);
  assert.deepEqual(requests, Array(2).fill("http://127.0.0.1:14567/health"));
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal(exec.mock.callCount(), 0);
  assert.equal(kill.mock.callCount(), 0);
});
