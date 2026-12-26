import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { readDesktopFirstRunReadiness } from "../features/desktop/first-run-readiness";
import { getLocalAgentDataDir } from "../lib/agent/data-dir";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { outsideWebOutput, resolveLocalDataRoot, storageAvailable, supportsLocalNode } from "../lib/agent/local-data-root.mjs";

function fixture(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "studio 评测 ١ ")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const suffix = join("local-agent-lab", "observability");
  return {
    home, suffix, legacy: join(home, "Library", "Application Support", suffix),
    current: join(home, ".local", "share", suffix),
    options: { home, platform: "linux" as const, env: {} },
  };
}

test("Node version strings use the same lower and upper boundaries as installation", () => {
  for (const version of ["20.19.0", "22.12.0", "22.13.0-rc.1", "23.0.0", "unknown"])
    assert.equal(supportsLocalNode(version), false, version);
  for (const version of ["22.13.0", "22.22.2", process.versions.node])
    assert.equal(supportsLocalNode(version), true, version);
});

test("new installations use platform defaults without creating any data", t => {
  const { home, options, suffix, legacy, current } = fixture(t);
  const xdg = join(home, "我的文件");
  assert.deepEqual(resolveLocalDataRoot(undefined, options), {dir:current, source:"system"});
  assert.equal(resolveLocalDataRoot(undefined, {...options, env:{XDG_DATA_HOME:"relative"}}).dir, current);
  assert.equal(resolveLocalDataRoot(undefined, {...options, env:{XDG_DATA_HOME:xdg}}).dir, join(xdg,suffix));
  assert.equal(resolveLocalDataRoot(undefined, {...options, platform:"darwin"}).dir, legacy);
  assert.equal(resolveLocalDataRoot(undefined, {...options, platform:"win32"}).dir, join(home,"AppData","Local",suffix));
  assert.equal(resolveLocalDataRoot(undefined, {...options, platform:"win32",env:{LOCALAPPDATA:xdg}}).dir, join(xdg,suffix));
  assert.equal(storageAvailable(current), true);
  assert.deepEqual(readdirSync(home), []);
});

test("legacy history wins over an empty directory, two histories require a deliberate selection", t => {
  const { home, options, legacy, current } = fixture(t);
  mkdirSync(legacy, {recursive:true});
  mkdirSync(current, {recursive:true});
  writeFileSync(join(legacy, "benchmark-upgrades-v2.sqlite.bak"), "legacy");
  writeFileSync(join(current, ".DS_Store"), "");
  assert.deepEqual(resolveLocalDataRoot(undefined, options), {dir:legacy, source:"legacy"});
  writeFileSync(join(current, "benchmark-upgrades-v1.json"), "{}");
  assert.throws(() => resolveLocalDataRoot(undefined, options), {code:"ambiguous_history"});
  const env = {LOCAL_AGENT_DATA_DIR:legacy};
  assert.deepEqual(resolveLocalDataRoot(undefined, {...options, env}), {dir:legacy, source:"environment"});
  assert.deepEqual(resolveLocalDataRoot(current, {...options, env}), {dir:current, source:"argument"});
  assert.throws(() => resolveLocalDataRoot("", {...options, env}));
  assert.deepEqual(readdirSync(home).sort(), [".local","Library"]);
});

test("disconnected external paths and inaccessible ancestors never resolve to a fresh default", {skip:process.platform==="win32"}, t => {
  const { home, legacy, current, options } = fixture(t);
  for (const parent of ["/Volumes","/media","/mnt","/run/media/user"]) {
    const unavailable = join(parent, "studio-missing-volume-" + process.pid, "data");
    assert.equal(storageAvailable(unavailable), false);
    assert.throws(() => resolveLocalDataRoot(unavailable, options));
  }
  const parent = join(legacy, "..");
  mkdirSync(parent, {recursive:true});
  symlinkSync(join(home, "unmounted"), legacy);
  assert.throws(() => resolveLocalDataRoot(undefined, options));
  assert.equal(storageAvailable(join(legacy, "child")), false);
  assert.equal(existsSync(current), false);
  rmSync(legacy);
  mkdirSync(current, {recursive:true});
  writeFileSync(join(current, "history"), "test");
  symlinkSync(current, legacy);
  assert.equal(realpathSync(resolveLocalDataRoot(undefined, options).dir), current);
  if (process.getuid?.() === 0) return; // root can still write to a mode-0555 directory
  try {
    chmodSync(current, 0o555);
    assert.equal(storageAvailable(current), false);
    chmodSync(current, 0);
    assert.equal(storageAvailable(join(current,"new")), false);
  } finally { chmodSync(current, 0o700); }
});

test("desktop readiness and application storage resolve a single explicit location without creating it", t => {
  const { home } = fixture(t);
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  t.after(() => {
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
  });
  process.env.LOCAL_AGENT_DATA_DIR = join(home, "私题");
  const ready = readDesktopFirstRunReadiness();
  assert.equal(ready.paths.applicationDataDir, getLocalAgentDataDir());
  assert.equal(ready.storageConflict, false);
  assert.equal(ready.checks.find(item => item.id === "application-storage")?.status, "pass");
  assert.deepEqual(readdirSync(home), []);
  if (process.platform !== "win32") {
    process.env.LOCAL_AGENT_DATA_DIR = "/Volumes/studio-missing-volume-" + process.pid + "/data";
    const missing = readDesktopFirstRunReadiness();
    assert.throws(() => getLocalAgentDataDir());
    assert.equal(missing.storageConflict, false);
    assert.equal(missing.checks.find(item => item.id === "application-storage")?.status, "blocked");
  }
});

test("data directories cannot alias web output, including locations that do not exist yet", { skip: process.platform === "win32" }, t => {
  const {home} = fixture(t);
  const output = join(home, "public");
  mkdirSync(output);
  symlinkSync(output, join(home,"link"));
  assert.equal(outsideWebOutput(join(home,"link","future"),home,{}),false);
  assert.equal(outsideWebOutput(join(home,".next-build","answers"),home,{}),false);
  assert.equal(outsideWebOutput(join(home,"public-private","answers"),home,{}),true);
  assert.deepEqual(readdirSync(output),[]);
});
