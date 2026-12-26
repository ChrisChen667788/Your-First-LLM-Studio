import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("device selections survive sorting and focus mode, stay copyable offline and reset for a new receipt", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const baseURL = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  const page = await browser.newPage({ baseURL, locale: "en-US", reducedMotion: "reduce" });
  await page.route("**/*", (route) =>
    route.request().method() === "GET" && new URL(route.request().url()).origin === new URL(baseURL).origin
      ? route.continue()
      : route.abort(),
  );
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto("/benchmarks/device-check");
  const load = page.locator(".device-import.primary input");
  const path = "docs/assets/verified-goals-2026-12-13/";
  await load.setInputFiles(path + "load-a.json");
  const summary = page.locator(".window-details > summary");
  await summary.click();
  const grid = page.locator(".window-grid");
  const checks = grid.locator("tbody input");
  await checks.first().press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  assert.ok(await grid.locator("thead input").evaluate((el: HTMLInputElement) => el.indeterminate));
  const sort = grid.getByRole("button", { name: "Total P50 (ms)" });
  await sort.click();
  await grid.getByRole("button", { name: "Copy selected" }).click();
  const fallback = grid.locator("textarea");
  await fallback.waitFor();
  const data = (await fallback.inputValue()).split("\n");
  assert.equal(data.length, 3);
  assert.match(data[1], /^1 in flight · #2\t/);
  assert.match(data[2], /^1 in flight · #1\t/);
  await sort.click();
  assert.equal(await fallback.count(), 0);
  const focus = grid.locator(".pane-focus");
  await focus.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await grid.getByRole("combobox", { name: "Metric sets" }).selectOption("waits");
  await page.keyboard.press("Escape");
  assert.equal(await grid.locator("tbody input:checked").count(), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await grid.getByLabel("Misses only").check();
  await grid.getByRole("button", { name: "Show all windows" }).click();
  assert.equal(await grid.locator("tbody input:checked").count(), 0);
  await grid.locator("thead input").check();
  await load.setInputFiles(path + "load-b.json");
  await page.locator(".window-details:not([open])").waitFor({ state: "attached" });
  await summary.click();
  assert.equal(await grid.locator("tbody input:checked").count(), 0);
});
