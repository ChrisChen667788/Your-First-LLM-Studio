import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { compareDevices } from "../features/benchmark/device-comparison";
import { parseDeviceReceipt, portableRecipe } from "../features/benchmark/device-receipt";
import { openRetry } from "../features/benchmark/inventory-retry";
import { stockCorrection } from "../features/benchmark/stock-correction";
import { formatSlots, initialSlots, readRecoverySource, retryIssue } from "../features/benchmark/stock-recovery";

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
    const locale = page === "README.md" && !read(page).startsWith("---\nlicense: MIT") ? "en" : "zh-CN";
    for (const name of ["examples/model-switch/README.md", "docs/model-switch-walkthrough.md",
      "docs/retest-459.md", "examples/device-459/README.md", `docs/assets/retest-459/desk/review-${locale}.gif`,
      "examples/stock-replay/README.md", `docs/assets/stock-replay/replay-${locale}.gif`,
      `docs/assets/stock-replay/workflow-${locale}.gif`, "CHANGELOG.md", "docs/README.md", "docs/benchmark-lane-comparison.md"]) {
      assert.ok(urls.has(resolve(name)), page + " needs " + name);
    }
    assert.match(read(page), /\/benchmarks\/upgrade\?example=1/);
    assert.doesNotMatch(read(page), /api\.star-history\.com|star-history\.com\/svg/iu);
  }
  for (const file of ["docs/README.md", "docs/media-kit.md", "docs/community-testing.md",
    "docs/retest-459.md", "examples/device-459/README.md",
    "docs/model-switch-walkthrough.md", "examples/model-switch/README.md", "examples/stock-replay/README.md", "CHANGELOG.md",
    "docs/releases/README.md", "CONTRIBUTING.md", "docs/release-process.md", "SECURITY.md"]) {
    targets(file);
  }
});

test("published receipt runs reproduce the timely counts without claiming full load coverage", async () => {
  const runs = await Promise.all(["run-1.json", "run-2.json"].map(name =>
    parseDeviceReceipt(new File([read("examples/device-459/" + name)], name))));
  const [a, b] = runs;
  assert.deepEqual(portableRecipe(a), JSON.parse(read("examples/device-459/recipe.json")));
  assert.notEqual(a.runId, b.runId);
  assert.deepEqual(a.recipe, b.recipe);
  assert.deepEqual(a.artifact, b.artifact);
  assert.equal(a.recipe.deadlineMs, 5000);
  assert.deepEqual(runs.map(run => {
    assert.equal(run.stopped, "window-below-target");
    assert.equal(run.stages.length, 1);
    const s = run.stages[0];
    return [s.level, s.succeeded, s.correct, s.correctTimely, s.firstVisibleP50Ms, s.p50Ms];
  }), [[1, 4, 2, 1, 3261.831, 4624.86], [1, 4, 2, 2, 3005.297, 4197.455]]);
  assert.ok(compareDevices(a, b, "same").blocked.length > 0);
});

test("the published inventory replay recovers two pairs but leaves required task 3 unresolved", async () => {
  const file = (run: string) => new Blob([readFileSync(`examples/stock-replay/inventory-${run}.json`)]);
  const original = await readRecoverySource(file("stopped"));
  const complete = await readRecoverySource(file("complete"));
  const retry = await openRetry(file("retry"));
  assert.equal(original.report.stop, "cancelled");
  assert.equal(complete.report.stop, null);
  assert.equal(retryIssue(original.report, original.source, retry), null);
  assert.equal(retryIssue(complete.report, complete.source, retry), "source");
  assert.deepEqual(initialSlots(original.report), [5, 6]);
  assert.deepEqual(formatSlots(original.report), [3]);
  assert.deepEqual(retry.slots, [3, 5, 6]);

  const result = stockCorrection(original.report, [3], retry);
  assert.ok(result?.after);
  assert.deepEqual(result.unchecked, []);
  assert.equal(result.before.comparable, 3);
  assert.equal(result.after.comparable, 5);
  for (const decision of [result.before, result.after]) {
    assert.equal(decision.count, 6);
    assert.deepEqual(decision.base.keyGaps, [3]);
    assert.equal(decision.base.verdict, "insufficient");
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
