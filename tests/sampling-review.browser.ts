import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("sampling review protects prior settings and never sends them in five locales", async (t) => {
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
      viewport: { width, height: 1050 },
      colorScheme: width < 800 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(14500);
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await page.route("**/api/**", (route) => {
      const req = route.request();
      if (req.method() !== "GET" || req.url().includes("ONLY_LOCAL_761")) failures.push("unexpected dispatch");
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
    const panel = page.locator("#sampling-review");
    const summary = panel.locator(":scope > summary");
    const action = (name: string) => panel.locator("[data-" + name + "]").press("Enter");
    await summary.press("Enter");
    await action("sample");
    await panel.locator('[data-action="trial"]').waitFor();
    assert.equal(await panel.locator('[data-key="top_p"]').getAttribute("data-change"), "different");
    assert.equal(await panel.locator("[data-estimate]").textContent(), "4");
    assert.equal(await panel.locator("[data-sent]").textContent(), "0");
    await page.setViewportSize({ width, height: Math.ceil(await panel.evaluate((n) => n.scrollHeight)) + 420 });
    await checkAnalysisPanel(panel, "sampling-" + locale);
    const a = panel.locator('[data-request="A"]'),
      b = panel.locator('[data-request="B"]');
    const previous = await a.inputValue();
    await action("swap");
    assert.equal(await b.inputValue(), previous);
    await b.fill("字".repeat(3000));
    await panel.locator('[data-problem="large"]').waitFor();
    assert.equal(await b.inputValue(), previous);
    await action("restore");
    await b.fill('{"options":{"private":"ONLY_LOCAL_761"}}');
    await action("apply");
    await panel.locator('[data-problem="fields"]').waitFor();
    assert.equal(await panel.locator("[data-estimate]").count(), 0);
    await action("restore");
    assert.equal(await b.inputValue(), previous);
    await action("reset");
    await action("cancel");
    assert.equal(await b.inputValue(), previous);
    await action("reset");
    await action("replace");
    assert.equal(await b.inputValue(), "");
    await a.fill('{"seed":42}');
    await action("apply");
    assert.equal(await panel.locator('[data-problem="endpoint"]').count(), 2);
    await panel.locator("select").first().selectOption("chat");
    await panel.locator("select").last().selectOption("chat");
    await b.fill('{"seed":43}');
    await action("apply");
    await panel.locator('[data-action="verify"]').waitFor();
    await panel.locator(":scope details > summary").first().press("Enter");
    await panel.locator('[data-reported="A"]').fill('{"effective_parameters":{"seed":0}}');
    await action("apply");
    await panel.locator('[data-action="align"]').waitFor();
    await summary.press("Enter");
    await a.waitFor({ state: "detached" });
    await summary.press("Enter");
    assert.equal(await a.inputValue(), "");
    assert.equal(await b.inputValue(), "");
    assert.equal(await panel.locator("[data-action]").count(), 0);
    assert.equal(
      await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes("ONLY_LOCAL_761")),
      false,
    );
    assert.deepEqual(failures, []);
    await page.close();
  }
});
