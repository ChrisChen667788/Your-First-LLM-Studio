import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const tool = "scripts/render-modelscope-docs.mjs";
const hub = "https://www.modelscope.cn/models/haozi667788/First-LLM-Studio";
const github = "https://github.com/ChrisChen667788/Your-First-LLM-Studio";
const raw = "https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio";
const files = ["README.md", "modelscope/README.md", "README.zh-CN.md", "docs/local-evaluation-2026-12-26.md"];

function scenario(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), "studio-card-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, "repo");
  const out = join(base, "isolated output");
  function put(file: string, text = "") {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), text);
  }
  for (const file of files) put(file, "Original " + file);
  put(tool, readFileSync(tool, "utf8"));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [join(repo, tool), "--out", out, ...args], { cwd: base, encoding: "utf8" });
  const result = (file: string) => readFileSync(join(out, file), "utf8");
  return { repo, out, put, run, result };
}

test("the ModelScope overlay uses the standalone card and resolves media and docs from their source locations", t => {
  const { put, run, repo, result } = scenario(t);
  const card = [
    "---", "license: MIT", "---",
    "[English](#english) [report](../docs/run(1).md#results) [source](../docs/code/)",
    '[![score](../docs/item(2).png "chart")](../docs/run(1).md)',
    '<a href="' + raw + '/main/demo.mp4">',
    '    <img src="../docs/item%282%29.png" alt="example">',
    "</a>",
    "[download](../examples/small.json)",
    "[guide](<../docs/long name.md> 'title')",
    "[proof]: ../docs/run(1).md?flag=1#ok",
  ].join("\n");
  put(files[1], card);
  for (const file of ["docs/code/README.md", "docs/item(2).png", "examples/small.json", "demo.mp4", "docs/long name.md"]) put(file);
  put("docs/run(1).md", "[source](../scripts) [info](./long%20name.md#note)");
  put(files[2], "[中文](./docs/run(1).md)");
  const { status, stdout, stderr } = run("--include", "docs/run(1).md");
  assert.equal(status, 0, stderr);
  assert.deepEqual(stdout.trim().split("\n"), [...files, "docs/run(1).md"]);
  const view = hub + "/file/view/master";
  const asset = hub + "/resolve/master";
  const doc = view + "/docs/run%281%29.md";
  assert.equal(result(files[0]), [
    "---", "license: MIT", "---",
    `[English](#english) [report](${doc}#results) [source](${view}/docs/code/README.md)`,
    `[![score](${asset}/docs/item%282%29.png "chart")](${doc})`,
    `<a href="${asset}/demo.mp4">`,
    `    <img src="${asset}/docs/item%282%29.png" alt="example">`,
    "</a>",
    `[download](${asset}/examples/small.json)`,
    `[guide](<${view}/docs/long%20name.md> 'title')`,
    `[proof]: ${doc}?flag=1#ok`,
  ].join("\n"));
  assert.equal(result(files[1]), result(files[0]));
  assert.equal(result(files[2]), `[中文](${doc})`);
  assert.equal(result("docs/run(1).md"), `[source](${hub}/files?revision=master&path=scripts) [info](${view}/docs/long%20name.md#note)`);
  assert.equal(readFileSync(join(repo, files[0]), "utf8"), "Original README.md");
  assert.equal(readFileSync(join(repo, files[1]), "utf8"), card);
});

test("preserve code examples, external links, old versions and GitHub public discussions", t => {
  const { put, run, result } = scenario(t);
  const preserved = [
    "`[local](./missing.md)`",
    "<code>[local](./missing.md)</code>",
    "    [example](missing.md)",
    "````md", "```", "[skip](./missing.md)", "````",
    "~~~sh", '<a href="./not-a-file">example</a>', "~~~",
    "[other](https://github.com/other/document/blob/main/README.md)",
    "[local](http://127.0.0.1:3011/benchmarks/upgrade?example=1)",
    ...["issues/19", "discussions/2", "releases/tag/v0.4.0", "blob/v0.4.0/README.md"]
      .map(link => `[open](${github}/${link})`),
  ].join("\r\n");
  put(files[2], preserved + `\r\n` + "`[old](read.me)` " + `[current](${github}/blob/main/README.md#intro)`);
  const { status, stderr } = run();
  assert.equal(status, 0, stderr);
  assert.equal(result(files[2]), preserved + "\r\n`[old](read.me)` " + `[current](${hub}/file/view/master/README.md#intro)`);
});

test("reject broken paths or a reused output folder without modifying the existing files", t => {
  const { put, run, out, result } = scenario(t);
  for (const file of ["../unsafe.md", "docs/missing.md", "docs/example.png"]) {
    assert.notEqual(run("--include", file).status, 0);
    assert.equal(existsSync(out), false);
  }
  put(files[3], "[broken](../absent.md)");
  assert.notEqual(run().status, 0);
  assert.equal(existsSync(out), false);
  put(files[3], "first");
  assert.equal(run().status, 0);
  put(files[3], "second");
  assert.notEqual(run().status, 0);
  assert.equal(result(files[3]), "first");
});

test("render the current bilingual card and resolve the downloadable example packs offline", t => {
  const out = mkdtempSync(join(tmpdir(), "studio-card-check-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const example = "examples/model-switch/README.md";
  const result = spawnSync(process.execPath, [tool, "--out", out, "--include", example], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split("\n"), [...files, example]);
  const read = (file: string) => readFileSync(join(out, file), "utf8");
  assert.equal(read(files[0]), read(files[1]));
  const metadata = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(readFileSync(files[1], "utf8"));
  assert.ok(metadata && read(files[0]).startsWith(metadata[0]));
  for (const language of ["en", "zh-CN"]) {
    const pack = `${hub}/resolve/master/examples/model-switch/meeting-notices.${language}.json`;
    assert.ok(read(example).includes(pack), pack);
  }
});
