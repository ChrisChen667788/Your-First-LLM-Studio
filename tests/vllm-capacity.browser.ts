import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { readFile } from "node:fs/promises";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { fixtureServe } from "./fixtures/vllm-serve";

const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://127.0.0.1:3011";
const file = (data: unknown) => ({
  name: "sensitive.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(data)),
});
test("serve import, timed replay, confirmed comparison, redaction and replacement", async (ctx) => {
  const engine = process.env.DEVICE_INSIGHTS_ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch();
  ctx.after(() => browser.close());
  for (const [locale, width] of [
    ["en", 1240],
    ["zh-CN", 1080],
    ["zh-TW", 320],
    ["ko", 440],
    ["ja", 720],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 930 },
      colorScheme: width < 900 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.goto(new URL("/benchmarks/device-check", base).href);
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const panel = page.locator('[data-load="vllm"]');
    await panel.locator("summary").first().press("Enter");
    const a = panel.locator('[data-slot="A"]');
    await a.setInputFiles(file({
      ...fixtureServe(), failed_by_status: { 429: 1 }, max_output_tokens_per_s: 12.5,
      start_times: [100, 101, 101, 102, 0],
    }));
    const source = panel.locator('[data-source="A"]');
    await source.locator('[data-failures="reported"] summary').press("Enter");
    await source.locator('[data-failures] span').filter({ hasText: "HTTP 429" }).waitFor();
    await source.locator("[data-original] summary").press("Enter");
    const trial = panel.locator('[data-replay="A"]');
    await trial.waitFor();
    await trial.locator("dl").getByText("3 / 5", { exact: true }).waitFor();
    const deadline = panel.locator('input[name="deadline"]');
    await deadline.fill("0");
    await panel.getByRole("alert").waitFor();
    assert.equal(await trial.count(), 0);
    await deadline.fill("5000");
    const queue = panel.locator("input[type=checkbox]").first();
    await queue.check();
    await trial.locator("dl").getByText("2 / 5", { exact: true }).waitFor();
    await trial.locator("summary").first().press("Enter");
    await trial.locator("select").first().selectOption("queueLoss");
    assert.equal(await trial.locator("tbody tr:visible").count(), 1);
    await trial.locator("summary").nth(1).press("Enter");
    await trial.locator("select").last().selectOption("output");
    assert.equal(await trial.locator("tbody tr:visible").count(), 4);
    if (process.env.ANALYSIS_UI_SCREENSHOTS)
      await page.setViewportSize({ width, height: Math.ceil((await panel.boundingBox())!.height) + 270 });
    await checkAnalysisPanel(panel, "vllm-replay-" + locale);
    await panel.locator('[data-slot="B"]').setInputFiles(file({ ...fixtureServe(true), failed_by_status: { 503: 1 } }));
    const pair = panel.locator('[data-pair="serve"]');
    const consent = pair.getByRole("checkbox");
    await consent.check();
    await pair.locator("table").waitFor();
    await panel.locator("summary").last().press("Enter");
    const preview = panel.locator("textarea");
    const report = JSON.parse(await preview.inputValue());
    assert.equal(report.pair.lost, 1);
    assert.equal(report.pair.gained, 1);
    assert.equal(report.baseline.seconds, undefined);
    assert.equal(report.baseline.failureGroups.busy, 1);
    assert.equal(report.baseline.bucketTokens, undefined);
    assert.doesNotMatch((await panel.innerText()) + (await preview.inputValue()), /sensitive/);
    if (locale === "en") {
      await panel.locator("input[type=checkbox]").last().check();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        panel.getByRole("button", { name: "Download report" }).click(),
      ]);
      assert.equal(await readFile(await download.path(), "utf8"), await preview.inputValue());
      assert.equal(JSON.parse(await preview.inputValue()).baseline.successfulOverlap, 2);
      await a.setInputFiles(file({ ...fixtureServe(), failed_by_status: { "sensitive-url": 1 } }));
      await panel.getByRole("alert").waitFor();
      assert.doesNotMatch(await panel.innerText(), /sensitive/);
      await a.setInputFiles(file(report));
      await panel.getByRole("alert").waitFor();
      await pair.locator("table").waitFor();
    }
    await a.setInputFiles({
      ...file({}),
      buffer: Buffer.from([false, true].map((v) => JSON.stringify(fixtureServe(v))).join("\n")),
    });
    await panel.getByLabel("A · JSONL").selectOption("1");
    assert.equal(await pair.count(), 0);
    assert.equal(await preview.isVisible(), false);
    await source.locator('[data-failures="missing"]').waitFor();
    await a.setInputFiles(file({ ...fixtureServe(), failed_by_status: { unknown: 1 } }));
    await source.locator('[data-failures="reported"] summary').waitFor();
    assert.doesNotMatch(await panel.innerText(), /sensitive/);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
