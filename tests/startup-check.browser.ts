import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { startupFixture } from "./fixtures/startup-check";
import { shareStartup, startupBudget } from "../features/benchmark/startup-check";

const upload = (v: unknown) => ({
  name: "startup.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(v)),
});
test("startup review distinguishes timeout from pressure, resets drafts and exports only safe counts", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, width] of [
    ["zh-CN", 1350],
    ["en", 1080],
    ["ja", 720],
    ["ko", 390],
    ["zh-TW", 320],
  ] as const) {
    const page = await browser.newPage({
      locale,
      reducedMotion: "reduce",
      viewport: { width, height: 1550 },
      colorScheme: width < 500 ? "dark" : "light",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().includes("device-check") && r.headers()["x-device-action"] !== "available")
        errors.push("unexpected test request");
    });
    await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011") + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const first = page.locator(".device-import.primary input"),
      second = page.locator(".device-import:not(.primary) input:not([multiple])");
    const a = startupFixture("timeout"),
      b = startupFixture("pressure", 2);
    await first.setInputFiles(upload(a));
    const outer = page.locator('[data-load="insights"]'),
      toggle = outer.locator(":scope > summary");
    const pane = outer.locator("[data-startup-check]");
    const choose = outer.locator("select").first();
    await toggle.press("Enter");
    await choose.selectOption("startup");
    await pane.locator('[data-startup-state="timeout"]').waitFor();
    const wait = pane.locator("[data-wait-limit]"),
      total = pane.locator("[data-total-limit]");
    await wait.fill("40000");
    await second.setInputFiles(upload(b));
    await pane.locator('[data-startup-run="B"][data-startup-state="success"][data-action="pressure"]').waitFor();
    assert.equal(await wait.inputValue(), "20000");
    assert.equal(await pane.locator("[data-startup-delta]").count(), 0);
    await pane.locator('[data-startup-comparable="false"]').waitFor();
    const accept = pane.locator("[data-accept-budget]");
    await wait.fill("300001");
    await pane.getByRole("alert").waitFor();
    assert.ok(await accept.isDisabled());
    await wait.fill("30000");
    await total.fill("30");
    await pane.locator('[data-budget-room="warmup"]').waitFor();
    assert.ok(await accept.isDisabled());
    await total.fill("90");
    await pane.locator('[data-budget-room="first"]').waitFor();
    await accept.press("Enter");
    const height = await pane.evaluate((el) => el.scrollHeight);
    if (height > 1450) await page.setViewportSize({ width, height: height + 120 });
    await checkAnalysisPanel(pane, "startup-check-" + locale);
    const preview = pane.locator("[data-count-preview]");
    await preview.locator("summary").press("Enter");
    const expected = shareStartup(a, b, startupBudget(a, "30000", "90"));
    assert.deepEqual(JSON.parse(await preview.locator("pre").innerText()), expected);
    const [download] = await Promise.all([page.waitForEvent("download"), preview.locator("button").press("Enter")]);
    assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), expected);
    await wait.fill("999");
    await pane.locator("[data-early-timeout]").waitFor();
    assert.equal(JSON.parse(await preview.locator("pre").innerText()).simulation, null);
    await pane.locator("[data-reset-budget]").press("Enter");
    assert.equal(await wait.inputValue(), "20000");
    assert.equal(await total.inputValue(), "180");
    await wait.fill("9999");
    await toggle.press("Enter");
    await pane.waitFor({ state: "detached" });
    await toggle.press("Enter");
    await wait.waitFor();
    assert.equal(await wait.inputValue(), "20000");
    if (locale === "zh-CN") {
      const original = startupFixture(),
        repeat = startupFixture("success", 2);
      repeat.warmup.elapsedMs! += 12;
      await first.setInputFiles(upload(original));
      await pane.waitFor({ state: "detached" });
      await toggle.press("Enter");
      await choose.selectOption("startup");
      await second.setInputFiles(upload(repeat));
      await pane.locator("[data-startup-delta]").waitFor();
      repeat.warmup.loadMs = 3000;
      await second.setInputFiles(upload(repeat));
      await pane.locator("[data-load-conflict]").waitFor();
      assert.equal(await pane.locator("[data-startup-delta]").count(), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});
