import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const url = (process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://localhost:3011") + "/benchmarks/upgrade/portable";

test("move workspace between browser profiles with preview, undo, reload and no settings upload", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const origin = await browser.newPage({ locale: "ja" });
  await origin.goto(url);
  await origin.evaluate(() => {
    localStorage.setItem("studio.dock.v1.draft", JSON.stringify({ width: 398, flip: true, paletteFolded: true }));
    localStorage.setItem("studio.appearance", "dark");
    localStorage.setItem("studio.density.models", "compact");
    localStorage.setItem("studio.private", "never-expose");
  });
  const download = origin.waitForEvent("download");
  await origin.getByRole("button", { name: "設定を書き出す" }).click();
  const result = await download;
  const file = { name: result.suggestedFilename(), mimeType: "application/json", buffer: await readFile(await result.path()) };
  assert.ok(!file.buffer.includes("never-expose"));
  const target = await browser.newPage({ locale: "en", viewport: { width: 375, height: 800 } });
  const posts: string[] = [];
  target.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url());
  });
  await target.goto(url);
  const input = target.getByLabel("Preview settings");
  await input.setInputFiles({ ...file, buffer: Buffer.alloc(8193) });
  await target.locator(".ws-transfer [role=alert]").waitFor();
  await input.setInputFiles(file);
  const apply = target.getByRole("button", { name: "Save changes" });
  await apply.waitFor();
  const saved = () => target.evaluate(() => localStorage.getItem("studio.appearance"));
  assert.equal(await saved(), null);
  await apply.press("Enter");
  await target.getByRole("button", { name: "Undo changes" }).press("Enter");
  assert.equal(await saved(), null);
  await input.setInputFiles(file);
  await apply.click();
  await target.getByRole("button", { name: "Reload page" }).click();
  await target.getByRole("button", { name: "設定を書き出す" }).waitFor();
  assert.equal(await saved(), "dark");
  assert.equal(await target.evaluate(() => JSON.parse(localStorage.getItem("studio.dock.v1.draft")!).paletteFolded), true);
  assert.equal(await target.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(posts, []);
});
