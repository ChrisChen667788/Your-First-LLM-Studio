import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("offline proposal comparison is keyboard accessible, exportable and ephemeral", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  for (const [locale, width] of [
    ["en", 320],
    ["zh-CN", 1300],
    ["zh-TW", 460],
    ["ja", 1100],
    ["ko", 720],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1000 },
      colorScheme: width < 800 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(14500);
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await page.route("**/api/**", (route) => {
      const req = route.request();
      if (req.method() !== "GET" || /calendar_lookup|Thursday/i.test(req.url())) errors.push("dispatched");
      return route.fulfill({
        json: {
          ok: true,
          sessions: [],
          targets: [],
          promptSets: [],
          regressions: [],
          variants: {},
          destinations: {},
        },
      });
    });
    await page.goto(base + "/benchmarks/upgrade");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const panel = page.locator("#tool-replay");
    const summary = panel.locator("summary").first();
    await summary.press("Enter");
    await panel.locator('[data-example="meeting"]').press("Enter");
    const result = (s: string) => panel.locator('[data-tool-change="' + s + '"]');
    await result("fixed").waitFor();
    assert.equal(await panel.locator("[data-trace] pre").count(), 0);
    await page.setViewportSize({ width, height: Math.ceil(await panel.evaluate((n) => n.scrollHeight)) + 420 });
    await checkAnalysisPanel(panel, "proposed-tools-" + locale);
    await panel.locator("[data-tool-reveal]").press("Space");
    const a = panel.locator('[data-trace="a"]');
    await a.locator("pre").waitFor();
    assert.match(await a.locator("pre").innerText(), /calendar_lookup/);
    await panel.locator("[data-swap]").press("Enter");
    await result("lost").waitFor();
    assert.equal(await a.locator("pre").count(), 0);
    await panel.locator("[data-tool-share] summary").press("Enter");
    const getting = page.waitForEvent("download");
    await panel.locator("[data-tool-share] button").press("Enter");
    const json = readFileSync(await (await getting).path(), "utf8");
    assert.equal(JSON.parse(json).executed, 0);
    assert.doesNotMatch(json, /Thursday|calendar_lookup|weekday|call_1/);
    await a.locator("button").press("Enter");
    await result("single").waitFor();
    await a.locator("textarea").fill("bad sample");
    await result("unknown").waitFor();
    await panel.locator('[data-example="none"]').press("Enter");
    assert.equal(await a.locator("textarea").inputValue(), "bad sample");
    await panel.locator("[data-accept-example]").press("Enter");
    await result("lost").waitFor();
    await panel.locator('[data-example="protocol"]').press("Enter");
    await result("both").waitFor();
    await panel.locator("[data-tool-args]").fill("{");
    await panel.getByRole("alert").waitFor();
    await summary.press("Enter");
    await panel.locator("[data-tool-replay]").waitFor({ state: "detached" });
    await summary.press("Enter");
    assert.equal(await a.locator("textarea").inputValue(), "");
    assert.deepEqual(errors, []);
    await page.close();
  }
});
