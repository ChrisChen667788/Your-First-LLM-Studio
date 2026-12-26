import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { chromium } from "playwright";

const assets = path.resolve("docs/assets");
const runA = path.join(assets, "verified-goals-2026-12-13/load-a.json");
const runB = path.join(assets, "verified-goals-2026-12-13/load-b.json");

async function openCheck(t: TestContext) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://localhost:3011";
  await page.goto(new URL("/benchmarks/device-check", base).href);
  await page.getByRole("heading", { name: "为本次 Ollama 自测设定目标" }).waitFor();
  return page;
}

test("device goal setup reflects custom limits and requires explicit local execution", async t => {
  const page = await openCheck(t);
  const command = page.locator("section").filter({ hasText: "为本次 Ollama 自测设定目标" }).locator("pre code");
  assert.doesNotMatch(await command.innerText(), /--local-execution/);
  await page.getByRole("button", { name: "只测单请求" }).click();
  await page.getByLabel("每题最长等待").fill("7000");
  await page.getByLabel("每分钟至少答对").fill("45");
  await page.getByLabel("允许未达标").fill("5");
  await page.getByLabel("首字 P50 上限").fill("");
  await page.getByRole("checkbox", { name: /我确认模型/ }).check();
  const actual = await command.innerText();
  assert.match(actual, /--levels 1 --requests 8 --windows 3 --deadline-ms 7000/);
  assert.match(actual, /--min-goodput 45 --max-miss-pct 5 --local-execution --verify-artifact/);
  assert.doesNotMatch(actual, /--first-p50-ms/);
  await page.getByLabel("每题最长等待").fill("65000");
  assert.match(await command.innerText(), /--timeout-ms 65000 --max-seconds 1625/);
  await page.getByLabel(/加长测试/).check();
  assert.match(await command.innerText(), /--requests 24 --windows 5 .*--max-seconds 1800/);
  await page.getByText(/1 次预热 \+ 120 次计时请求/).waitFor();
  await page.getByText(/可能无法测完/).waitFor();
  await page.getByLabel("首字 P50 上限").fill("0");
  await page.getByRole("alert").filter({ hasText: "请检查模型名" }).waitFor();
  assert.ok(await page.getByRole("button", { name: "复制自测命令" }).isDisabled());
});

test("real receipts retain the failing window after swapping, and different goals cannot be compared", async t => {
  const page = await openCheck(t);
  await page.getByLabel("导入自测摘要").setInputFiles(runA);
  await page.getByRole("heading", { name: /本次短测连续达标至 4 个在途请求/ }).waitFor();
  await page.getByLabel("导入第二份对照").setInputFiles(runB);
  const shared = page.getByText("两次均连续达标至 2 个在途请求", { exact: true });
  await shared.waitFor();
  await page.getByText("A · 4 档 B · 2 档", { exact: true }).waitFor();
  await page.getByRole("button", { name: "交换 A / B" }).click();
  await page.getByText("A · 2 档 B · 4 档", { exact: true }).waitFor();
  await page.getByRole("heading", { name: /本次短测连续达标至 2 个在途请求/ }).waitFor();
  await page.getByText("首字 265.521 ms", { exact: true }).waitFor();
  assert.ok(await shared.isVisible());

  // Rehash the changed recipe so this tests comparability, not file corruption.
  const other = JSON.parse(readFileSync(runA, "utf8"));
  other.recipe.goals.firstP50Ms = 300;
  other.recipeSha256 = createHash("sha256").update(JSON.stringify(other.recipe)).digest("hex");
  await page.getByLabel("更换对照").setInputFiles({
    name: "different-goal.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(other)),
  });
  await page.getByText(/配方不同，请统一首字 P50 上限后重测/).waitFor();
  assert.match(await page.locator("pre code").innerText(), /--model MODEL_ID .*--first-p50-ms 250/);
  assert.equal(await page.getByText(/两次均连续达标至/).count(), 0);
  await page.getByLabel("更换摘要").setInputFiles(path.join(assets, "local-check-2026-12-13/catalog-a.json"));
  await page.getByText(/这次运行没有预设目标/).waitFor();
  assert.equal(await page.getByText(/本次短测连续达标至/).count(), 0);
  assert.equal(await page.getByRole("button", { name: "交换 A / B" }).count(), 0);
});
