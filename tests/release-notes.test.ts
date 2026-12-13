import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

function releaseSandbox(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "studio-notes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = join(root, "scripts/prepare-release.sh");
  mkdirSync(join(root, "scripts"));
  copyFileSync("scripts/prepare-release.sh", script);
  const history = join(root, "Library/Application Support/local-agent-lab/observability");
  mkdirSync(history, { recursive: true });
  writeFileSync(join(history, "benchmark-history.jsonl"), JSON.stringify({
    prompt: "PRIVATE-BENCHMARK-PROMPT", results: [{ modelId: "private-model" }],
  }));
  return {
    root,
    notes: join(root, "docs/releases"),
    run(version: string, locked = version) {
      writeFileSync(join(root, "VERSION"), version);
      writeFileSync(join(root, "package.json"), JSON.stringify({ version }));
      writeFileSync(join(root, "release-state.json"), JSON.stringify({ sourceVersion: version }));
      writeFileSync(join(root, "package-lock.json"), JSON.stringify({ version, packages: { "": { version: locked } } }));
      return spawnSync("bash", [script], { encoding: "utf8", env: { ...process.env, HOME: root }, cwd: root });
    },
  };
}

test("release drafts contain no personal benchmark and preserve an edited draft across dates", t => {
  const { notes, run } = releaseSandbox(t);
  const draft = run("2.1.0-rc.2");
  assert.equal(draft.status, 0, draft.stderr);
  const files = readdirSync(notes);
  assert.equal(files.length, 1);
  const text = readFileSync(join(notes, files[0]), "utf8");
  assert.match(text, /^# v2\.1\.0-rc\.2 /);
  assert.doesNotMatch(text, /PRIVATE-BENCHMARK-PROMPT|private-model/);
  const edited = "v2.1.0-rc.2_2020-01-01.md";
  rmSync(join(notes, files[0]));
  writeFileSync(join(notes, edited), "Reviewed notes");
  assert.equal(run("2.1.0-rc.2").status, 0);
  assert.deepEqual(readdirSync(notes), [edited]);
  assert.equal(readFileSync(join(notes, edited), "utf8"), "Reviewed notes");
});

test("release drafts reject malformed or inconsistent versions", t => {
  const { run } = releaseSandbox(t);
  assert.match(run("1.02.3").stderr, /Expected X.Y.Z/);
  assert.match(run("2.1.0", "2.0.0").stderr, /package-lock.json/);
  assert.equal(run("2.1.0").status, 0);
});
