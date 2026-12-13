import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { buildBenchmarkDecisionIntelligence } from "@/features/benchmark/decision-intelligence-service";
import { makeLog, makeSample, rows } from "./fixtures/math500-comparison";

test("synthetic MATH-500 histories expose changed answers and permit a partial review", async t => {
  const a = makeLog("base", "2026-08-10", 160, "合成基准 · 非实测");
  const b = makeLog("candidate", "2026-08-11", 170, "合成候选 · 非实测");
  const c = makeLog("partial", "2026-08-12", 180, "缺答示例 · 非实测");
  b.results[0].samples[42] = makeSample(42, 0);
  b.results[0].samples.reverse();
  c.results[0].samples.pop();
  const logs = [a, structuredClone(a), b, c];
  const dataset = { revision: "fixture", sha256: "a".repeat(64), rowCount: 500 };
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1220, height: 950 }, deviceScaleFactor: 2 });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  let details = 0;
  await page.route("**/api/benchmarks/decision-intelligence*", async route => {
    const params = new URL(route.request().url()).searchParams;
    const itemId = params.get("itemId") || undefined;
    const model = buildBenchmarkDecisionIntelligence({
      logs, rows, dataset, review: true, itemId,
      baselineRunId: params.get("baselineRunId") || undefined,
      candidateRunId: params.get("candidateRunId") || undefined,
    });
    if (itemId) {
      details++;
      assert.equal(params.get("digest"), model.itemReview?.digest);
      return route.fulfill({ json: model.itemReview?.detail });
    }
    return route.fulfill({ json: model });
  });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://localhost:3011";
  await page.goto(new URL("/benchmarks#math500-item-review", base).href);
  const panel = page.locator("#math500-item-review");
  await panel.getByRole("button", { name: "退步 1", exact: true }).click();
  assert.equal(await panel.getByLabel("基准运行").locator("option").count(), 3);
  assert.equal(details, 0);
  const row = panel.getByRole("button", { name: /item-42.json/ });
  await row.click();
  await panel.getByText("\\boxed{42}", { exact: true }).waitFor();
  await panel.getByText("\\boxed{43}", { exact: true }).waitFor();
  assert.equal(details, 1);
  if (process.env.MATH500_REVIEW_SCREENSHOT) {
    await panel.evaluate(el => { el.scrollIntoView({ block: "start" }); window.scrollBy(0, 10); });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: process.env.MATH500_REVIEW_SCREENSHOT });
  }
  await panel.getByLabel("查找题号或学科").fill("item-166");
  await panel.getByText(/没有匹配/).waitFor();
  await panel.getByRole("button", { name: "改对 10", exact: true }).click();
  await panel.getByRole("button", { name: /item-166.json/ }).waitFor();
  await panel.getByLabel("候选运行").selectOption("partial");
  await panel.getByRole("button", { name: "缺题 1", exact: true }).click();
  await panel.getByRole("button", { name: /item-499.json/ }).click();
  await panel.getByText("没有这道题的记录").waitFor();
  await panel.getByLabel("候选运行").selectOption("");
  await panel.getByRole("button", { name: "已核对 500" }).waitFor();
  assert.equal(await panel.getByText("候选原答").count(), 0);
  assert.deepEqual(errors, []);
});
