import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { parseDeviceReceipt } from "../features/benchmark/device-receipt";
import { forMigration, invalidForV1 } from "./fixtures/receipt-migration";
import { legacyLoad } from "./fixtures/device-insights";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
test("device summary format viewer preserves originals and withdraws stale copies on replacement", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, width] of [
    ["en", 1400],
    ["zh-CN", 1020],
    ["ko", 725],
    ["zh-TW", 390],
    ["ja", 320],
  ] as const) {
    const page = await browser.newPage({
      locale,
      reducedMotion: "reduce",
      viewport: { width, height: 1180 },
      colorScheme: width < 500 ? "dark" : "light",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011") + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const load = (item: unknown) =>
      page
        .locator(".device-import.primary input")
        .setInputFiles({
          name: "sample.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(item)),
        });
    const pane = page.locator("[data-raw-receipt]");
    const verify = pane.locator("[data-check-v1]");
    const save = pane.locator("[data-save-v1]");
    await load(legacyLoad());
    await page.locator('[data-raw-receipt="1"] summary').press("Enter");
    await pane.locator("p").last().waitFor();
    assert.equal(await verify.count(), 0);
    const sample = forMigration();
    await load(sample);
    await page.locator('[data-raw-receipt="2"] summary').press("Enter");
    await verify.waitFor();
    assert.equal(await save.count(), 0);
    await verify.press("Enter");
    await save.waitFor();
    await checkAnalysisPanel(pane, "raw-receipt-" + locale);
    const [download] = await Promise.all([page.waitForEvent("download"), save.press("Enter")]);
    const saved = await parseDeviceReceipt(
      new File([new Uint8Array(await readFile(await download.path()))], "summary.json"),
    );
    assert.equal(saved.runId, sample.runId);
    assert.equal(saved.schema, legacyLoad().schema);
    assert.equal(await pane.getAttribute("data-raw-receipt"), "2");
    await load(invalidForV1());
    await save.waitFor({ state: "detached" });
    await pane.locator("summary").press("Enter");
    await verify.press("Enter");
    await pane.getByRole("alert").waitFor();
    assert.equal(await save.count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
