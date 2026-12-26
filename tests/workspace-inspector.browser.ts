import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

const baseURL = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";

test("inspecting an instant and restoring a panel preserve focus, pinned values and drafts", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, locale: "en-US", reducedMotion: "reduce" });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === new URL(baseURL).origin ? route.continue() : route.abort(),
  );
  await page.route("**/api/admin/dashboard?*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const readings = [0, 3, 1].map((value, i) => ({
      timestamp: new Date(Date.UTC(2026, 0, 1, 1, i)).toISOString(),
      value,
    }));
    data.summary.totalRequests = 4;
    data.series.requests = readings;
    data.series.totalTokens = [readings[0], readings[2]];
    await route.fulfill({ response, json: data });
  });
  await page.goto("/admin");
  const inspector = page.locator(".plot-inspector").first();
  const chart = inspector.locator('[role="slider"]').first();
  const tokenCount = inspector.locator(".metric-card").nth(1).locator("figcaption b");
  await chart.press("Home");
  assert.equal(await tokenCount.innerText(), "0");
  await chart.press("ArrowRight");
  assert.equal(await tokenCount.innerText(), "—");
  const toggle = inspector.locator(".pane-focus");
  await toggle.click();
  await page.locator('[role="dialog"][data-studio-focus]').waitFor();
  assert.ok(await page.locator(".desk-rail").evaluate((el) => el instanceof HTMLElement && el.inert));
  await page.keyboard.press("Escape");
  assert.equal(await tokenCount.innerText(), "1");
  assert.equal(await inspector.getAttribute("data-studio-focus"), "true");
  const first = inspector.locator(".plot-stepper button").first();
  await first.focus();
  await page.keyboard.press("Shift+Tab");
  assert.ok(
    await inspector
      .locator('[role="slider"]')
      .last()
      .evaluate((el) => el === document.activeElement),
  );
  await page.keyboard.press("Tab");
  assert.ok(await first.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Escape");
  await page.locator("[data-studio-focus]").waitFor({ state: "detached" });
  assert.ok(await toggle.evaluate((el) => el === document.activeElement));
  assert.ok(await page.locator(".desk-rail").evaluate((el) => el instanceof HTMLElement && !el.inert));

  await first.click();
  assert.ok(await first.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Escape");
  assert.equal(await tokenCount.innerText(), "1");
  await page.goto("/retrieval");
  const question = page.locator("#kb-question");
  await question.fill("Unsent local draft");
  const expand = page.locator(".kb-grid aside .pane-focus");
  await expand.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await question.press("End");
  await question.press("Escape");
  assert.equal(await question.inputValue(), "Unsent local draft");
  assert.ok(await expand.evaluate((el) => el === document.activeElement));
  await page.close();
});
