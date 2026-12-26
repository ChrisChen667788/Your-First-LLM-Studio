import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright";

test("device page builds mixed load, exports a standalone public recipe and retains results when import fails", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 390, height: 850 } });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://localhost:3011";
  await page.goto(new URL("/benchmarks/device-check", base).href);
  await page.getByLabel(/长短收据交替/).check();
  await page.getByLabel(/加测每秒/).check();
  await page.getByLabel(/内存警告/).check();
  await page.getByLabel(/本机保留逐题/).check();
  const command = await page.locator("section").filter({ hasText: "为本次 Ollama 自测设定目标" }).locator("pre code").innerText();
  assert.match(command, /--workload mixed --rate 2 --queue 1 --pressure-limit warning --details private.json --failure-answers/);
  await page.getByLabel("导入自测摘要").setInputFiles(path.resolve("docs/assets/verified-goals-2026-12-13/load-a.json"));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载公开配方" }).click();
  const recipe = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  assert.equal(recipe.schema, "local-llm-lab.device-recipe.v1");
  assert.equal(recipe.tasks.length, 9);
  assert.ok(!("controller" in recipe || "modelHash" in recipe || "execution" in recipe));
  await page.getByLabel("更换摘要").setInputFiles({
    name: "recipe.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(recipe)),
  });
  await page.getByRole("alert").filter({ hasText: "无法校验" }).waitFor();
  await page.getByRole("heading", { name: /本次短测连续达标至 4/ }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
