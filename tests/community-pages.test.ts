import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";

const pages = ["README.md", "README.zh-CN.md", "modelscope/README.md"];
const state = JSON.parse(readFileSync("release-state.json", "utf8"));
const read = (file: string) => readFileSync(file, "utf8");
const base = "https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/";
function targets(file: string) {
  const body = read(file).replace(/^```[^\n]*\n[\s\S]*?^```/gm, "");
  const paths = new Set<string>();
  for (const [, url] of body.matchAll(/(?:\]\(|(?:src|href)=")([^")\s]+)/gu)) {
    const local = url.replace(base + "file/view/master/", "/").replace(base + "resolve/master/", "/");
    if (/^(?:[a-z]+:|#)/iu.test(local)) continue;
    const path = decodeURIComponent(local.split(/[?#]/u)[0]);
    const resolved = path.startsWith("/") ? resolve(path.slice(1)) : resolve(dirname(file), path);
    assert.ok(existsSync(resolved), file + " points to " + url);
    paths.add(resolved);
  }
  return paths;
}

test("all three product pages reach the sample, measurement, version table and archive hub", () => {
  for (const page of pages) {
    const urls = targets(page);
    for (const name of ["examples/model-switch/README.md", "docs/model-switch-walkthrough.md",
      "CHANGELOG.md", "docs/README.md", "docs/benchmark-lane-comparison.md"]) {
      assert.ok(urls.has(resolve(name)), page + " needs " + name);
    }
    assert.match(read(page), /\/benchmarks\/upgrade\?example=1/);
    assert.doesNotMatch(read(page), /api\.star-history\.com|star-history\.com\/svg/iu);
  }
  for (const file of ["docs/README.md", "docs/media-kit.md", "docs/community-testing.md",
    "docs/model-switch-walkthrough.md", "examples/model-switch/README.md", "CHANGELOG.md",
    "docs/releases/README.md", "CONTRIBUTING.md", "docs/release-process.md", "SECURITY.md"]) {
    targets(file);
  }
});

test("the version chooser identifies separate verified channels", () => {
  const table = read("CHANGELOG.md").split("## 源码更新")[0];
  assert.ok(table.includes('id="downloads"'));
  assert.ok(table.includes("`" + state.sourceVersion + "`"));
  for (const tag of [state.latestPublicGitHubRelease, state.latestDesktopCandidate]) {
    assert.ok(table.includes("https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/" + tag + ")"));
  }
});

test("the ModelScope landing card identifies software and points at the platform checkout", () => {
  const card = read("modelscope/README.md");
  assert.match(card, /^---\nlicense: MIT\n/u);
  assert.match(card, /仓库不含模型权重/u);
  assert.match(card, /--branch master https:\/\/www\.modelscope\.cn\/haozi667788\/First-LLM-Studio\.git/u);
  const listed = JSON.parse(read("modelscope/configuration.json")).model.language;
  for (const lang of listed) assert.ok(card.split("---")[1].includes("  - " + lang + "\n"));
});
