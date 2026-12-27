import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { controlFixture } from "./fixtures/concurrency-control";
import { deviceReportText } from "../features/benchmark/device-report-copy";
import { concurrencyControl, shareConcurrency } from "../features/benchmark/concurrency-control";

const upload = (v: unknown) => ({
  name: "fixture.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(v)),
});
test("serial control uses verified per-task logs, strict matching and a redacted count export", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, width] of [
    ["zh-CN", 1320],
    ["en", 1024],
    ["ko", 800],
    ["ja", 390],
    ["zh-TW", 320],
  ] as const) {
    const page = await browser.newPage({
      locale,
      reducedMotion: "reduce",
      viewport: { width, height: 1450 },
      colorScheme: width < 500 ? "dark" : "light",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const { report, logs, details } = controlFixture();
    const { t: text } = deviceReportText(locale);
    await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011") + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    await page.locator(".device-import.primary input").setInputFiles(upload(report));
    const pane = page.locator("[data-concurrency-control]");
    const toggle = pane.locator(":scope > summary");
    await toggle.press("Enter");
    await pane.locator('[data-control-state="missing"]').waitFor();
    assert.equal(await pane.locator("[data-control-delta]").count(), 0);
    const file = page.getByLabel(text("导入本机逐题明细"));
    await file.setInputFiles(upload(details));
    await pane.locator("[data-control-state]").waitFor({ state: "detached" });
    await toggle.press("Enter");
    await pane.locator('[data-control-count="6"]').waitFor();
    await pane.locator("[data-verify-cache]").press("Space");
    await pane.locator('[data-control-count="4"]').waitFor();
    assert.ok(!(await pane.innerHTML()).includes("private-fixture"));
    await checkAnalysisPanel(pane, "concurrency-control-" + locale);
    const preview = pane.locator("[data-count-preview]");
    await preview.locator("summary").press("Enter");
    const expected = shareConcurrency(concurrencyControl(report, logs, 1, true));
    assert.deepEqual(JSON.parse(await preview.locator("pre").innerText()), expected);
    const [download] = await Promise.all([page.waitForEvent("download"), preview.locator("button").press("Enter")]);
    assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), expected);
    await toggle.press("Enter");
    await pane.locator("[data-control-state]").waitFor({ state: "detached" });
    await toggle.press("Enter");
    await pane.locator('[data-control-count="6"]').waitFor();
    if (locale === "zh-CN") {
      details.stages[1].rows[0].dispatchedMs = 300;
      details.stages[1].rows[0].firstDeltaMs = 300;
      details.stages[1].rows[0].firstVisibleMs = 300;
      await file.setInputFiles(upload(details));
      await pane.locator("[data-control-state]").waitFor({ state: "detached" });
      await toggle.press("Enter");
      await pane.locator('[data-control-state="clock"]').waitFor();
      assert.equal(await pane.locator("[data-control-delta]").count(), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});
