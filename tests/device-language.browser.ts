import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { check, options } from "../scripts/local-device-check.mjs";

// Cancelled before dispatch, so the test needs neither a model nor an inference service.
async function cancelled(language: string) {
  const args = ["--model", "fixture", "--language", language, "--workload", "mixed"];
  const { summary } = await check(options(args)!, AbortSignal.abort(), () => null);
  assert.equal(summary.stopped, "cancelled");
  return { name: language + ".json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(summary)) };
}

test("receipt language controls all generated commands and imported recipes retain their original language", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 390, height: 850 } });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://localhost:3011";
  await page.goto(new URL("/benchmarks/device-check", base).href);
  const command = page.locator("section").filter({ hasText: "为本次 Ollama 自测设定目标" }).locator("pre code");
  assert.doesNotMatch(await command.innerText(), /--language/);
  await page.getByLabel(/长短收据交替/).check();
  await page.getByRole("radio", { name: "日本語" }).check();
  assert.match(await command.innerText(), /--language ja --workload mixed/);
  await page.getByText("专项测试 · 作废金额干扰").click();
  await page.getByText(/--language ja --workload control/).waitFor();
  await page.getByText(/--language ja --verify-artifact --out summary.json/).waitFor();
  await page.getByRole("radio", { name: "English" }).check();
  assert.match(await command.innerText(), /--language en --workload mixed/);
  await page.getByLabel("导入自测摘要").setInputFiles(await cancelled("ja"));
  await page.getByText(/--model MODEL_ID --language ja .*--workload mixed/).waitFor();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载公开配方" }).click();
  const recipe = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  assert.equal(recipe.recipe.inputLanguage, "ja");
  assert.match(recipe.tasks[0].prompt, /支払額は103円/);
  await page.getByLabel("导入第二份对照").setInputFiles(await cancelled("en"));
  await page.getByText(/配方不同，请统一输入语言/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
